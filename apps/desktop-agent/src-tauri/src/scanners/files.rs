use std::env;
use std::fs::{self, File};
use std::io::{self, ErrorKind, Read};
use std::path::{Path, PathBuf};

use super::SourceState;

/// Reads a whole file, unless it is larger than any file of its kind should be.
pub fn read_limited(path: &Path, max_bytes: u64) -> io::Result<Vec<u8>> {
    let mut content = Vec::new();
    // On Windows, File::open shares the file, so its owner can keep writing.
    File::open(path)?.take(max_bytes + 1).read_to_end(&mut content)?;
    if content.len() as u64 > max_bytes {
        return Err(io::Error::new(ErrorKind::FileTooLarge, "file over the limit"));
    }
    Ok(content)
}

pub fn read_text(path: &Path, max_bytes: u64) -> io::Result<String> {
    let content = read_limited(path, max_bytes)?;
    Ok(String::from_utf8_lossy(&content)
        .trim_start_matches('\u{feff}')
        .to_owned())
}

/// Files directly inside a folder whose name passes the filter, in a stable order.
pub fn files_in(folder: &Path, accepts: impl Fn(&str) -> bool) -> io::Result<Vec<PathBuf>> {
    let mut files: Vec<_> = fs::read_dir(folder)?
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .filter(|entry| entry.file_name().to_str().is_some_and(&accepts))
        .map(|entry| entry.path())
        .collect();
    files.sort();
    Ok(files)
}

/// ERROR_SHARING_VIOLATION and ERROR_LOCK_VIOLATION, which Rust does not name.
fn is_locked(error: &io::Error) -> bool {
    cfg!(windows) && matches!(error.raw_os_error(), Some(32 | 33))
}

pub fn state_of(error: &io::Error) -> SourceState {
    if is_locked(error) {
        SourceState::InUse
    } else if error.kind() == ErrorKind::NotFound {
        SourceState::NotFound
    } else {
        SourceState::Unreadable
    }
}

fn folder_from(variable: &str) -> Option<PathBuf> {
    env::var_os(variable)
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
}

pub fn home() -> Option<PathBuf> {
    folder_from(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
}

/// Where programs keep the data of this person: %APPDATA% or ~/.config.
pub fn app_data() -> Option<PathBuf> {
    if cfg!(windows) {
        folder_from("APPDATA")
    } else {
        folder_from("XDG_CONFIG_HOME").or_else(|| home().map(|home| home.join(".config")))
    }
}

/// %PROGRAMDATA%, which only exists on Windows.
pub fn program_data() -> Option<PathBuf> {
    folder_from("PROGRAMDATA").filter(|_| cfg!(windows))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_files_over_the_limit() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("a.txt");
        fs::write(&file, "\u{feff}hola").unwrap();
        assert_eq!(read_text(&file, 7).unwrap(), "hola");
        assert_eq!(read_text(&file, 6).unwrap_err().kind(), ErrorKind::FileTooLarge);
    }

    #[test]
    fn lists_only_the_files_asked_for() {
        let folder = tempfile::tempdir().unwrap();
        for name in ["b.item", "a.item", "c.txt"] {
            fs::write(folder.path().join(name), "").unwrap();
        }
        fs::create_dir(folder.path().join("folder.item")).unwrap();
        let names: Vec<_> = files_in(folder.path(), |name| name.ends_with(".item"))
            .unwrap()
            .iter()
            .map(|path| path.file_name().unwrap().to_str().unwrap().to_owned())
            .collect();
        assert_eq!(names, ["a.item", "b.item"]);
    }

    #[test]
    fn tells_a_missing_file_from_a_damaged_one() {
        assert_eq!(state_of(&ErrorKind::NotFound.into()), SourceState::NotFound);
        assert_eq!(
            state_of(&ErrorKind::PermissionDenied.into()),
            SourceState::Unreadable
        );
        #[cfg(windows)]
        assert_eq!(state_of(&io::Error::from_raw_os_error(32)), SourceState::InUse);
    }
}
