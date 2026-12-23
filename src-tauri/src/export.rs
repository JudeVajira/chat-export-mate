//! Runs exports and exporter check-ups, and records what happened.

use crate::{
    csv::{write_transcript_lines_csv, CsvExport},
    finance_csv::{export_finance_csv, FinanceCsvLayout, FinanceCsvRequest, MessageFilters},
    logs::{write_run_log, RunLog, RunLogKind},
    process::{redact, run_process, OutputEvents, ProcessRunOutput},
    runs::{ActiveRuns, CancelFlag},
    support::{has_extension, path_text, plural_suffix, resolve_path, timestamp_millis},
    terminal::run_with_password,
};
use chrono::Local;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicUsize, Ordering},
};
use tauri::{AppHandle, Manager};

/// The complete output is in the saved log. The UI only needs enough to explain a failure.
const MAX_RETURNED_OUTPUT_BYTES: usize = 20_000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteExporterRequest {
    executable_path: String,
    args: Vec<String>,
    display_command: String,
    output_path: String,
    event_id: Option<String>,
    requested_format: Option<String>,
    csv_layout: Option<String>,
    platform: Option<String>,
    source_path: Option<String>,
    start_date: Option<String>,
    end_date: Option<String>,
    conversation_filter: Option<String>,
    backup_password: Option<String>,
}

impl ExecuteExporterRequest {
    fn wants_csv(&self) -> bool {
        self.requested_format.as_deref() == Some("csv")
    }

    /// Finance layouts are read straight from the database, without the external exporter.
    fn finance_layout(&self) -> Option<FinanceCsvLayout> {
        match OutputKind::from_request(self.requested_format.as_deref(), self.csv_layout.as_deref())
        {
            OutputKind::Finance(layout) => Some(layout),
            OutputKind::Exporter { .. } => None,
        }
    }

    fn exporter_extension(&self) -> &'static str {
        match OutputKind::from_request(self.requested_format.as_deref(), self.csv_layout.as_deref())
        {
            OutputKind::Exporter { extension } => extension,
            OutputKind::Finance(_) => "csv",
        }
    }

    fn backup_password(&self) -> Option<&str> {
        self.backup_password
            .as_deref()
            .filter(|password| !password.is_empty())
    }
}

/// What an export leaves behind, which decides how it gets along with files already there.
#[derive(Clone, Copy)]
pub enum OutputKind {
    /// Files from the external exporter, all with this extension.
    Exporter {
        extension: &'static str,
    },
    Finance(FinanceCsvLayout),
}

impl OutputKind {
    pub fn from_request(format: Option<&str>, csv_layout: Option<&str>) -> Self {
        match (format, csv_layout) {
            (Some("csv"), Some("transcriptLines")) | (Some("txt"), _) => {
                Self::Exporter { extension: "txt" }
            }
            (Some("csv"), layout) => Self::Finance(FinanceCsvLayout::from_request(layout)),
            _ => Self::Exporter { extension: "html" },
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRunResult {
    command: String,
    stdout: String,
    stderr: String,
    exit_code: Option<i32>,
    success: bool,
    cancelled: bool,
    started_at: String,
    completed_at: String,
    log_path: String,
    output_path: String,
    csv_path: Option<String>,
    row_count: Option<usize>,
    file_count: Option<usize>,
    sender_count: Option<usize>,
    /// Conversations the external exporter wrote. It also succeeds when nothing matched.
    conversation_count: Option<usize>,
    /// Photos still in Apple's HEIC format because there was no program to convert them.
    heic_count: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticRunRequest {
    executable_path: String,
    args: Vec<String>,
    display_command: String,
    event_id: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticRunResult {
    command: String,
    stdout: String,
    stderr: String,
    exit_code: Option<i32>,
    success: bool,
    started_at: String,
    completed_at: String,
    log_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputAccessResult {
    path: String,
    resolved_path: String,
    /// Where the export will really go: the chosen folder, or a new one inside it.
    export_path: String,
    /// The file or folder from an earlier export that this one replaces.
    replaces: Option<String>,
    writable: bool,
    checked_at: String,
    detail: String,
    error: Option<String>,
}

pub fn execute_export(
    app: &AppHandle,
    request: ExecuteExporterRequest,
) -> Result<ExportRunResult, String> {
    let finance_layout = request.finance_layout();
    if request.executable_path.trim().is_empty() && finance_layout.is_none() {
        return Err("Choose or install imessage-exporter before running an export.".to_string());
    }

    let started_at = timestamp_millis();
    let event_id = request
        .event_id
        .clone()
        .unwrap_or_else(|| format!("export-{started_at}"));
    let run = app.state::<ActiveRuns>().start(&event_id);
    let events = OutputEvents {
        app,
        event_id: &event_id,
        kind: "export",
    };

    let command = match finance_layout {
        Some(layout) => format!("ChatExportMate structured export: {}", layout.label()),
        None => request.display_command.clone(),
    };
    let (output, csv) = match finance_layout {
        Some(layout) => run_finance_export(&request, layout, &run.flag, &events),
        None => run_exporter(&request, &run.flag, &events),
    };
    let stdout = redact(&output.stdout, request.backup_password());
    let stderr = redact(&output.stderr, request.backup_password());
    let cancelled = run.flag.is_cancelled() && !output.success;
    let completed_at = timestamp_millis();
    let written = match finance_layout {
        None if output.success => Some(ExporterFiles::in_folder(
            &resolve_path(&request.output_path),
            request.exporter_extension(),
        )),
        _ => None,
    };
    let csv_path = csv.as_ref().map(|csv| path_text(&csv.path));

    let log_path = save_log(
        app,
        &RunLog {
            kind: RunLogKind::Export,
            started_at: &started_at,
            completed_at: &completed_at,
            success: output.success,
            cancelled,
            exit_code: output.exit_code,
            output_path: Some(&request.output_path),
            csv_path: csv_path.as_deref(),
            format: request.requested_format.as_deref(),
            command: &command,
            stdout: &stdout,
            stderr: &stderr,
        },
    );

    Ok(ExportRunResult {
        command,
        stdout: tail(stdout),
        stderr: tail(stderr),
        exit_code: output.exit_code,
        success: output.success,
        cancelled,
        started_at,
        completed_at,
        log_path,
        output_path: request.output_path,
        csv_path,
        row_count: csv.as_ref().map(|csv| csv.row_count),
        file_count: csv.as_ref().map(|csv| csv.file_count),
        sender_count: csv.and_then(|csv| csv.sender_count),
        conversation_count: written.as_ref().map(|files| files.conversations),
        heic_count: written.map(|files| files.heic_photos),
    })
}

fn run_finance_export(
    request: &ExecuteExporterRequest,
    layout: FinanceCsvLayout,
    cancel: &CancelFlag,
    events: &OutputEvents,
) -> (ProcessRunOutput, Option<CsvExport>) {
    let export = export_finance_csv(
        &FinanceCsvRequest {
            platform: request.platform.as_deref(),
            source_path: request.source_path.as_deref(),
            output_path: &request.output_path,
            layout,
            filters: MessageFilters {
                start_date: request.start_date.as_deref(),
                end_date: request.end_date.as_deref(),
                text: request.conversation_filter.as_deref(),
            },
            backup_password: request.backup_password(),
        },
        cancel,
        |line| events.emit("stdout", line),
    );

    match export {
        Ok(csv) => (
            ProcessRunOutput {
                stdout: describe_csv("structured CSV", &csv),
                stderr: String::new(),
                exit_code: Some(0),
                success: true,
            },
            Some(csv),
        ),
        Err(error) => (
            ProcessRunOutput::failed(format!(
                "ChatExportMate could not create structured CSV output: {error}\n"
            )),
            None,
        ),
    }
}

fn run_exporter(
    request: &ExecuteExporterRequest,
    cancel: &CancelFlag,
    events: &OutputEvents,
) -> (ProcessRunOutput, Option<CsvExport>) {
    let emit = |stream: &str, line: &str| events.emit(stream, line);
    let mut output = match request.backup_password() {
        Some(password) => run_with_password(
            &request.executable_path,
            &request.args,
            password,
            cancel,
            emit,
        ),
        None => run_process(&request.executable_path, &request.args, cancel, emit),
    };
    if !output.success || !request.wants_csv() {
        return (output, None);
    }

    events.emit("stdout", "Turning the transcripts into a spreadsheet.");
    match write_transcript_lines_csv(&resolve_path(&request.output_path)) {
        Ok(csv) => {
            output.stdout.push('\n');
            output.stdout.push_str(&describe_csv("CSV", &csv));
            (output, Some(csv))
        }
        Err(error) => {
            output.success = false;
            output.stderr.push_str(&format!(
                "\nChatExportMate could not create CSV from the text export: {error}\n"
            ));
            (output, None)
        }
    }
}

struct ExporterFiles {
    conversations: usize,
    heic_photos: usize,
}

impl ExporterFiles {
    /// Counts what an export left behind. The folder held nothing of this type before it ran.
    fn in_folder(folder: &Path, extension: &str) -> Self {
        let conversations = fs::read_dir(folder).map_or(0, |entries| {
            entries
                .filter_map(Result::ok)
                .map(|entry| entry.path())
                .filter(|path| has_extension(path, extension))
                // Messages that belong to no conversation go here, and the file always exists.
                .filter(|path| path.file_stem().is_some_and(|stem| stem != "orphaned"))
                .count()
        });
        Self {
            conversations,
            heic_photos: count_files_of_type(&folder.join("attachments"), "heic"),
        }
    }
}

fn count_files_of_type(folder: &Path, extension: &str) -> usize {
    fs::read_dir(folder).map_or(0, |entries| {
        entries
            .filter_map(Result::ok)
            .map(|entry| match entry.file_type() {
                Ok(kind) if kind.is_dir() => count_files_of_type(&entry.path(), extension),
                _ => usize::from(has_extension(&entry.path(), extension)),
            })
            .sum()
    })
}

fn describe_csv(label: &str, csv: &CsvExport) -> String {
    format!(
        "ChatExportMate created {label} output: {} ({} row{}, {} file{})\n",
        csv.path.display(),
        csv.row_count,
        plural_suffix(csv.row_count),
        csv.file_count,
        plural_suffix(csv.file_count),
    )
}

pub fn run_diagnostics(
    app: &AppHandle,
    request: DiagnosticRunRequest,
) -> Result<DiagnosticRunResult, String> {
    if request.executable_path.trim().is_empty() {
        return Err("Choose or install imessage-exporter before running diagnostics.".to_string());
    }

    let started_at = timestamp_millis();
    let event_id = request
        .event_id
        .unwrap_or_else(|| format!("diagnostic-{started_at}"));
    let run = app.state::<ActiveRuns>().start(&event_id);
    let events = OutputEvents {
        app,
        event_id: &event_id,
        kind: "diagnostic",
    };
    let output = run_process(
        &request.executable_path,
        &request.args,
        &run.flag,
        |stream, line| events.emit(stream, line),
    );
    let completed_at = timestamp_millis();

    let log_path = save_log(
        app,
        &RunLog {
            kind: RunLogKind::Diagnostic,
            started_at: &started_at,
            completed_at: &completed_at,
            success: output.success,
            cancelled: run.flag.is_cancelled() && !output.success,
            exit_code: output.exit_code,
            output_path: None,
            csv_path: None,
            format: None,
            command: &request.display_command,
            stdout: &output.stdout,
            stderr: &output.stderr,
        },
    );

    Ok(DiagnosticRunResult {
        command: request.display_command,
        stdout: tail(output.stdout),
        stderr: tail(output.stderr),
        exit_code: output.exit_code,
        success: output.success,
        started_at,
        completed_at,
        log_path,
    })
}

/// Returns the saved log's path, or nothing when it couldn't be saved. By now the messages are
/// written, so a full system drive must not make the whole run look failed.
fn save_log(app: &AppHandle, log: &RunLog) -> String {
    write_run_log(app, log).map_or_else(|_| String::new(), |path| path_text(&path))
}

/// Checks that files can be created in the chosen folder, or next to it if it is not there yet.
pub fn check_output_access(path: &str, output: OutputKind) -> OutputAccessResult {
    let checked_at = timestamp_millis();
    let path = path.trim().to_string();
    let resolved_path = if path.is_empty() {
        PathBuf::new()
    } else {
        resolve_path(&path)
    };

    let (detail, error) = if path.is_empty() {
        let detail = "Choose an output folder before checking write access.";
        (
            detail.to_string(),
            Some("Output folder is empty.".to_string()),
        )
    } else {
        match writable_probe_directory(&resolved_path) {
            Ok((folder, target_exists)) => match create_and_remove_file(&folder) {
                Ok(()) if target_exists => ("Output folder is writable.".to_string(), None),
                Ok(()) => (
                    "Parent folder is writable; the export folder can be created.".to_string(),
                    None,
                ),
                Err(error) => (
                    "Output folder is not writable.".to_string(),
                    Some(error.to_string()),
                ),
            },
            Err(error) => (error.clone(), Some(error)),
        }
    };

    let (export_path, replaces) = plan_output(&resolved_path, output, &today());
    OutputAccessResult {
        path,
        resolved_path: path_text(&resolved_path),
        export_path: path_text(&export_path),
        replaces,
        writable: error.is_none(),
        checked_at,
        detail,
        error,
    }
}

/// Works out where an export goes when the chosen folder may hold an earlier one.
///
/// The exporter refuses a folder that already has files of the type it writes. It also names photos
/// by numbers that repeat between phones, and can write thousands of files. So messages only go
/// straight into an empty folder. Anywhere else they get a new dated folder inside it, away from
/// what is already there. Finance files are replaced, because Spenlio expects them under the same
/// name every time.
fn plan_output(folder: &Path, output: OutputKind, today: &str) -> (PathBuf, Option<String>) {
    match output {
        OutputKind::Finance(layout) => {
            let name = layout.output_name();
            let replaces = folder.join(name).exists().then(|| name.to_string());
            (folder.to_path_buf(), replaces)
        }
        OutputKind::Exporter { .. } if has_visible_content(folder) => {
            let name = format!("Messages {today}");
            let mut candidate = folder.join(&name);
            let mut copy = 2;
            while candidate.exists() {
                candidate = folder.join(format!("{name} ({copy})"));
                copy += 1;
            }
            (candidate, None)
        }
        OutputKind::Exporter { .. } => (folder.to_path_buf(), None),
    }
}

/// Files that the system or this app keeps out of sight don't count.
fn has_visible_content(folder: &Path) -> bool {
    fs::read_dir(folder).is_ok_and(|entries| {
        entries.filter_map(Result::ok).any(|entry| {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            !name.starts_with('.') && name != "desktop.ini"
        })
    })
}

fn today() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

/// The app checks again whenever something may have changed, so two checks can overlap. Each needs
/// a file of its own, or one removes the other's and a good folder looks blocked.
fn create_and_remove_file(folder: &Path) -> std::io::Result<()> {
    static NEXT_ID: AtomicUsize = AtomicUsize::new(0);
    let file = folder.join(format!(
        ".chatexportmate-write-test-{}-{}.tmp",
        std::process::id(),
        NEXT_ID.fetch_add(1, Ordering::Relaxed)
    ));
    fs::write(&file, b"write test")?;
    fs::remove_file(&file)
}

fn writable_probe_directory(path: &Path) -> Result<(PathBuf, bool), String> {
    if path.is_dir() {
        return Ok((path.to_path_buf(), true));
    }
    if path.exists() {
        return Err("Output path points to a file. Choose a folder instead.".to_string());
    }

    match path.parent().filter(|parent| parent.is_dir()) {
        Some(parent) => Ok((parent.to_path_buf(), false)),
        None => {
            Err("Output folder does not exist and its parent folder was not found.".to_string())
        }
    }
}

fn tail(text: String) -> String {
    if text.len() <= MAX_RETURNED_OUTPUT_BYTES {
        return text;
    }

    let mut start = text.len() - MAX_RETURNED_OUTPUT_BYTES;
    while !text.is_char_boundary(start) {
        start += 1;
    }
    format!("… earlier output is in the saved log …\n{}", &text[start..])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::support::test_support::TempFolder;

    const PAGES: OutputKind = OutputKind::Exporter { extension: "html" };
    const TEXT: OutputKind = OutputKind::Exporter { extension: "txt" };

    #[test]
    fn overlapping_checks_do_not_make_a_good_folder_look_blocked() {
        let root = TempFolder::new("overlapping-checks");
        let path = path_text(&root);

        std::thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| {
                    for _ in 0..40 {
                        let check =
                            check_output_access(&path, OutputKind::Exporter { extension: "html" });
                        assert!(check.writable, "{:?}", check.error);
                    }
                });
            }
        });
        assert_eq!(fs::read_dir(&*root).unwrap().count(), 0);
    }

    #[test]
    fn output_access_covers_existing_new_and_unusable_folders() {
        let root = TempFolder::new("output-access");
        let file = root.join("file.txt");
        fs::write(&file, b"").unwrap();

        let writable = |path: &Path| check_output_access(&path_text(path), PAGES).writable;

        assert!(writable(&root));
        assert!(writable(&root.join("new")));
        assert!(!writable(&file));
        assert!(!writable(&root.join("a").join("b")));
        assert!(!check_output_access("  ", PAGES).writable);
        assert_eq!(fs::read_dir(&*root).unwrap().count(), 1);
    }

    #[test]
    fn counts_what_the_exporter_really_wrote() {
        let root = TempFolder::new("exporter-files");
        let count = |extension| ExporterFiles::in_folder(&root, extension);
        let photos = root.join("attachments").join("12");
        fs::create_dir_all(&photos).unwrap();
        fs::write(root.join("orphaned.html"), b"").unwrap();

        assert_eq!(count("html").conversations, 0);

        fs::write(root.join("Maya.html"), b"").unwrap();
        fs::write(photos.join("1.HEIC"), b"").unwrap();
        fs::write(photos.join("2.jpeg"), b"").unwrap();
        let files = count("html");
        assert_eq!((files.conversations, files.heic_photos), (1, 1));
        assert_eq!(count("txt").conversations, 0);
    }

    #[test]
    fn a_repeat_export_gets_a_new_dated_folder() {
        let root = TempFolder::new("output-repeat");
        let plan = |output| plan_output(&root, output, "2026-12-23").0;

        assert_eq!(plan(PAGES), root.to_path_buf());

        fs::write(root.join("Maya.html"), b"").unwrap();
        assert_eq!(plan(PAGES), root.join("Messages 2026-12-23"));
        assert_eq!(plan(TEXT), root.join("Messages 2026-12-23"));

        fs::create_dir(root.join("Messages 2026-12-23")).unwrap();
        assert_eq!(plan(PAGES), root.join("Messages 2026-12-23 (2)"));
    }

    #[test]
    fn messages_stay_apart_from_files_someone_already_has() {
        let root = TempFolder::new("output-shared");
        for hidden in [
            "desktop.ini",
            ".DS_Store",
            ".chatexportmate-write-test-1-1.tmp",
        ] {
            fs::write(root.join(hidden), b"").unwrap();
        }
        assert_eq!(plan_output(&root, PAGES, "today").0, root.to_path_buf());

        fs::write(root.join("Homework.docx"), b"").unwrap();
        assert_eq!(
            plan_output(&root, PAGES, "today").0,
            root.join("Messages today")
        );
    }

    #[test]
    fn finance_files_keep_their_name_and_say_what_they_replace() {
        let root = TempFolder::new("output-finance");
        let combined = OutputKind::from_request(Some("csv"), Some("spenlioCombined"));
        let by_sender = OutputKind::from_request(Some("csv"), Some("spenlioBySender"));
        let folder = root.to_path_buf();

        assert_eq!(
            plan_output(&root, combined, "today"),
            (folder.clone(), None)
        );

        fs::write(root.join("spenlio-sms-export.csv"), b"").unwrap();
        assert_eq!(
            plan_output(&root, combined, "today"),
            (folder.clone(), Some("spenlio-sms-export.csv".to_string()))
        );
        assert_eq!(plan_output(&root, by_sender, "today"), (folder, None));
    }

    #[test]
    fn the_full_spreadsheet_is_written_through_text_files() {
        let sheet = OutputKind::from_request(Some("csv"), Some("transcriptLines"));

        assert!(matches!(sheet, OutputKind::Exporter { extension: "txt" }));
        assert!(matches!(
            OutputKind::from_request(Some("csv"), None),
            OutputKind::Finance(_)
        ));
    }

    #[test]
    fn returned_output_keeps_the_end_without_splitting_characters() {
        let text = "é".repeat(MAX_RETURNED_OUTPUT_BYTES);
        let shortened = tail(text);

        assert!(shortened.len() < MAX_RETURNED_OUTPUT_BYTES + 100);
        assert!(shortened.ends_with('é'));
        assert_eq!(tail("short".to_string()), "short");
    }
}
