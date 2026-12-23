//! Runs the exporter inside a hidden terminal so it can ask for the backup password.
//!
//! imessage-exporter only reads a password that is typed at a terminal. Its other way in is a
//! command-line argument, which every program on the computer could read.

use crate::{
    process::{describe_start_error, ProcessRunOutput},
    runs::{CancelFlag, CANCELLED_MESSAGE},
    support::{timestamp_millis, to_string},
};
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use std::{
    env,
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::mpsc::{self, RecvTimeoutError},
    thread,
    time::Duration,
};

const POLL_INTERVAL: Duration = Duration::from_millis(100);
const PASSWORD_PROMPT: &str = "Enter password";
const PROMPT_MARKS: [char; 2] = ['>', ' '];
/// The exporter hides typing just after it prints the prompt.
const PROMPT_SETTLES: Duration = Duration::from_millis(150);
/// Wide enough that the terminal never wraps a line, which would split paths and messages.
const SCREEN: PtySize = PtySize {
    rows: 200,
    cols: 1000,
    pixel_width: 0,
    pixel_height: 0,
};

/// Runs a program to completion and types `password` when it asks. The typed line is left out of
/// everything this function returns or emits.
pub fn run_with_password(
    executable_path: &str,
    args: &[String],
    password: &str,
    cancel: &CancelFlag,
    mut emit_output: impl FnMut(&str, &str),
) -> ProcessRunOutput {
    run(executable_path, args, password, cancel, &mut emit_output).unwrap_or_else(|error| {
        emit_output("stderr", &error);
        ProcessRunOutput::failed(error)
    })
}

fn run(
    executable_path: &str,
    args: &[String],
    password: &str,
    cancel: &CancelFlag,
    emit_output: &mut impl FnMut(&str, &str),
) -> Result<ProcessRunOutput, String> {
    // The exporter writes a readable copy of the messages to the temp folder while it works, and
    // leaves it there when it is stopped. A folder of its own can always be removed afterwards.
    let private = PrivateTempFolder::create()?;
    let mut command = CommandBuilder::new(executable_path);
    command.args(args);
    for name in ["TEMP", "TMP", "TMPDIR"] {
        command.env(name, private.path());
    }

    let terminal = native_pty_system().openpty(SCREEN).map_err(to_string)?;
    let mut child = terminal
        .slave
        .spawn_command(command)
        .map_err(describe_start_error)?;
    drop(terminal.slave);
    let mut keyboard = terminal.master.take_writer().map_err(to_string)?;
    let output = read_chunks(terminal.master.try_clone_reader().map_err(to_string)?);
    let mut master = Some(terminal.master);

    let mut screen = Screen::default();
    let mut text = String::new();
    let mut report = |line: &str| {
        let words = line.trim_matches(PROMPT_MARKS);
        // The terminal can show what was typed, before the exporter hides it. Only that line goes:
        // blanking the password everywhere would also hide it in "the password was incorrect", and
        // a gap in a known path would give it away.
        let typed = words == password.trim_matches(PROMPT_MARKS);
        if !words.is_empty() && !typed && !line.contains(PASSWORD_PROMPT) {
            emit_output("stdout", line);
            text.push_str(line);
            text.push('\n');
        }
    };
    let mut typed = false;
    let mut stopped = false;
    loop {
        if !stopped && cancel.is_cancelled() {
            stopped = true;
            let _ = child.kill();
        }

        let chunk = match output.recv_timeout(POLL_INTERVAL) {
            Ok(chunk) => chunk,
            Err(RecvTimeoutError::Timeout) => {
                // On Windows the output only ends once the terminal itself is closed.
                if master.is_some() && matches!(child.try_wait(), Ok(Some(_)) | Err(_)) {
                    master = None;
                }
                continue;
            }
            Err(RecvTimeoutError::Disconnected) => break,
        };

        let lines = screen.read(&chunk);
        // The question may or may not end its line.
        let asked = |line: &str| line.contains(PASSWORD_PROMPT);
        if !typed && (lines.iter().any(|line| asked(line)) || asked(&screen.unfinished_line())) {
            typed = true;
            thread::sleep(PROMPT_SETTLES);
            let sent = keyboard
                .write_all(format!("{password}\r").as_bytes())
                .and_then(|()| keyboard.flush());
            if let Err(error) = sent {
                // It would wait for the password forever.
                let _ = child.kill();
                let _ = child.wait();
                return Err(error.to_string());
            }
        }
        for line in &lines {
            report(line);
        }
        if screen.take_cursor_question() {
            // Windows waits for this answer before it shows anything.
            let _ = keyboard
                .write_all(b"\x1b[1;1R")
                .and_then(|()| keyboard.flush());
        }
    }

    report(&screen.finish_line());

    let status = child.wait().map_err(to_string)?;
    if stopped {
        return Ok(ProcessRunOutput {
            stdout: text,
            stderr: format!("{CANCELLED_MESSAGE}\n"),
            exit_code: None,
            success: false,
        });
    }
    Ok(ProcessRunOutput {
        stdout: text,
        stderr: String::new(),
        exit_code: i32::try_from(status.exit_code()).ok(),
        success: status.success(),
    })
}

fn read_chunks(mut reader: Box<dyn Read + Send>) -> mpsc::Receiver<Vec<u8>> {
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        let mut buffer = [0; 8192];
        while let Ok(length) = reader.read(&mut buffer) {
            if length == 0 || sender.send(buffer[..length].to_vec()).is_err() {
                break;
            }
        }
    });
    receiver
}

/// Turns what a terminal is told to draw back into plain lines.
#[derive(Default)]
struct Screen {
    line: Vec<u8>,
    state: ScreenState,
    parameters: Vec<u8>,
    cursor_question: bool,
}

#[derive(Default, Clone, Copy, PartialEq)]
enum ScreenState {
    #[default]
    Text,
    Escape,
    /// A command such as "move the cursor", which ends with a letter.
    Command,
    /// A window title and the like, which ends with a bell or an escape.
    Title,
}

impl Screen {
    fn read(&mut self, bytes: &[u8]) -> Vec<String> {
        let mut lines = Vec::new();
        for &byte in bytes {
            match (self.state, byte) {
                (_, 0x1b) => self.state = ScreenState::Escape,
                (ScreenState::Text, b'\n') => lines.push(self.finish_line()),
                (ScreenState::Text, b'\t' | b' '..) => self.line.push(byte),
                (ScreenState::Text, _) => {}
                (ScreenState::Escape, b'[') => {
                    self.parameters.clear();
                    self.state = ScreenState::Command;
                }
                (ScreenState::Escape, b']') => self.state = ScreenState::Title,
                (ScreenState::Escape, _) => self.state = ScreenState::Text,
                (ScreenState::Command, b'@'..=b'~') => {
                    self.state = ScreenState::Text;
                    match byte {
                        // A jump to another row starts a new line.
                        b'H' | b'f' if !self.line.is_empty() => lines.push(self.finish_line()),
                        // Runs of spaces are drawn as a jump to the right.
                        b'C' => self
                            .line
                            .extend(vec![b' '; self.parameter().clamp(1, 1000)]),
                        b'n' if self.parameter() == 6 => self.cursor_question = true,
                        _ => {}
                    }
                }
                (ScreenState::Command, _) => self.parameters.push(byte),
                (ScreenState::Title, 0x07) => self.state = ScreenState::Text,
                (ScreenState::Title, _) => {}
            }
        }
        lines
    }

    fn take_cursor_question(&mut self) -> bool {
        std::mem::take(&mut self.cursor_question)
    }

    fn finish_line(&mut self) -> String {
        let line = self.unfinished_line();
        self.line.clear();
        line
    }

    fn unfinished_line(&self) -> String {
        String::from_utf8_lossy(&self.line).trim_end().to_string()
    }

    fn parameter(&self) -> usize {
        std::str::from_utf8(&self.parameters)
            .ok()
            .and_then(|text| text.parse().ok())
            .unwrap_or(1)
    }
}

const PRIVATE_PREFIX: &str = "chatexportmate-private-";
const LOCK_FILE: &str = "in-use.lock";

struct PrivateTempFolder {
    path: PathBuf,
    /// Held while the folder is in use. The system lets go of it after a crash or a power cut.
    lock: Option<File>,
}

impl PrivateTempFolder {
    fn create() -> Result<Self, String> {
        remove_forgotten_folders();
        Self::create_in(&env::temp_dir())
    }

    fn create_in(root: &Path) -> Result<Self, String> {
        let path = root.join(format!(
            "{PRIVATE_PREFIX}{}-{}",
            std::process::id(),
            timestamp_millis()
        ));
        fs::create_dir_all(&path).map_err(to_string)?;
        let lock = File::create(path.join(LOCK_FILE)).map_err(to_string)?;
        lock.try_lock().map_err(to_string)?;
        Ok(Self {
            path,
            lock: Some(lock),
        })
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for PrivateTempFolder {
    fn drop(&mut self) {
        drop(self.lock.take());
        // Windows can hold a file for a moment after the program using it was stopped.
        for _ in 0..20 {
            if fs::remove_dir_all(&self.path).is_ok() || !self.path.exists() {
                return;
            }
            thread::sleep(POLL_INTERVAL);
        }
    }
}

/// Removes the readable messages that a crash or a power cut left behind.
pub fn remove_forgotten_folders() {
    remove_forgotten(&env::temp_dir());
}

fn remove_forgotten(root: &Path) {
    let entries = fs::read_dir(root).into_iter().flatten().flatten();
    for entry in entries {
        let ours = entry
            .file_name()
            .to_string_lossy()
            .starts_with(PRIVATE_PREFIX);
        if ours && is_forgotten(&entry.path()) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

/// A running export, in this app or another copy of it, holds the lock.
fn is_forgotten(folder: &Path) -> bool {
    File::options()
        .write(true)
        .create(true)
        .truncate(false)
        .open(folder.join(LOCK_FILE))
        .is_ok_and(|lock| lock.try_lock().is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_folders_nobody_uses_are_forgotten() {
        let root = crate::support::test_support::TempFolder::new("forgotten");
        let folder = |name: &str| {
            let path = root.join(name);
            fs::create_dir_all(&path).unwrap();
            fs::write(path.join("crabapple-sms.db"), "messages").unwrap();
            path
        };
        let crashed = folder(&format!("{PRIVATE_PREFIX}1-1"));
        fs::write(crashed.join(LOCK_FILE), "").unwrap();
        let without_lock = folder(&format!("{PRIVATE_PREFIX}2-2"));
        let unrelated = folder("someone-else");
        let running = PrivateTempFolder::create_in(&root).unwrap();

        remove_forgotten(&root);

        assert!(!crashed.exists());
        assert!(!without_lock.exists());
        assert!(unrelated.exists());
        assert!(running.path().exists());

        let path = running.path().to_path_buf();
        drop(running);
        assert!(!path.exists());
    }

    #[test]
    fn terminal_drawing_becomes_plain_lines() {
        let mut screen = Screen::default();

        assert_eq!(
            screen.read(b"\x1b[?25l\x1b]0;title\x07Exporting\x1b[1Cto \x1b[1mhere\x1b[m\r\nnext"),
            ["Exporting to here"]
        );
        assert_eq!(
            screen.read(b" line\x1b[5;1Hlast\r\n"),
            ["next line", "last"]
        );
    }

    #[test]
    fn a_character_split_between_reads_survives() {
        let mut screen = Screen::default();
        let bytes = "Zoë\n".as_bytes();

        assert!(screen.read(&bytes[..3]).is_empty());
        assert_eq!(screen.read(&bytes[3..]), ["Zoë"]);
    }

    #[test]
    fn the_cursor_question_is_noticed_once() {
        let mut screen = Screen::default();
        screen.read(b"\x1b[6n");

        assert!(screen.take_cursor_question());
        assert!(!screen.take_cursor_question());
    }

    #[test]
    fn a_program_that_insists_on_a_terminal_gets_the_password() {
        // Fails unless its input is a real terminal, like imessage-exporter does.
        #[cfg(windows)]
        let (program, script) = (
            "powershell",
            "if ([Console]::IsInputRedirected) { 'no terminal'; exit 3 }; 'Enter password (input hidden):'; $typed = [Console]::ReadLine(); if ($typed -eq 'opensesame') { 'The opensesame password works'; \"temp $env:TEMP\" } else { exit 4 }",
        );
        #[cfg(not(windows))]
        let (program, script) = (
            "sh",
            "[ -t 0 ] || { echo 'no terminal'; exit 3; }; echo 'Enter password (input hidden):'; read typed; [ \"$typed\" = opensesame ] || exit 4; echo 'The opensesame password works'; echo \"temp $TMPDIR\"",
        );
        let flag = if cfg!(windows) { "-Command" } else { "-c" };
        let mut emitted = Vec::new();

        let output = run_with_password(
            program,
            &[flag.to_string(), script.to_string()],
            "opensesame",
            &CancelFlag::default(),
            |_, line| emitted.push(line.to_string()),
        );

        assert!(output.success, "{}", output.stdout);
        let lines = output.stdout.lines().collect::<Vec<_>>();
        assert!(
            lines.contains(&"The opensesame password works"),
            "{lines:?}"
        );
        for shown in [&lines, &emitted.iter().map(String::as_str).collect()] {
            assert!(!shown.iter().any(|line| line.trim() == "opensesame"));
        }
        let temp = output
            .stdout
            .lines()
            .find_map(|line| line.strip_prefix("temp "))
            .expect("the private temp folder");
        assert!(temp.contains(PRIVATE_PREFIX));
        assert!(!Path::new(temp).exists(), "left {temp} behind");
    }

    /// Runs the real exporter. Set CHAT_EXPORT_MATE_EXPORTER to its path, and
    /// CHAT_EXPORT_MATE_SAMPLE_BACKUP to a backup made by `write_sample_backup`.
    #[test]
    #[ignore = "needs imessage-exporter"]
    fn the_real_exporter_accepts_the_password() {
        let path = |name| env::var(name).unwrap_or_else(|_| panic!("set {name}"));
        let output = crate::support::test_support::TempFolder::new("terminal-export");

        for (password, answer) in [("opensesame", "Done!"), ("wrong", "password was incorrect")] {
            let args = [
                "-f",
                "txt",
                "-o",
                &output.join(password).to_string_lossy(),
                "-a",
                "iOS",
                "-p",
                &path("CHAT_EXPORT_MATE_SAMPLE_BACKUP"),
                "--no-progress",
            ]
            .map(str::to_string);
            let result = run_with_password(
                &path("CHAT_EXPORT_MATE_EXPORTER"),
                &args,
                password,
                &CancelFlag::default(),
                |_, _| {},
            );
            assert!(result.stdout.contains(answer), "{}", result.stdout);
            assert_eq!(result.success, password == "opensesame");
        }
    }
}
