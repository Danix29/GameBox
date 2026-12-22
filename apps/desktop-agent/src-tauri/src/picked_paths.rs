//! Places the person has chosen in a system dialog. The page can only name one of these, so
//! not even a compromised page could use a scan to look at the rest of the disk.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

pub struct PickedPaths {
    file: PathBuf,
    paths: Mutex<BTreeSet<PathBuf>>,
}

impl PickedPaths {
    /// A missing or damaged file only means choosing the folders again.
    pub fn load(file: PathBuf) -> Self {
        let paths = fs::read(&file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self {
            file,
            paths: Mutex::new(paths),
        }
    }

    pub fn add(&self, path: PathBuf) {
        let mut paths = self.paths.lock().unwrap_or_else(PoisonError::into_inner);
        if !paths.insert(path) {
            return;
        }
        if let Err(error) = self.save(&paths) {
            // It still works until the app closes.
            log::warn!("The chosen folders could not be saved: {error}");
        }
    }

    pub fn contains(&self, path: &Path) -> bool {
        self.paths
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .contains(path)
    }

    fn save(&self, paths: &BTreeSet<PathBuf>) -> std::io::Result<()> {
        if let Some(folder) = self.file.parent() {
            fs::create_dir_all(folder)?;
        }
        fs::write(&self.file, serde_json::to_vec(paths)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remembers_only_what_was_picked() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("settings").join("paths.json");
        let paths = PickedPaths::load(file.clone());
        paths.add(PathBuf::from("/roms/gba"));
        paths.add(PathBuf::from("/roms/gba"));

        let reopened = PickedPaths::load(file);
        assert!(reopened.contains(Path::new("/roms/gba")));
        for other in ["/roms", "/roms/gba/../..", "/roms/gba/inner", ""] {
            assert!(!reopened.contains(Path::new(other)), "{other}");
        }
    }

    #[test]
    fn starts_empty_when_the_file_is_damaged() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("paths.json");
        fs::write(&file, "{not json").unwrap();
        let paths = PickedPaths::load(file);
        assert!(!paths.contains(Path::new("/roms")));
        paths.add(PathBuf::from("/roms"));
        assert!(paths.contains(Path::new("/roms")));
    }
}
