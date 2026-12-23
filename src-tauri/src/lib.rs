mod backups;
mod commands;
mod csv;
mod export;
mod exporter;
mod finance_csv;
mod logs;
mod preferences;
mod process;
mod runs;
#[cfg(test)]
mod sample_backup;
mod support;
mod terminal;

use runs::ActiveRuns;
use std::time::Duration;
use tauri::{Manager, RunEvent, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(ActiveRuns::default())
        .setup(|_| {
            std::thread::spawn(terminal::remove_forgotten_folders);
            Ok(())
        })
        .on_window_event(confirm_close_while_exporting)
        .invoke_handler(tauri::generate_handler![
            commands::get_system_snapshot,
            commands::get_exporter_management_state,
            commands::check_latest_exporter_release,
            commands::install_latest_exporter,
            commands::activate_managed_exporter_version,
            commands::detect_exporter,
            commands::set_custom_exporter_path,
            commands::clear_custom_exporter_path,
            commands::get_export_preferences,
            commands::save_export_preferences,
            commands::check_output_access,
            commands::list_iphone_backups,
            commands::describe_iphone_backup,
            commands::execute_exporter,
            commands::cancel_run,
            commands::open_local_path,
            commands::run_exporter_diagnostics,
            commands::list_exporter_logs,
            commands::get_stored_log_detail,
            commands::create_support_bundle
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<ActiveRuns>()
                    .cancel_all_and_wait(Duration::from_secs(5));
            }
        });
}

/// Closing the window stops a running export, so ask first instead of losing the work silently.
fn confirm_close_while_exporting(window: &tauri::Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    if window.state::<ActiveRuns>().is_empty() {
        return;
    }

    api.prevent_close();
    let closing_window = window.clone();
    window
        .dialog()
        .message("An export is still running. Closing the app stops it, and the files may be incomplete.")
        .title("Stop the export?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Stop and close".to_string(),
            "Keep exporting".to_string(),
        ))
        .parent(window)
        .show(move |stop| {
            if stop {
                let _ = closing_window.destroy();
            }
        });
}
