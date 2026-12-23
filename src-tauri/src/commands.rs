//! Tauri command layer.
//!
//! A plain `fn` command runs on the window's own thread and freezes the app until it returns.
//! Everything here touches files, processes or the network, so each command is `async` and does
//! its work on a blocking worker thread.

use crate::{
    backups::{self, IphoneBackupCandidate},
    export::{
        self, DiagnosticRunRequest, DiagnosticRunResult, ExecuteExporterRequest, ExportRunResult,
        OutputAccessResult, OutputKind,
    },
    exporter::{
        self, ExporterProbe, ExporterReleaseInfo, ManagedActivationResult, ManagedExporterState,
        ManagedInstallResult,
    },
    logs::{self, StoredLogDetail, StoredLogEntry, SupportBundleResult},
    preferences,
    runs::ActiveRuns,
    support::{path_text, resolve_path, to_string},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{env, path::Path};
use tauri::{async_runtime::spawn_blocking, AppHandle, State};
use tauri_plugin_opener::OpenerExt;

#[derive(Serialize)]
pub struct SystemSnapshot {
    os: &'static str,
    arch: &'static str,
    family: &'static str,
    default_exporter_name: String,
    executable_path: Option<String>,
    /// Opened from inside its ZIP file, so nothing it saves next to itself would last.
    inside_zip: bool,
}

#[derive(Deserialize)]
pub struct VersionRequest {
    version: String,
}

#[derive(Deserialize)]
pub struct PathRequest {
    path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputAccessRequest {
    output_path: String,
    requested_format: Option<String>,
    csv_layout: Option<String>,
}

#[derive(Deserialize)]
pub struct SavePreferencesRequest {
    preferences: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredLogRequest {
    kind: String,
    file_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelRunRequest {
    event_id: String,
}

/// Runs work off the window thread and reports a crash as an error instead of hanging the UI.
async fn in_background<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    spawn_blocking(work)
        .await
        .map_err(|error| format!("The task stopped unexpectedly: {error}"))
}

#[tauri::command]
pub async fn get_system_snapshot() -> Result<SystemSnapshot, String> {
    in_background(|| {
        let executable_path = env::current_exe().ok();
        SystemSnapshot {
            os: env::consts::OS,
            arch: env::consts::ARCH,
            family: env::consts::FAMILY,
            default_exporter_name: exporter::exporter_binary_name(),
            inside_zip: executable_path.as_deref().is_some_and(is_inside_zip),
            executable_path: executable_path.as_deref().map(path_text),
        }
    })
    .await
}

#[tauri::command]
pub async fn get_exporter_management_state(app: AppHandle) -> Result<ManagedExporterState, String> {
    in_background(move || exporter::management_state(&app)).await
}

#[tauri::command]
pub async fn check_latest_exporter_release() -> Result<ExporterReleaseInfo, String> {
    in_background(exporter::check_latest_exporter_release).await?
}

#[tauri::command]
pub async fn install_latest_exporter(app: AppHandle) -> Result<ManagedInstallResult, String> {
    in_background(move || exporter::install_latest_exporter(&app)).await?
}

#[tauri::command]
pub async fn activate_managed_exporter_version(
    app: AppHandle,
    request: VersionRequest,
) -> Result<ManagedActivationResult, String> {
    in_background(move || exporter::activate_managed_exporter_version(&app, &request.version))
        .await?
}

#[tauri::command]
pub async fn detect_exporter(app: AppHandle) -> Result<ExporterProbe, String> {
    in_background(move || exporter::detect_exporter_probe(&app)).await
}

#[tauri::command]
pub async fn set_custom_exporter_path(
    app: AppHandle,
    request: PathRequest,
) -> Result<ExporterProbe, String> {
    in_background(move || exporter::set_custom_exporter_path(&app, &request.path)).await?
}

#[tauri::command]
pub async fn clear_custom_exporter_path(app: AppHandle) -> Result<ExporterProbe, String> {
    in_background(move || exporter::clear_custom_exporter_path(&app)).await?
}

#[tauri::command]
pub async fn get_export_preferences(app: AppHandle) -> Result<Option<Value>, String> {
    in_background(move || preferences::load(&app)).await?
}

#[tauri::command]
pub async fn save_export_preferences(
    app: AppHandle,
    request: SavePreferencesRequest,
) -> Result<(), String> {
    in_background(move || preferences::save(&app, request.preferences)).await?
}

#[tauri::command]
pub async fn check_output_access(
    request: OutputAccessRequest,
) -> Result<OutputAccessResult, String> {
    in_background(move || {
        let output = OutputKind::from_request(
            request.requested_format.as_deref(),
            request.csv_layout.as_deref(),
        );
        export::check_output_access(&request.output_path, output)
    })
    .await
}

#[tauri::command]
pub async fn list_iphone_backups() -> Result<Vec<IphoneBackupCandidate>, String> {
    in_background(backups::discover_iphone_backups).await
}

/// Describes a folder the user picked, so a wrong folder is caught before the export starts.
#[tauri::command]
pub async fn describe_iphone_backup(
    request: PathRequest,
) -> Result<Option<IphoneBackupCandidate>, String> {
    in_background(move || {
        backups::describe_iphone_backup(&resolve_path(request.path.trim()), "Chosen folder")
    })
    .await
}

#[tauri::command]
pub async fn execute_exporter(
    app: AppHandle,
    request: ExecuteExporterRequest,
) -> Result<ExportRunResult, String> {
    in_background(move || export::execute_export(&app, request)).await?
}

#[tauri::command]
pub async fn run_exporter_diagnostics(
    app: AppHandle,
    request: DiagnosticRunRequest,
) -> Result<DiagnosticRunResult, String> {
    in_background(move || export::run_diagnostics(&app, request)).await?
}

/// Only sets a flag, so it is safe on the window thread. Returns false if the run already ended.
#[tauri::command]
pub fn cancel_run(runs: State<'_, ActiveRuns>, request: CancelRunRequest) -> bool {
    runs.cancel(&request.event_id)
}

#[tauri::command]
pub async fn list_exporter_logs(app: AppHandle) -> Result<Vec<StoredLogEntry>, String> {
    in_background(move || logs::list_stored_logs(&app)).await?
}

#[tauri::command]
pub async fn get_stored_log_detail(
    app: AppHandle,
    request: StoredLogRequest,
) -> Result<StoredLogDetail, String> {
    in_background(move || {
        logs::get_stored_log_detail(&app, request.kind.trim(), request.file_name.trim())
    })
    .await?
}

#[tauri::command]
pub async fn create_support_bundle(app: AppHandle) -> Result<SupportBundleResult, String> {
    in_background(move || logs::create_support_bundle(&app)).await?
}

/// Shows a folder in the file manager, or opens one of this app's logs. Nothing else, so a page
/// can never start a program through this.
#[tauri::command]
pub async fn open_local_path(app: AppHandle, request: PathRequest) -> Result<(), String> {
    in_background(move || {
        let path = resolve_path(&request.path);
        let target = if logs::is_stored_log(&app, &path) {
            Some(path.as_path())
        } else {
            nearest_folder(&path)
        };
        let target = target.ok_or("That folder doesn't exist any more.")?;
        app.opener()
            .open_path(path_text(target), None::<&str>)
            .map_err(to_string)
    })
    .await?
}

/// The folder itself, or the closest one above it. An export folder that hasn't been made yet
/// still has somewhere to show.
fn nearest_folder(path: &Path) -> Option<&Path> {
    path.ancestors()
        .find(|folder| folder.is_dir() && !is_inside_mac_app(folder))
}

/// On a Mac an app is a folder, and opening it would start it.
fn is_inside_mac_app(folder: &Path) -> bool {
    cfg!(target_os = "macos")
        && folder.ancestors().any(|part| {
            part.extension()
                .is_some_and(|name| name.eq_ignore_ascii_case("app"))
        })
}

/// Windows unpacks a program opened from inside a ZIP file into the temp folder.
fn is_inside_zip(executable_path: &Path) -> bool {
    executable_path.starts_with(env::temp_dir())
        || executable_path
            .to_string_lossy()
            .to_lowercase()
            .contains("\\temp\\")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::support::home_dir;

    #[test]
    fn a_folder_that_does_not_exist_yet_shows_the_one_above_it() {
        let root = env::temp_dir();

        assert_eq!(nearest_folder(&root), Some(root.as_path()));
        assert_eq!(
            nearest_folder(&root.join("not made yet").join("deeper")),
            Some(root.as_path())
        );
    }

    #[test]
    fn notices_when_the_app_was_opened_from_its_zip() {
        let temp_executable = env::temp_dir()
            .join("Temp1_ChatExportMate-alpha-windows-x64-portable.zip")
            .join("ChatExportMate.exe");
        let normal_executable = home_dir()
            .unwrap_or_else(env::temp_dir)
            .join("Downloads")
            .join("ChatExportMate")
            .join("ChatExportMate.exe");

        assert!(is_inside_zip(&temp_executable));
        assert!(!is_inside_zip(&normal_executable));
    }

    #[test]
    fn a_crashed_task_becomes_an_error() {
        let result =
            tauri::async_runtime::block_on(in_background(|| -> () { panic!("test crash") }));

        assert!(result.unwrap_err().contains("stopped unexpectedly"));
    }
}
