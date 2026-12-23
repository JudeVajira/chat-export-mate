//! Saves the last export options as a local JSON file, without anything password-like.

use crate::support::{app_data_path, to_string};
use serde_json::Value;
use std::{
    fs,
    io::ErrorKind,
    path::Path,
    sync::{Mutex, PoisonError},
};
use tauri::AppHandle;

const EXPORT_PREFERENCES_FILE: &str = "export-preferences.json";

/// Commands run in parallel, so saves take turns.
static SAVE_LOCK: Mutex<()> = Mutex::new(());

pub fn load(app: &AppHandle) -> Result<Option<Value>, String> {
    match fs::read_to_string(app_data_path(app, EXPORT_PREFERENCES_FILE)?) {
        Ok(content) => serde_json::from_str(&content).map(Some).map_err(to_string),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

pub fn save(app: &AppHandle, mut preferences: Value) -> Result<(), String> {
    remove_sensitive_fields(&mut preferences);
    let content = serde_json::to_string_pretty(&preferences).map_err(to_string)?;
    let _guard = SAVE_LOCK.lock().unwrap_or_else(PoisonError::into_inner);
    replace_file(&app_data_path(app, EXPORT_PREFERENCES_FILE)?, &content)
}

/// Writes next to the target first, so a crash never leaves half a preferences file behind.
fn replace_file(path: &Path, content: &str) -> Result<(), String> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(to_string)?;
    }
    let temporary_path = path.with_extension("json.tmp");
    fs::write(&temporary_path, content).map_err(to_string)?;
    fs::rename(&temporary_path, path).map_err(to_string)
}

fn remove_sensitive_fields(value: &mut Value) {
    match value {
        Value::Object(map) => {
            map.retain(|key, nested_value| {
                let keep = !is_sensitive_key(key);
                if keep {
                    remove_sensitive_fields(nested_value);
                }
                keep
            });
        }
        Value::Array(items) => {
            for item in items {
                remove_sensitive_fields(item);
            }
        }
        _ => {}
    }
}

fn is_sensitive_key(key: &str) -> bool {
    key.chars()
        .filter(|character| character.is_ascii_alphanumeric())
        .collect::<String>()
        .to_ascii_lowercase()
        .contains("password")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::support::test_support::TempFolder;

    #[test]
    fn password_like_fields_are_removed_at_every_level() {
        let mut preferences = serde_json::json!({
            "schemaVersion": 1,
            "backupPassword": "secret",
            "options": {
                "encryptedBackup": true,
                "backup_password": "secret",
                "nested": [{ "cleartext-password": "secret" }]
            }
        });

        remove_sensitive_fields(&mut preferences);

        assert_eq!(
            preferences,
            serde_json::json!({
                "schemaVersion": 1,
                "options": { "encryptedBackup": true, "nested": [{}] }
            })
        );
    }

    #[test]
    fn saving_replaces_the_previous_file_and_leaves_nothing_behind() {
        let root = TempFolder::new("preferences");
        let path = root.join("app-data").join(EXPORT_PREFERENCES_FILE);

        replace_file(&path, "{\"first\":true}").unwrap();
        replace_file(&path, "{\"second\":true}").unwrap();

        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"second\":true}");
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
    }
}
