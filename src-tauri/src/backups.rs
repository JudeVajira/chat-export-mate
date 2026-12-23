//! Finds local iPhone backups in Apple's standard folders. Only marker files and timestamps are
//! read; backup contents are never opened here.

use crate::support::path_text;
use crabapple::backup::models::manifest::manifest_plist::ManifestData;
use serde::Serialize;
use std::{
    cmp::Reverse,
    collections::HashSet,
    env, fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

struct IphoneBackupRoot {
    path: PathBuf,
    source: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IphoneBackupCandidate {
    id: String,
    path: String,
    resolved_path: Option<String>,
    root_path: String,
    source: String,
    display_name: String,
    /// Read from `Manifest.plist`, which Apple leaves readable even for encrypted backups.
    device_name: Option<String>,
    encrypted: Option<bool>,
    last_modified: Option<u64>,
    relocated: bool,
}

pub fn discover_iphone_backups() -> Vec<IphoneBackupCandidate> {
    let mut candidates = Vec::new();
    let mut seen_paths = HashSet::new();

    for root in iphone_backup_roots() {
        collect_iphone_backup_candidates(&root, &mut candidates, &mut seen_paths);
    }

    candidates.sort_by(|left, right| {
        Reverse(left.last_modified)
            .cmp(&Reverse(right.last_modified))
            .then_with(|| left.display_name.cmp(&right.display_name))
    });
    candidates
}

fn iphone_backup_roots() -> Vec<IphoneBackupRoot> {
    iphone_backup_roots_for(
        env::var_os("USERPROFILE").map(PathBuf::from),
        env::var_os("APPDATA").map(PathBuf::from),
        env::var_os("HOME").map(PathBuf::from),
        env::consts::OS,
    )
}

fn iphone_backup_roots_for(
    user_profile: Option<PathBuf>,
    app_data: Option<PathBuf>,
    home: Option<PathBuf>,
    os: &str,
) -> Vec<IphoneBackupRoot> {
    let mut roots = Vec::new();

    if os == "windows" {
        if let Some(path) = user_profile {
            roots.push(IphoneBackupRoot {
                path: path.join("Apple").join("MobileSync").join("Backup"),
                source: "Apple Devices or Microsoft Store iTunes".to_string(),
            });
        }

        if let Some(path) = app_data {
            roots.push(IphoneBackupRoot {
                path: path
                    .join("Apple Computer")
                    .join("MobileSync")
                    .join("Backup"),
                source: "Older iTunes for Windows".to_string(),
            });
        }

        return roots;
    }

    if os == "macos" {
        if let Some(path) = home {
            roots.push(IphoneBackupRoot {
                path: path
                    .join("Library")
                    .join("Application Support")
                    .join("MobileSync")
                    .join("Backup"),
                source: "Finder or Apple Devices on macOS".to_string(),
            });
        }
    }

    roots
}

fn collect_iphone_backup_candidates(
    root: &IphoneBackupRoot,
    candidates: &mut Vec<IphoneBackupCandidate>,
    seen_paths: &mut HashSet<String>,
) {
    let Ok(entries) = fs::read_dir(&root.path) else {
        return;
    };

    for entry in entries.filter_map(Result::ok) {
        let Some(candidate) = describe_iphone_backup(&entry.path(), &root.source) else {
            continue;
        };
        if seen_paths.insert(candidate.id.to_lowercase()) {
            candidates.push(candidate);
        }
    }
}

/// Describes one backup folder, or returns `None` when it does not look like an iPhone backup.
pub fn describe_iphone_backup(path: &Path, source: &str) -> Option<IphoneBackupCandidate> {
    if !looks_like_ios_backup_directory(path) {
        return None;
    }

    let resolved_path = fs::canonicalize(path).ok();
    let manifest = ManifestData::from_plist(path.join("Manifest.plist")).ok();

    Some(IphoneBackupCandidate {
        id: path_text(resolved_path.as_deref().unwrap_or(path)),
        path: path_text(path),
        relocated: resolved_path
            .as_ref()
            .is_some_and(|resolved| !same_filesystem_path_text(path, resolved)),
        resolved_path: resolved_path.as_deref().map(path_text),
        root_path: path.parent().map(path_text).unwrap_or_default(),
        source: source.to_string(),
        display_name: backup_display_name(path),
        encrypted: manifest.as_ref().map(|manifest| manifest.is_encrypted),
        device_name: manifest
            .map(|manifest| manifest.lockdown.device_name.trim().to_string())
            .filter(|name| !name.is_empty()),
        last_modified: backup_modified_millis(path),
    })
}

fn looks_like_ios_backup_directory(path: &Path) -> bool {
    if !path.is_dir() {
        return false;
    }

    path.join("Manifest.db").is_file()
        || (path.join("Info.plist").is_file() && path.join("Manifest.plist").is_file())
}

fn backup_modified_millis(path: &Path) -> Option<u64> {
    let mut latest = modified_millis(&fs::metadata(path).ok()?);
    for marker in [
        "Manifest.db",
        "Info.plist",
        "Manifest.plist",
        "Status.plist",
    ] {
        let marker_modified = fs::metadata(path.join(marker))
            .ok()
            .and_then(|metadata| modified_millis(&metadata));
        latest = latest.max(marker_modified);
    }
    latest
}

fn modified_millis(metadata: &fs::Metadata) -> Option<u64> {
    metadata
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|duration| duration.as_millis().try_into().ok())
}

fn backup_display_name(path: &Path) -> String {
    let folder_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("backup");
    if folder_name.len() > 14 {
        let suffix = folder_name
            .chars()
            .rev()
            .take(8)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<String>();
        return format!("Backup ending {suffix}");
    }

    format!("Backup {folder_name}")
}

fn same_filesystem_path_text(left: &Path, right: &Path) -> bool {
    if cfg!(windows) {
        // Canonical Windows paths carry an extended-length prefix that is not a real difference.
        let comparable = |path: &Path| {
            let text = path.to_string_lossy().replace('/', "\\");
            text.strip_prefix(r"\\?\")
                .map(str::to_string)
                .unwrap_or(text)
        };
        return comparable(left).eq_ignore_ascii_case(&comparable(right));
    }

    left == right
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::support::test_support::TempFolder;

    #[test]
    fn iphone_backup_roots_use_standard_apple_locations() {
        let profile = Path::new(r"C:\Users\Alice");
        let app_data = Path::new(r"C:\Users\Alice\AppData\Roaming");
        let windows_roots = iphone_backup_roots_for(
            Some(profile.to_path_buf()),
            Some(app_data.to_path_buf()),
            None,
            "windows",
        );
        let windows_paths = windows_roots
            .iter()
            .map(|root| &root.path)
            .collect::<Vec<_>>();

        assert_eq!(
            windows_paths,
            [
                &profile.join("Apple").join("MobileSync").join("Backup"),
                &app_data
                    .join("Apple Computer")
                    .join("MobileSync")
                    .join("Backup"),
            ]
        );

        let home = Path::new("/Users/alice");
        let mac_roots = iphone_backup_roots_for(None, None, Some(home.to_path_buf()), "macos");
        assert_eq!(mac_roots.len(), 1);
        assert_eq!(
            mac_roots[0].path,
            home.join("Library")
                .join("Application Support")
                .join("MobileSync")
                .join("Backup"),
        );
    }

    #[test]
    fn backup_folders_need_apple_marker_files() {
        let root = TempFolder::new("backup-markers");
        let backup = root.join("00008110-0012345678901234");
        let partial = root.join("partial");
        fs::create_dir_all(&backup).unwrap();
        fs::create_dir_all(&partial).unwrap();

        assert!(describe_iphone_backup(&backup, "test").is_none());

        fs::write(backup.join("Manifest.db"), b"sqlite").unwrap();
        assert!(describe_iphone_backup(&backup, "test").is_some());

        fs::write(partial.join("Info.plist"), b"info").unwrap();
        assert!(describe_iphone_backup(&partial, "test").is_none());

        fs::write(partial.join("Manifest.plist"), b"not a real plist").unwrap();
        let described = describe_iphone_backup(&partial, "test").unwrap();
        assert_eq!(described.device_name, None);
        assert_eq!(described.encrypted, None);
    }

    #[test]
    fn device_name_comes_from_the_manifest_without_a_password() {
        let root = TempFolder::new("backup-manifest");
        let backup = root.join("00008110-0011223344556677");
        fs::create_dir_all(&backup).unwrap();
        fs::write(backup.join("Manifest.db"), b"sqlite").unwrap();
        fs::write(
            backup.join("Manifest.plist"),
            r#"<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>IsEncrypted</key><false/>
<key>Lockdown</key><dict>
<key>BuildVersion</key><string>22A1</string>
<key>DeviceName</key><string>Sam’s iPhone</string>
<key>ProductType</key><string>iPhone15,2</string>
<key>ProductVersion</key><string>18.0</string>
<key>SerialNumber</key><string>TESTSERIAL</string>
<key>UniqueDeviceID</key><string>TESTUDID</string>
</dict>
<key>Applications</key><dict/>
</dict></plist>"#,
        )
        .unwrap();

        let described = describe_iphone_backup(&backup, "test").unwrap();

        assert_eq!(described.device_name.as_deref(), Some("Sam’s iPhone"));
        assert_eq!(described.encrypted, Some(false));
        assert_eq!(described.display_name, "Backup ending 44556677");
    }

    #[test]
    fn extended_length_prefixes_do_not_count_as_moved_folders() {
        if cfg!(windows) {
            assert!(same_filesystem_path_text(
                Path::new(r"C:\Backup\one"),
                Path::new(r"\\?\c:\backup\one")
            ));
            assert!(!same_filesystem_path_text(
                Path::new(r"C:\Backup\one"),
                Path::new(r"\\?\D:\backup\one")
            ));
        }
    }
}
