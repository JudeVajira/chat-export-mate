//! Finds, downloads, verifies and switches between `imessage-exporter` binaries.

use crate::{
    process::background_command,
    support::{app_data_path, expand_home_path, path_text, timestamp_millis, to_string},
};
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::{
    env, fs,
    io::Cursor,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard, PoisonError},
    time::Duration,
};
use tar::Archive;
use tauri::AppHandle;

const LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/ReagentX/imessage-exporter/releases/latest";
const EXPORTER_STORE_DIR: &str = "exporter";
const VERSIONS_DIR: &str = "versions";
const CACHE_DIR: &str = "cache";
const STAGING_DIR: &str = "staging";
const ACTIVE_VERSION_FILE: &str = "active-version.txt";
const CUSTOM_EXPORTER_FILE: &str = "custom-exporter-path.txt";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const RELEASE_CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(300);

/// Commands run in parallel, so changes to the stored binaries take turns.
static STORE_LOCK: Mutex<()> = Mutex::new(());

fn lock_store() -> MutexGuard<'static, ()> {
    STORE_LOCK.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Serialize)]
pub struct ExporterProbe {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub raw_version_output: Option<String>,
    pub error: Option<String>,
    pub managed: bool,
    pub source: String,
}

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
    html_url: String,
    published_at: Option<String>,
    assets: Vec<ReleaseAsset>,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct ReleaseAsset {
    name: String,
    browser_download_url: String,
    size: Option<u64>,
}

struct CachedAssetPayload {
    bytes: Vec<u8>,
    status: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExporterReleaseInfo {
    version: String,
    release_url: String,
    published_at: Option<String>,
    assets: Vec<ReleaseAsset>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedReleaseAsset {
    id: String,
    version: String,
    file_name: String,
    path: String,
    size: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedExporterState {
    pub install_root: String,
    pub active_path: Option<String>,
    pub active_version: Option<String>,
    pub installed_versions: Vec<String>,
    pub cached_assets: Vec<CachedReleaseAsset>,
    pub error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedInstallResult {
    release: ExporterReleaseInfo,
    asset_name: String,
    binary_path: String,
    cache_path: String,
    cache_status: String,
    probe: ExporterProbe,
    state: ManagedExporterState,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedActivationResult {
    probe: ExporterProbe,
    state: ManagedExporterState,
}

pub fn check_latest_exporter_release() -> Result<ExporterReleaseInfo, String> {
    fetch_latest_release().map(release_info)
}

pub fn install_latest_exporter(app: &AppHandle) -> Result<ManagedInstallResult, String> {
    let _store = lock_store();
    let release = fetch_latest_release()?;
    let asset = select_release_asset(&release)?;

    let root = managed_exporter_root(app)?;
    let version = normalize_version(&release.tag_name);
    let cache_path = cached_asset_path(&root, &version, &asset.name)?;
    let staging_dir = root
        .join(STAGING_DIR)
        .join(format!("{}-{}", version, timestamp_millis()));
    fs::create_dir_all(&staging_dir).map_err(to_string)?;

    let staging_binary_path = staging_dir.join(exporter_binary_name());
    let temp_path = staging_dir.join(format!("{}.download", exporter_binary_name()));
    let cached_asset = read_or_download_asset(&asset, &cache_path)?;

    stage_downloaded_asset(
        &asset.name,
        &cached_asset.bytes,
        &temp_path,
        &staging_binary_path,
    )?;

    let staging_probe = probe_exporter(staging_binary_path.clone(), true, "managed".to_string());
    if !staging_probe.found {
        let _ = fs::remove_dir_all(&staging_dir);
        return Err(format!(
            "Downloaded imessage-exporter {} could not be verified: {}",
            version,
            probe_error(&staging_probe)
        ));
    }

    let version_dir = root.join(VERSIONS_DIR).join(&version);
    fs::create_dir_all(&version_dir).map_err(to_string)?;

    let binary_path = managed_version_binary_path(&root, &version);
    if binary_path.exists() {
        fs::remove_file(&binary_path).map_err(to_string)?;
    }
    fs::rename(&staging_binary_path, &binary_path).map_err(to_string)?;
    let _ = fs::remove_dir_all(&staging_dir);

    let probe = probe_exporter(binary_path.clone(), true, "managed".to_string());
    if !probe.found {
        return Err(format!(
            "Installed imessage-exporter {} could not be verified: {}",
            version,
            probe_error(&probe)
        ));
    }

    use_managed_version(&root, &version)?;
    Ok(ManagedInstallResult {
        release: release_info(release),
        asset_name: asset.name,
        binary_path: path_text(&binary_path),
        cache_path: path_text(&cache_path),
        cache_status: cached_asset.status,
        probe,
        state: management_state(app),
    })
}

pub fn activate_managed_exporter_version(
    app: &AppHandle,
    version: &str,
) -> Result<ManagedActivationResult, String> {
    let _store = lock_store();
    let version = normalize_version(version);
    if !is_safe_managed_version(&version) {
        return Err("Choose a stored managed exporter version.".to_string());
    }

    let root = managed_exporter_root(app)?;
    let binary_path = managed_version_binary_path(&root, &version);
    if !binary_path.is_file() {
        return Err(format!(
            "Managed imessage-exporter {} is not installed.",
            version
        ));
    }

    let probe = probe_exporter(binary_path, true, "managed".to_string());
    if !probe.found {
        return Err(format!(
            "Managed imessage-exporter {} could not be verified: {}",
            version,
            probe_error(&probe)
        ));
    }

    use_managed_version(&root, &version)?;
    Ok(ManagedActivationResult {
        probe,
        state: management_state(app),
    })
}

fn use_managed_version(root: &Path, version: &str) -> Result<(), String> {
    fs::write(root.join(ACTIVE_VERSION_FILE), version).map_err(to_string)?;
    let _ = fs::remove_file(root.join(CUSTOM_EXPORTER_FILE));
    Ok(())
}

pub fn set_custom_exporter_path(app: &AppHandle, path: &str) -> Result<ExporterProbe, String> {
    let trimmed_path = path.trim();
    if trimmed_path.is_empty() {
        return Err("Choose an imessage-exporter binary before saving it.".to_string());
    }

    let path = expand_home_path(trimmed_path);
    if !path.is_file() {
        return Err("The selected imessage-exporter path is not a file.".to_string());
    }

    let probe = probe_exporter(path.clone(), false, "custom".to_string());
    if !probe.found {
        return Err(format!(
            "Selected imessage-exporter could not be verified: {}",
            probe_error(&probe)
        ));
    }

    let _store = lock_store();
    let root = managed_exporter_root(app)?;
    fs::create_dir_all(&root).map_err(to_string)?;
    fs::write(root.join(CUSTOM_EXPORTER_FILE), path_text(&path)).map_err(to_string)?;
    Ok(probe)
}

pub fn clear_custom_exporter_path(app: &AppHandle) -> Result<ExporterProbe, String> {
    let _store = lock_store();
    let root = managed_exporter_root(app)?;
    match fs::remove_file(root.join(CUSTOM_EXPORTER_FILE)) {
        Ok(()) => Ok(detect_exporter_probe(app)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            Ok(detect_exporter_probe(app))
        }
        Err(error) => Err(error.to_string()),
    }
}

/// Finds the exporter to use. A file someone picked themselves comes first. Installing a version or
/// switching to one forgets that file, so the latest choice always wins.
pub fn detect_exporter_probe(app: &AppHandle) -> ExporterProbe {
    if let Some(path) = custom_exporter_path(app) {
        let probe = probe_exporter(path, false, "custom".to_string());
        if probe.found {
            return probe;
        }
    }

    if let Some(path) = active_managed_exporter_path(app) {
        let probe = probe_exporter(path, true, "managed".to_string());
        if probe.found {
            return probe;
        }
    }

    match find_on_path(&exporter_binary_name()) {
        Some(path) => probe_exporter(path, false, "path".to_string()),
        None => ExporterProbe {
            found: false,
            path: None,
            version: None,
            raw_version_output: None,
            error: Some("imessage-exporter was not found on PATH".to_string()),
            managed: false,
            source: "missing".to_string(),
        },
    }
}

pub fn exporter_binary_name() -> String {
    if cfg!(windows) {
        "imessage-exporter.exe".to_string()
    } else {
        "imessage-exporter".to_string()
    }
}

fn find_on_path(binary_name: &str) -> Option<PathBuf> {
    let path_var = env::var_os("PATH")?;
    env::split_paths(&path_var)
        .map(|directory| directory.join(binary_name))
        .find(|candidate| candidate.is_file())
}

fn managed_exporter_root(app: &AppHandle) -> Result<PathBuf, String> {
    app_data_path(app, EXPORTER_STORE_DIR)
}

pub fn management_state(app: &AppHandle) -> ManagedExporterState {
    match managed_exporter_root(app) {
        Ok(root) => {
            let active_version = active_managed_version(&root);
            let active_path = active_version
                .as_ref()
                .map(|version| managed_version_binary_path(&root, version))
                .filter(|path| path.is_file())
                .map(|path| path_text(&path));

            ManagedExporterState {
                install_root: path_text(&root),
                active_path,
                active_version,
                installed_versions: installed_versions(&root),
                cached_assets: cached_release_assets(&root),
                error: None,
            }
        }
        Err(error) => ManagedExporterState {
            install_root: String::new(),
            active_path: None,
            active_version: None,
            installed_versions: Vec::new(),
            cached_assets: Vec::new(),
            error: Some(error),
        },
    }
}

fn active_managed_exporter_path(app: &AppHandle) -> Option<PathBuf> {
    let root = managed_exporter_root(app).ok()?;
    let version = active_managed_version(&root)?;
    let path = managed_version_binary_path(&root, &version);
    path.is_file().then_some(path)
}

fn custom_exporter_path(app: &AppHandle) -> Option<PathBuf> {
    let root = managed_exporter_root(app).ok()?;
    let file = root.join(CUSTOM_EXPORTER_FILE);
    if is_newer(&root.join(ACTIVE_VERSION_FILE), &file) {
        return None;
    }
    fs::read_to_string(file)
        .ok()
        .map(|path| path.trim().to_string())
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
}

/// Earlier versions of this app kept a chosen file's path after a download replaced it.
fn is_newer(file: &Path, other: &Path) -> bool {
    let modified = |path: &Path| fs::metadata(path).and_then(|metadata| metadata.modified());
    matches!((modified(file), modified(other)), (Ok(file), Ok(other)) if file > other)
}

fn managed_version_binary_path(root: &Path, version: &str) -> PathBuf {
    root.join(VERSIONS_DIR)
        .join(version)
        .join(exporter_binary_name())
}

fn active_managed_version(root: &Path) -> Option<String> {
    fs::read_to_string(root.join(ACTIVE_VERSION_FILE))
        .ok()
        .map(|version| version.trim().to_string())
        .filter(|version| !version.is_empty())
}

fn installed_versions(root: &Path) -> Vec<String> {
    let mut versions = fs::read_dir(root.join(VERSIONS_DIR))
        .ok()
        .into_iter()
        .flat_map(|entries| entries.filter_map(Result::ok))
        .filter(|entry| entry.path().is_dir())
        .filter_map(|entry| entry.file_name().into_string().ok())
        .collect::<Vec<_>>();
    versions.sort();
    versions.reverse();
    versions
}

fn cached_release_assets(root: &Path) -> Vec<CachedReleaseAsset> {
    let cache_root = root.join(CACHE_DIR);
    let mut assets = Vec::new();

    let Some(version_entries) = fs::read_dir(&cache_root).ok() else {
        return assets;
    };

    for version_entry in version_entries.filter_map(Result::ok) {
        let version_path = version_entry.path();
        if !version_path.is_dir() {
            continue;
        }

        let Some(version) = version_entry.file_name().into_string().ok() else {
            continue;
        };

        let Some(asset_entries) = fs::read_dir(&version_path).ok() else {
            continue;
        };

        for asset_entry in asset_entries.filter_map(Result::ok) {
            let asset_path = asset_entry.path();
            if !asset_path.is_file() {
                continue;
            }

            let Some(file_name) = asset_entry.file_name().into_string().ok() else {
                continue;
            };
            if file_name.ends_with(".download") {
                continue;
            }

            let size = asset_entry
                .metadata()
                .map(|metadata| metadata.len())
                .unwrap_or_default();
            assets.push(CachedReleaseAsset {
                id: format!("{version}/{file_name}"),
                version: version.clone(),
                file_name,
                path: path_text(&asset_path),
                size,
            });
        }
    }

    assets.sort_by(|left, right| {
        right
            .version
            .cmp(&left.version)
            .then_with(|| left.file_name.cmp(&right.file_name))
    });
    assets
}

fn fetch_latest_release() -> Result<GitHubRelease, String> {
    http_client(RELEASE_CHECK_TIMEOUT)?
        .get(LATEST_RELEASE_URL)
        .send()
        .and_then(|response| response.error_for_status())
        .and_then(|response| response.json())
        .map_err(to_string)
}

fn http_client(timeout: Duration) -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(timeout)
        .user_agent("ChatExportMate/0.1")
        .build()
        .map_err(to_string)
}

fn release_info(release: GitHubRelease) -> ExporterReleaseInfo {
    ExporterReleaseInfo {
        version: normalize_version(&release.tag_name),
        release_url: release.html_url,
        published_at: release.published_at,
        assets: release.assets,
    }
}

fn select_release_asset(release: &GitHubRelease) -> Result<ReleaseAsset, String> {
    let target = target_triple().ok_or_else(|| {
        format!(
            "No prebuilt imessage-exporter asset is known for {} {}",
            env::consts::OS,
            env::consts::ARCH
        )
    })?;

    asset_for_target(release, &target).cloned().ok_or_else(|| {
        format!(
            "Release {} does not include an asset for {target}",
            release.tag_name
        )
    })
}

/// Prefers a plain executable over an archive that has to be unpacked.
fn asset_for_target<'a>(release: &'a GitHubRelease, target: &str) -> Option<&'a ReleaseAsset> {
    release
        .assets
        .iter()
        .filter(|asset| asset.name.contains(target))
        .min_by_key(|asset| is_tar_gz_asset(&asset.name))
}

fn cached_asset_path(root: &Path, version: &str, asset_name: &str) -> Result<PathBuf, String> {
    Ok(root
        .join(CACHE_DIR)
        .join(version)
        .join(cache_safe_asset_file_name(asset_name)?))
}

fn cache_safe_asset_file_name(asset_name: &str) -> Result<String, String> {
    let file_name = asset_name
        .trim()
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric()
                || character == '.'
                || character == '-'
                || character == '_'
            {
                character
            } else {
                '_'
            }
        })
        .collect::<String>();

    if file_name.is_empty() || file_name.chars().all(|character| character == '.') {
        return Err("Release asset name is not usable for the local cache.".to_string());
    }

    Ok(file_name)
}

fn read_or_download_asset(
    asset: &ReleaseAsset,
    cache_path: &Path,
) -> Result<CachedAssetPayload, String> {
    if cached_asset_is_usable(asset, cache_path) {
        return fs::read(cache_path)
            .map(|bytes| CachedAssetPayload {
                bytes,
                status: "reused".to_string(),
            })
            .map_err(to_string);
    }

    download_asset_to_cache(asset, cache_path)?;
    fs::read(cache_path)
        .map(|bytes| CachedAssetPayload {
            bytes,
            status: "downloaded".to_string(),
        })
        .map_err(to_string)
}

fn cached_asset_is_usable(asset: &ReleaseAsset, cache_path: &Path) -> bool {
    let Ok(metadata) = fs::metadata(cache_path) else {
        return false;
    };

    if !metadata.is_file() || metadata.len() == 0 {
        return false;
    }

    asset
        .size
        .map(|expected_size| expected_size == metadata.len())
        .unwrap_or(true)
}

fn download_asset_to_cache(asset: &ReleaseAsset, cache_path: &Path) -> Result<(), String> {
    let parent = cache_path
        .parent()
        .ok_or_else(|| "Could not resolve the managed download cache directory.".to_string())?;
    fs::create_dir_all(parent).map_err(to_string)?;

    let bytes = http_client(DOWNLOAD_TIMEOUT)?
        .get(&asset.browser_download_url)
        .send()
        .and_then(|response| response.error_for_status())
        .and_then(|response| response.bytes())
        .map_err(to_string)?;

    if let Some(expected_size) = asset.size {
        if bytes.len() as u64 != expected_size {
            return Err(format!(
                "Downloaded {} bytes for {}, but GitHub reported {} bytes.",
                bytes.len(),
                asset.name,
                expected_size
            ));
        }
    }

    let temp_path = parent.join(format!(
        "{}.{}.download",
        cache_path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("asset"),
        timestamp_millis()
    ));

    fs::write(&temp_path, bytes).map_err(to_string)?;
    if cache_path.exists() {
        fs::remove_file(cache_path).map_err(to_string)?;
    }
    fs::rename(temp_path, cache_path).map_err(to_string)
}

fn stage_downloaded_asset(
    asset_name: &str,
    bytes: &[u8],
    temp_path: &Path,
    staging_binary_path: &Path,
) -> Result<(), String> {
    if is_tar_gz_asset(asset_name) {
        extract_exporter_from_tar_gz(bytes, temp_path)?;
    } else {
        fs::write(temp_path, bytes).map_err(to_string)?;
    }

    fs::rename(temp_path, staging_binary_path).map_err(to_string)?;
    make_executable(staging_binary_path)
}

fn extract_exporter_from_tar_gz(bytes: &[u8], temp_path: &Path) -> Result<(), String> {
    let decoder = GzDecoder::new(Cursor::new(bytes));
    let mut archive = Archive::new(decoder);
    let binary_name = exporter_binary_name();
    let mut extracted = false;

    for entry in archive.entries().map_err(to_string)? {
        let mut entry = entry.map_err(to_string)?;
        if !entry.header().entry_type().is_file() {
            continue;
        }

        let is_expected_binary = {
            let entry_path = entry.path().map_err(to_string)?;
            entry_path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|file_name| file_name == binary_name.as_str())
        };

        if !is_expected_binary {
            continue;
        }

        if extracted {
            return Err(format!(
                "Downloaded archive contains more than one {} binary.",
                binary_name
            ));
        }

        entry.unpack(temp_path).map_err(to_string)?;
        extracted = true;
    }

    if !extracted {
        return Err(format!(
            "Downloaded archive did not contain the expected {} binary.",
            binary_name
        ));
    }

    Ok(())
}

fn is_tar_gz_asset(asset_name: &str) -> bool {
    asset_name.ends_with(".tar.gz")
}

fn target_triple() -> Option<String> {
    match (env::consts::OS, env::consts::ARCH) {
        ("windows", "x86_64") => Some("x86_64-pc-windows-gnu".to_string()),
        ("macos", "x86_64") => Some("x86_64-apple-darwin".to_string()),
        ("macos", "aarch64") => Some("aarch64-apple-darwin".to_string()),
        _ => None,
    }
}

fn normalize_version(version: &str) -> String {
    version.trim().trim_start_matches('v').to_string()
}

fn is_safe_managed_version(version: &str) -> bool {
    !version.is_empty()
        && version.chars().all(|character| {
            character.is_ascii_alphanumeric()
                || character == '.'
                || character == '-'
                || character == '_'
        })
}

fn probe_error(probe: &ExporterProbe) -> String {
    probe
        .error
        .clone()
        .or_else(|| probe.raw_version_output.clone())
        .unwrap_or_else(|| "version check failed without details".to_string())
}

fn probe_exporter(path: PathBuf, managed: bool, source: String) -> ExporterProbe {
    match background_command(&path).arg("--version").output() {
        Ok(output) => {
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let raw = if stdout.is_empty() { stderr } else { stdout };
            ExporterProbe {
                found: output.status.success(),
                path: Some(path_text(&path)),
                version: parse_version(&raw),
                raw_version_output: if raw.is_empty() { None } else { Some(raw) },
                error: if output.status.success() {
                    None
                } else {
                    Some(format!("version check exited with {}", output.status))
                },
                managed,
                source,
            }
        }
        Err(error) => ExporterProbe {
            found: false,
            path: Some(path_text(&path)),
            version: None,
            raw_version_output: None,
            error: Some(error.to_string()),
            managed,
            source,
        },
    }
}

fn parse_version(raw: &str) -> Option<String> {
    raw.split_whitespace()
        .find(|part| {
            part.chars()
                .next()
                .is_some_and(|first| first.is_ascii_digit())
        })
        .map(|part| part.trim_start_matches('v').to_string())
}

#[cfg(unix)]
fn make_executable(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    let mut permissions = fs::metadata(path).map_err(to_string)?.permissions();
    permissions.set_mode(0o755);
    fs::set_permissions(path, permissions).map_err(to_string)
}

#[cfg(not(unix))]
fn make_executable(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::support::test_support::TempFolder;

    fn asset(size: Option<u64>) -> ReleaseAsset {
        ReleaseAsset {
            name: "asset.bin".to_string(),
            browser_download_url: "https://example.test/asset.bin".to_string(),
            size,
        }
    }

    #[test]
    fn release_assets_match_the_computer_and_prefer_a_plain_executable() {
        let assets = [
            "imessage-exporter-aarch64-apple-darwin.tar.gz",
            "imessage-exporter-x86_64-pc-windows-gnu.tar.gz",
            "imessage-exporter-x86_64-pc-windows-gnu.exe",
        ]
        .map(|name| serde_json::json!({ "name": name, "browser_download_url": name }));
        let release: GitHubRelease = serde_json::from_value(serde_json::json!({
            "tag_name": "4.2.0",
            "html_url": "https://example.test/4.2.0",
            "assets": assets,
        }))
        .unwrap();
        let name = |target| asset_for_target(&release, target).map(|asset| asset.name.as_str());

        assert_eq!(
            name("x86_64-pc-windows-gnu"),
            Some("imessage-exporter-x86_64-pc-windows-gnu.exe")
        );
        assert_eq!(
            name("aarch64-apple-darwin"),
            Some("imessage-exporter-aarch64-apple-darwin.tar.gz")
        );
        assert_eq!(name("x86_64-unknown-linux-gnu"), None);
    }

    #[test]
    fn cache_safe_asset_file_name_replaces_unsafe_characters() {
        assert_eq!(
            cache_safe_asset_file_name("imessage/exporter x64.exe").unwrap(),
            "imessage_exporter_x64.exe",
        );
        assert_eq!(
            cache_safe_asset_file_name("imessage-exporter.tar.gz").unwrap(),
            "imessage-exporter.tar.gz",
        );
        assert!(cache_safe_asset_file_name("...").is_err());
    }

    #[test]
    fn cached_asset_is_usable_requires_content_and_expected_size() {
        let root = TempFolder::new("asset-cache");
        let asset_path = root.join("asset.bin");
        fs::write(&asset_path, b"cached").unwrap();

        assert!(cached_asset_is_usable(&asset(Some(6)), &asset_path));
        assert!(!cached_asset_is_usable(&asset(Some(7)), &asset_path));

        fs::write(&asset_path, b"").unwrap();
        assert!(!cached_asset_is_usable(&asset(None), &asset_path));
    }

    #[test]
    fn read_or_download_asset_reports_reused_cache_status() {
        let root = TempFolder::new("asset-reuse");
        let asset_path = root.join("asset.bin");
        fs::write(&asset_path, b"cached").unwrap();

        let payload = read_or_download_asset(&asset(Some(6)), &asset_path).unwrap();

        assert_eq!(payload.bytes, b"cached");
        assert_eq!(payload.status, "reused");
    }

    #[test]
    fn the_tool_chosen_last_is_the_newer_file() {
        let root = crate::support::test_support::TempFolder::new("chosen-last");
        let (earlier, later) = (root.join("earlier"), root.join("later"));
        fs::write(&earlier, "").unwrap();
        fs::write(&later, "").unwrap();
        let an_hour_ago = std::time::SystemTime::now() - Duration::from_secs(3600);
        fs::File::options()
            .write(true)
            .open(&earlier)
            .unwrap()
            .set_modified(an_hour_ago)
            .unwrap();

        assert!(is_newer(&later, &earlier));
        assert!(!is_newer(&earlier, &later));
        assert!(!is_newer(&root.join("missing"), &later));
    }

    #[test]
    fn only_plain_version_folder_names_are_accepted() {
        assert!(is_safe_managed_version("4.2.0"));
        assert!(!is_safe_managed_version(""));
        assert!(!is_safe_managed_version("../4.2.0"));
        assert_eq!(normalize_version(" v4.2.0 "), "4.2.0");
        assert_eq!(
            parse_version("imessage-exporter 4.2.0").as_deref(),
            Some("4.2.0")
        );
    }
}
