//! Small helpers shared by the backend modules.

use std::{
    env,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

pub fn to_string(error: impl ToString) -> String {
    error.to_string()
}

pub fn path_text(path: &Path) -> String {
    path.to_string_lossy().to_string()
}

pub fn timestamp_millis() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .to_string()
}

pub fn plural_suffix(count: usize) -> &'static str {
    if count == 1 {
        ""
    } else {
        "s"
    }
}

/// Path inside the local app data folder. The folder itself may not exist yet.
pub fn app_data_path(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|path| path.join(name))
        .map_err(to_string)
}

pub fn home_dir() -> Option<PathBuf> {
    env::var_os("USERPROFILE")
        .or_else(|| env::var_os("HOME"))
        .map(PathBuf::from)
}

pub fn expand_home_path(path: &str) -> PathBuf {
    if path == "~" {
        return home_dir().unwrap_or_else(|| PathBuf::from(path));
    }

    if let Some(rest) = path.strip_prefix("~/").or_else(|| path.strip_prefix("~\\")) {
        if let Some(home) = home_dir() {
            return home.join(rest);
        }
    }

    PathBuf::from(path)
}

/// Expands `~` and makes a user-entered path absolute without requiring it to exist.
pub fn has_extension(path: &Path, extension: &str) -> bool {
    path.extension()
        .is_some_and(|found| found.eq_ignore_ascii_case(extension))
}

pub fn resolve_path(path: &str) -> PathBuf {
    let expanded_path = expand_home_path(path);
    if expanded_path.is_absolute() {
        return expanded_path;
    }

    env::current_dir()
        .map(|current_dir| current_dir.join(&expanded_path))
        .unwrap_or(expanded_path)
}

#[cfg(test)]
pub mod test_support {
    use super::timestamp_millis;
    use std::{
        env, fs,
        path::{Path, PathBuf},
        sync::atomic::{AtomicUsize, Ordering},
    };

    static NEXT_ID: AtomicUsize = AtomicUsize::new(0);

    /// Unique temp folder that is removed when the test ends, even if it panics.
    pub struct TempFolder(PathBuf);

    impl TempFolder {
        pub fn new(label: &str) -> Self {
            let path = env::temp_dir().join(format!(
                "chatexportmate-{label}-{}-{}-{}",
                std::process::id(),
                timestamp_millis(),
                NEXT_ID.fetch_add(1, Ordering::Relaxed),
            ));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl std::ops::Deref for TempFolder {
        type Target = Path;

        fn deref(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempFolder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}
