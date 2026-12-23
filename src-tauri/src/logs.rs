//! Saved run logs and support bundles. Everything stays in the local app data folder.

use crate::{
    exporter::management_state,
    support::{app_data_path, path_text, timestamp_millis, to_string},
};
use serde::Serialize;
use std::{
    cmp::Reverse,
    collections::HashMap,
    env,
    fs::{self, File},
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
};
use tauri::AppHandle;

const RUN_LOG_DIR: &str = "run-logs";
const DIAGNOSTIC_LOG_DIR: &str = "diagnostic-logs";
const SUPPORT_BUNDLE_DIR: &str = "support-bundles";
const MAX_LOG_PREVIEW_BYTES: u64 = 200_000;

#[derive(Clone, Copy)]
pub enum RunLogKind {
    Export,
    Diagnostic,
}

impl RunLogKind {
    fn from_name(name: &str) -> Option<Self> {
        match name {
            "export" => Some(Self::Export),
            "diagnostic" => Some(Self::Diagnostic),
            _ => None,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::Export => "export",
            Self::Diagnostic => "diagnostic",
        }
    }

    fn folder(self) -> &'static str {
        match self {
            Self::Export => RUN_LOG_DIR,
            Self::Diagnostic => DIAGNOSTIC_LOG_DIR,
        }
    }
}

/// Everything a saved run log records. The backup password must already be redacted.
pub struct RunLog<'a> {
    pub kind: RunLogKind,
    pub started_at: &'a str,
    pub completed_at: &'a str,
    pub success: bool,
    pub cancelled: bool,
    pub exit_code: Option<i32>,
    pub output_path: Option<&'a str>,
    pub csv_path: Option<&'a str>,
    /// What the person asked for. The command alone cannot tell plain text from a full spreadsheet.
    pub format: Option<&'a str>,
    pub command: &'a str,
    pub stdout: &'a str,
    pub stderr: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredLogEntry {
    id: String,
    kind: &'static str,
    file_name: String,
    path: String,
    command: Option<String>,
    format: Option<String>,
    success: Option<bool>,
    cancelled: bool,
    exit_code: Option<i32>,
    started_at: Option<String>,
    completed_at: Option<String>,
    output_path: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredLogDetail {
    entry: StoredLogEntry,
    content: String,
    size: u64,
    truncated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SupportBundleResult {
    bundle_path: String,
    manifest_path: String,
    log_count: usize,
    created_at: String,
}

pub fn write_run_log(app: &AppHandle, log: &RunLog) -> Result<PathBuf, String> {
    let root = app_data_path(app, log.kind.folder())?;
    fs::create_dir_all(&root).map_err(to_string)?;
    let path = root.join(format!("{}-run-{}.log", log.kind.name(), log.started_at));
    fs::write(&path, format_run_log(log)).map_err(to_string)?;
    Ok(path)
}

fn format_run_log(log: &RunLog) -> String {
    let mut content = format!(
        "started_at: {}\ncompleted_at: {}\nsuccess: {}\n",
        log.started_at, log.completed_at, log.success
    );
    if log.cancelled {
        content.push_str("cancelled: true\n");
    }
    let exit_code = log
        .exit_code
        .map_or_else(|| "none".to_string(), |code| code.to_string());
    content.push_str(&format!("exit_code: {exit_code}\n"));
    if let Some(output_path) = log.output_path {
        let csv_path = log.csv_path.unwrap_or("none");
        content.push_str(&format!(
            "output_path: {output_path}\ncsv_path: {csv_path}\n"
        ));
    }
    if let Some(format) = log.format {
        content.push_str(&format!("format: {format}\n"));
    }
    content.push_str(&format!(
        "command: {}\n\nstdout:\n{}\n\nstderr:\n{}\n",
        log.command, log.stdout, log.stderr
    ));
    content
}

/// Whether a path is one of the logs this app wrote.
pub fn is_stored_log(app: &AppHandle, path: &Path) -> bool {
    [RunLogKind::Export, RunLogKind::Diagnostic]
        .into_iter()
        .filter_map(|kind| app_data_path(app, kind.folder()).ok())
        .any(|folder| is_log_in(&folder, path))
}

fn is_log_in(folder: &Path, path: &Path) -> bool {
    path.parent() == Some(folder)
        && path
            .file_name()
            .is_some_and(|name| is_safe_log_file_name(&name.to_string_lossy()))
        && path.is_file()
}

/// Lists saved logs, newest first.
pub fn list_stored_logs(app: &AppHandle) -> Result<Vec<StoredLogEntry>, String> {
    let mut logs = Vec::new();
    for kind in [RunLogKind::Export, RunLogKind::Diagnostic] {
        for path in log_files(&app_data_path(app, kind.folder())?)? {
            if let Ok(file) = File::open(&path) {
                logs.push(parse_stored_log(kind, &path, BufReader::new(file)));
            }
        }
    }
    logs.sort_by_cached_key(|log| {
        Reverse(
            log.started_at
                .as_deref()
                .and_then(|value| value.parse::<u64>().ok())
                .unwrap_or_default(),
        )
    });
    Ok(logs)
}

pub fn get_stored_log_detail(
    app: &AppHandle,
    kind: &str,
    file_name: &str,
) -> Result<StoredLogDetail, String> {
    if !is_safe_log_file_name(file_name) {
        return Err("Choose a saved ChatExportMate log file.".to_string());
    }
    let kind = RunLogKind::from_name(kind).ok_or("Choose an export or diagnostic log.")?;
    let path = app_data_path(app, kind.folder())?.join(file_name);
    if !path.is_file() {
        return Err("The selected log file no longer exists.".to_string());
    }

    let size = fs::metadata(&path).map_err(to_string)?.len();
    let content = read_log_preview(&path)?;

    Ok(StoredLogDetail {
        entry: parse_stored_log(kind, &path, content.as_bytes()),
        content,
        size,
        truncated: size > MAX_LOG_PREVIEW_BYTES,
    })
}

pub fn create_support_bundle(app: &AppHandle) -> Result<SupportBundleResult, String> {
    let created_at = timestamp_millis();
    let bundle_path =
        app_data_path(app, SUPPORT_BUNDLE_DIR)?.join(format!("support-bundle-{created_at}"));
    let logs_path = bundle_path.join("logs");
    fs::create_dir_all(&logs_path).map_err(to_string)?;

    let copy_logs =
        |folder: &str| copy_log_files(&app_data_path(app, folder)?, &logs_path.join(folder));
    let export_log_count = copy_logs(RUN_LOG_DIR)?;
    let diagnostic_log_count = copy_logs(DIAGNOSTIC_LOG_DIR)?;
    let manifest_path = bundle_path.join("manifest.txt");
    fs::write(
        &manifest_path,
        support_bundle_manifest(app, &created_at, export_log_count, diagnostic_log_count),
    )
    .map_err(to_string)?;

    Ok(SupportBundleResult {
        bundle_path: path_text(&bundle_path),
        manifest_path: path_text(&manifest_path),
        log_count: export_log_count + diagnostic_log_count,
        created_at,
    })
}

fn log_files(root: &Path) -> Result<Vec<PathBuf>, String> {
    if !root.exists() {
        return Ok(Vec::new());
    }

    Ok(fs::read_dir(root)
        .map_err(to_string)?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|extension| extension == "log"))
        .collect())
}

fn copy_log_files(source_root: &Path, destination_root: &Path) -> Result<usize, String> {
    let files = log_files(source_root)?;
    if files.is_empty() {
        return Ok(0);
    }

    fs::create_dir_all(destination_root).map_err(to_string)?;
    for path in &files {
        if let Some(file_name) = path.file_name() {
            fs::copy(path, destination_root.join(file_name)).map_err(to_string)?;
        }
    }
    Ok(files.len())
}

fn support_bundle_manifest(
    app: &AppHandle,
    created_at: &str,
    export_log_count: usize,
    diagnostic_log_count: usize,
) -> String {
    let exporter = management_state(app);
    let active_version = exporter.active_version.as_deref().unwrap_or("none");
    let installed_versions = if exporter.installed_versions.is_empty() {
        "none".to_string()
    } else {
        exporter.installed_versions.join(", ")
    };

    format!(
        "ChatExportMate support bundle\n\
created_at: {created_at}\n\
os: {}\n\
arch: {}\n\
export_logs: {export_log_count}\n\
diagnostic_logs: {diagnostic_log_count}\n\
active_managed_version: {active_version}\n\
installed_managed_versions: {installed_versions}\n\
cached_release_assets: {}\n\n\
Privacy note: this bundle is created locally and is not uploaded by ChatExportMate. Logs may contain local file paths, exporter command arguments, stdout, stderr, and other troubleshooting details. Backup passwords are not written to logs or support bundles. Review the files before sharing them in a bug report.\n",
        env::consts::OS,
        env::consts::ARCH,
        exporter.cached_assets.len(),
    )
}

fn parse_stored_log(kind: RunLogKind, path: &Path, content: impl BufRead) -> StoredLogEntry {
    let mut header = parse_log_header(content);
    let file_name = path
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_default();

    StoredLogEntry {
        id: format!("{}:{file_name}", kind.name()),
        kind: kind.name(),
        file_name,
        path: path_text(path),
        success: header.get("success").and_then(|value| value.parse().ok()),
        cancelled: header.get("cancelled").is_some_and(|value| value == "true"),
        exit_code: header.get("exit_code").and_then(|value| value.parse().ok()),
        command: header.remove("command"),
        format: header.remove("format"),
        started_at: header.remove("started_at"),
        completed_at: header.remove("completed_at"),
        output_path: header.remove("output_path"),
    }
}

/// Reads only the lines before the first blank one. Logs also hold the full tool output, which
/// can be large, and listing them must not load all of it.
fn parse_log_header(content: impl BufRead) -> HashMap<String, String> {
    content
        .lines()
        .map_while(Result::ok)
        .take_while(|line| !line.trim().is_empty())
        .filter_map(|line| {
            line.split_once(": ")
                .map(|(key, value)| (key.to_string(), value.to_string()))
        })
        .collect()
}

fn is_safe_log_file_name(file_name: &str) -> bool {
    !file_name.is_empty()
        && file_name.ends_with(".log")
        && file_name.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '-' | '_')
        })
}

fn read_log_preview(path: &Path) -> Result<String, String> {
    let mut content = Vec::new();
    File::open(path)
        .and_then(|file| file.take(MAX_LOG_PREVIEW_BYTES).read_to_end(&mut content))
        .map_err(to_string)?;
    Ok(String::from_utf8_lossy(&content).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::support::test_support::TempFolder;

    #[test]
    fn log_file_names_must_be_local_log_files() {
        assert!(is_safe_log_file_name("export-run-123.log"));
        assert!(is_safe_log_file_name("diagnostic_run.123.log"));
        assert!(!is_safe_log_file_name(""));
        assert!(!is_safe_log_file_name("../export-run-123.log"));
        assert!(!is_safe_log_file_name("C:\\logs\\export-run-123.log"));
        assert!(!is_safe_log_file_name("export-run-123.txt"));
    }

    #[test]
    fn only_real_logs_directly_in_the_log_folder_can_be_opened() {
        let root = TempFolder::new("openable-logs");
        let logs = root.join("run-logs");
        fs::create_dir_all(logs.join("deeper")).unwrap();
        for name in ["export-run-1.log", "program.exe", "deeper/export-run-2.log"] {
            fs::write(logs.join(name), "").unwrap();
        }
        fs::write(root.join("outside.log"), "").unwrap();

        assert!(is_log_in(&logs, &logs.join("export-run-1.log")));
        for path in [
            logs.join("export-run-9.log"),
            logs.join("program.exe"),
            logs.join("deeper").join("export-run-2.log"),
            root.join("outside.log"),
            logs.join("..").join("outside.log"),
        ] {
            assert!(!is_log_in(&logs, &path), "{}", path.display());
        }
    }

    #[test]
    fn log_preview_caps_large_files() {
        let root = TempFolder::new("log-preview");
        let path = root.join("export-run-large.log");
        fs::write(&path, "a".repeat(MAX_LOG_PREVIEW_BYTES as usize + 32)).unwrap();

        assert_eq!(
            read_log_preview(&path).unwrap().len(),
            MAX_LOG_PREVIEW_BYTES as usize
        );
    }

    #[test]
    fn a_written_run_log_lists_with_the_same_details() {
        let log = RunLog {
            kind: RunLogKind::Export,
            started_at: "1000",
            completed_at: "2000",
            success: false,
            cancelled: true,
            exit_code: None,
            output_path: Some("C:\\Exports"),
            csv_path: None,
            format: Some("html"),
            command: "imessage-exporter -f html",
            stdout: "success: true\nlots of output",
            stderr: "",
        };

        let entry = parse_stored_log(
            RunLogKind::Export,
            Path::new("export-run-1000.log"),
            format_run_log(&log).as_bytes(),
        );

        assert_eq!(entry.id, "export:export-run-1000.log");
        assert_eq!(entry.success, Some(false));
        assert!(entry.cancelled);
        assert_eq!(entry.exit_code, None);
        assert_eq!(entry.started_at.as_deref(), Some("1000"));
        assert_eq!(entry.output_path.as_deref(), Some("C:\\Exports"));
        assert_eq!(entry.command.as_deref(), Some("imessage-exporter -f html"));
        assert_eq!(entry.format.as_deref(), Some("html"));
    }

    #[test]
    fn listing_logs_does_not_read_past_the_header() {
        struct FailsAfterHeader(&'static [u8]);
        impl Read for FailsAfterHeader {
            fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
                assert!(!self.0.is_empty(), "read past the header");
                self.0.read(buffer)
            }
        }

        let header = parse_log_header(BufReader::new(FailsAfterHeader(
            b"started_at: 1\nsuccess: true\n\n",
        )));

        assert_eq!(header.len(), 2);
    }
}
