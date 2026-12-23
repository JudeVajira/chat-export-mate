//! Runs the external exporter and streams its output to the UI.

use crate::{
    runs::{CancelFlag, CANCELLED_MESSAGE},
    support::timestamp_millis,
};
use serde::Serialize;
use std::{
    ffi::OsStr,
    io::{BufRead, BufReader, Read},
    process::{Command, Stdio},
    sync::mpsc::{self, RecvTimeoutError},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter};

const PROCESS_OUTPUT_EVENT: &str = "chatexportmate://process-output";
const CANCEL_POLL_INTERVAL: Duration = Duration::from_millis(100);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProcessOutputEvent<'a> {
    event_id: &'a str,
    kind: &'a str,
    stream: &'a str,
    line: &'a str,
    timestamp: String,
}

pub struct ProcessRunOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: Option<i32>,
    pub success: bool,
}

impl ProcessRunOutput {
    pub fn failed(stderr: String) -> Self {
        Self {
            stdout: String::new(),
            stderr,
            exit_code: None,
            success: false,
        }
    }
}

struct ProcessPipeChunk {
    stream: &'static str,
    text: String,
}

/// Sends live output for one run to the UI.
pub struct OutputEvents<'a> {
    pub app: &'a AppHandle,
    pub event_id: &'a str,
    pub kind: &'a str,
}

impl OutputEvents<'_> {
    pub fn emit(&self, stream: &str, line: &str) {
        let _ = self.app.emit(
            PROCESS_OUTPUT_EVENT,
            ProcessOutputEvent {
                event_id: self.event_id,
                kind: self.kind,
                stream,
                line,
                timestamp: timestamp_millis(),
            },
        );
    }
}

/// Builds a command that never flashes a console window over the app on Windows.
pub fn background_command(program: impl AsRef<OsStr>) -> Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut command = Command::new(program);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    command
}

/// The interface recognises these words. Without them, "file not found" sounds like the backup.
pub fn describe_start_error(error: impl std::fmt::Display) -> String {
    format!("Could not start the export tool: {error}")
}

/// Runs a program to completion. One that has to ask for the backup password runs in
/// [`crate::terminal`] instead.
pub fn run_process(
    executable_path: &str,
    args: &[String],
    cancel: &CancelFlag,
    mut emit_output: impl FnMut(&str, &str),
) -> ProcessRunOutput {
    let mut command = background_command(executable_path);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            let stderr = describe_start_error(error);
            emit_output("stderr", &stderr);
            return ProcessRunOutput::failed(stderr);
        }
    };

    let mut stdout = String::new();
    let mut stderr = String::new();

    let (sender, receiver) = mpsc::channel::<ProcessPipeChunk>();
    if let Some(stdout) = child.stdout.take() {
        spawn_pipe_reader(stdout, "stdout", sender.clone());
    }
    if let Some(stderr) = child.stderr.take() {
        spawn_pipe_reader(stderr, "stderr", sender.clone());
    }
    drop(sender);

    let mut stopped = false;
    loop {
        if !stopped && cancel.is_cancelled() {
            stopped = true;
            let _ = child.kill();
        }

        let chunk = match receiver.recv_timeout(CANCEL_POLL_INTERVAL) {
            Ok(chunk) => chunk,
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => break,
        };
        let line = chunk.text.trim_end_matches(['\r', '\n']);
        if !line.is_empty() {
            emit_output(chunk.stream, line);
        }
        if chunk.stream == "stdout" {
            stdout.push_str(&chunk.text);
        } else {
            stderr.push_str(&chunk.text);
        }
    }

    let status = child.wait();
    if stopped {
        push_line(&mut stderr, CANCELLED_MESSAGE);
        return ProcessRunOutput {
            stdout,
            stderr,
            exit_code: None,
            success: false,
        };
    }

    match status {
        Ok(status) => ProcessRunOutput {
            stdout,
            stderr,
            exit_code: status.code(),
            success: status.success(),
        },
        Err(error) => {
            let message = error.to_string();
            push_line(&mut stderr, &message);
            emit_output("stderr", &message);
            ProcessRunOutput {
                stdout,
                stderr,
                exit_code: None,
                success: false,
            }
        }
    }
}

pub fn redact(text: &str, secret: Option<&str>) -> String {
    match secret.filter(|secret| !secret.is_empty()) {
        Some(secret) => text.replace(secret, "[REDACTED]"),
        None => text.to_string(),
    }
}

fn push_line(text: &mut String, line: &str) {
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str(line);
    text.push('\n');
}

fn spawn_pipe_reader(
    reader: impl Read + Send + 'static,
    stream: &'static str,
    sender: mpsc::Sender<ProcessPipeChunk>,
) {
    let _ = thread::spawn(move || {
        let mut reader = BufReader::new(reader);
        let mut buffer = Vec::new();
        loop {
            buffer.clear();
            let chunk = match reader.read_until(b'\n', &mut buffer) {
                Ok(0) => break,
                Ok(_) => ProcessPipeChunk {
                    stream,
                    text: String::from_utf8_lossy(&buffer).into_owned(),
                },
                Err(error) => {
                    let _ = sender.send(ProcessPipeChunk {
                        stream: "stderr",
                        text: format!("Could not read process {stream}: {error}\n"),
                    });
                    break;
                }
            };
            if sender.send(chunk).is_err() {
                break;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Cursor, time::Instant};

    #[test]
    fn pipe_reader_keeps_original_line_endings() {
        let (sender, receiver) = mpsc::channel();
        spawn_pipe_reader(Cursor::new(b"first\r\nsecond".to_vec()), "stdout", sender);

        let chunks = receiver
            .into_iter()
            .map(|chunk| (chunk.stream, chunk.text))
            .collect::<Vec<_>>();

        assert_eq!(
            chunks,
            [
                ("stdout", "first\r\n".to_string()),
                ("stdout", "second".to_string())
            ]
        );
    }

    #[test]
    fn redact_removes_exact_secret_values() {
        let secret = "correct horse battery staple";

        assert_eq!(
            redact("password was correct horse battery staple", Some(secret)),
            "password was [REDACTED]"
        );
        assert_eq!(redact("nothing to hide", Some("")), "nothing to hide");
        assert_eq!(redact("nothing to hide", None), "nothing to hide");
    }

    #[test]
    fn output_is_returned_and_emitted_line_by_line() {
        let (executable, args) = shell(
            "Write-Output 'first'; [Console]::Error.WriteLine('second')",
            "echo first; echo second >&2",
        );
        let mut emitted = Vec::new();

        let output = run_process(
            &executable,
            &args,
            &CancelFlag::default(),
            |stream, line| {
                emitted.push(format!("{stream} {line}"));
            },
        );
        emitted.sort();

        assert!(output.success, "stderr: {}", output.stderr);
        assert_eq!(output.stdout.trim_end(), "first");
        assert_eq!(output.stderr.trim_end(), "second");
        assert_eq!(emitted, ["stderr second", "stdout first"]);
    }

    #[test]
    fn cancelling_stops_a_running_process_promptly() {
        let (executable, args) = shell("Start-Sleep -Seconds 60", "exec sleep 60");
        let cancel = CancelFlag::default();
        let canceller = cancel.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(300));
            canceller.cancel();
        });

        let started = Instant::now();
        let output = run_process(&executable, &args, &cancel, |_, _| {});

        assert!(started.elapsed() < Duration::from_secs(20));
        assert!(!output.success);
        assert!(output.stderr.contains(CANCELLED_MESSAGE));
    }

    fn shell(powershell: &str, posix: &str) -> (String, Vec<String>) {
        let (program, args) = if cfg!(windows) {
            ("powershell.exe", vec!["-NoProfile", "-Command", powershell])
        } else {
            ("sh", vec!["-c", posix])
        };
        (
            program.to_string(),
            args.into_iter().map(str::to_string).collect(),
        )
    }
}
