//! Steam leaves one `appmanifest_<id>.acf` per game in each of its library folders.

use std::collections::BTreeSet;
use std::io;
use std::path::{Path, PathBuf};

#[cfg(not(windows))]
use super::files::home;
use super::files::{files_in, read_text, state_of};
use super::vdf::{self, Block, Value};
use super::{DetectedGame, GameStatus, Source, SourceReport, SourceState};

const MAX_BYTES: u64 = 4 * 1024 * 1024;
/// Bit of `StateFlags` that says that the download is complete.
const FULLY_INSTALLED: u32 = 4;

pub fn scan_installed() -> SourceReport {
    match steam_folders()
        .into_iter()
        .find(|folder| folder.join("steamapps").is_dir())
    {
        Some(folder) => scan(&folder),
        None => SourceReport::without_games(Source::SteamLocal, SourceState::NotFound),
    }
}

#[cfg(windows)]
fn steam_folders() -> Vec<PathBuf> {
    use winreg::RegKey;
    use winreg::enums::HKEY_CURRENT_USER;

    let registered = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam")
        .and_then(|key| key.get_value::<String, _>("SteamPath"))
        .map(PathBuf::from);
    registered
        .into_iter()
        .chain([PathBuf::from(r"C:\Program Files (x86)\Steam")])
        .collect()
}

#[cfg(not(windows))]
fn steam_folders() -> Vec<PathBuf> {
    const FOLDERS: [&str; 4] = [
        ".local/share/Steam",
        ".steam/steam",
        ".var/app/com.valvesoftware.Steam/.local/share/Steam",
        "Library/Application Support/Steam",
    ];
    home()
        .map(|home| FOLDERS.iter().map(|folder| home.join(folder)).collect())
        .unwrap_or_default()
}

pub fn scan(steam: &Path) -> SourceReport {
    let libraries = match library_folders(steam) {
        Ok(libraries) => libraries,
        Err(error) => return SourceReport::without_games(Source::SteamLocal, state_of(&error)),
    };
    let mut games = Vec::new();
    let mut seen = BTreeSet::new();
    let mut is_partial = false;
    for library in libraries {
        let manifests = files_in(&library.join("steamapps"), |name| {
            name.starts_with("appmanifest_") && name.ends_with(".acf")
        });
        // A library on a disk that is not connected.
        let Ok(manifests) = manifests else {
            is_partial = true;
            continue;
        };
        for manifest in manifests {
            let content = read_text(&manifest, MAX_BYTES)
                .ok()
                .and_then(|text| vdf::parse(&text));
            let Some(content) = content else {
                // Steam rewrites these files while it downloads.
                is_partial = true;
                continue;
            };
            if let Some(game) = content.block("AppState").and_then(read_game)
                && seen.insert(game.steam_app_id.clone())
            {
                games.push(game);
            }
        }
    }
    SourceReport::with_games(Source::SteamLocal, games, is_partial)
}

/// The folder of Steam itself and the ones added on other disks.
fn library_folders(steam: &Path) -> io::Result<Vec<PathBuf>> {
    let text = read_text(&steam.join("steamapps").join("libraryfolders.vdf"), MAX_BYTES)
        .or_else(|_| read_text(&steam.join("config").join("libraryfolders.vdf"), MAX_BYTES))?;
    let content = vdf::parse(&text).ok_or(io::ErrorKind::InvalidData)?;
    let mut folders = vec![steam.to_path_buf()];
    for (key, value) in content
        .block("libraryfolders")
        .into_iter()
        .flat_map(Block::entries)
    {
        let path = match value {
            Value::Block(folder) => folder.text("path"),
            // Until 2021 the path was directly the value.
            Value::Text(path) if key.parse::<u32>().is_ok() => Some(path.as_str()),
            Value::Text(_) => None,
        };
        folders.extend(
            path.map(PathBuf::from)
                .filter(|path| path.is_absolute() && !is_same(path, steam)),
        );
    }
    Ok(folders)
}

fn is_same(left: &Path, right: &Path) -> bool {
    left == right
        || left
            .canonicalize()
            .is_ok_and(|left| right.canonicalize().is_ok_and(|right| left == right))
}

fn read_game(app: &Block) -> Option<DetectedGame> {
    let id = app.text("appid").filter(|id| is_app_id(id))?;
    let title = app.text("name").map(str::trim).filter(|name| !name.is_empty())?;
    let state: u32 = app.text("StateFlags")?.parse().ok()?;
    if state & FULLY_INSTALLED == 0 || is_tool(title) {
        return None;
    }
    let mut game = DetectedGame::new("steam", title, GameStatus::Installed);
    game.steam_app_id = Some(id.to_owned());
    Some(game)
}

pub fn is_app_id(id: &str) -> bool {
    (1..=10).contains(&id.len()) && !id.starts_with('0') && id.bytes().all(|byte| byte.is_ascii_digit())
}

/// Parts of Steam that it installs like games. "Proton Pulse" is a real game.
fn is_tool(title: &str) -> bool {
    const TOOLS: [&str; 7] = [
        "Steamworks Common Redistributables",
        "Steam Linux Runtime",
        "Proton Experimental",
        "Proton Hotfix",
        "Proton Next",
        "Proton EasyAntiCheat Runtime",
        "Proton BattlEye Runtime",
    ];
    TOOLS.iter().any(|tool| title.starts_with(tool))
        || title
            .strip_prefix("Proton ")
            .is_some_and(|rest| rest.starts_with(|char: char| char.is_ascii_digit()))
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    fn add_library(folder: &Path, games: &[(&str, &str, u32)]) {
        let apps = folder.join("steamapps");
        fs::create_dir_all(&apps).unwrap();
        for (id, name, flags) in games {
            fs::write(
                apps.join(format!("appmanifest_{id}.acf")),
                format!("\"AppState\"\n{{\n\"appid\" \"{id}\"\n\"name\" \"{name}\"\n\"StateFlags\" \"{flags}\"\n}}"),
            )
            .unwrap();
        }
    }

    fn add_folders(steam: &Path, folders: &[&Path]) {
        let entries: String = folders
            .iter()
            .enumerate()
            .map(|(index, path)| {
                let path = path.to_str().unwrap().replace('\\', "\\\\");
                format!("\"{index}\" {{ \"path\" \"{path}\" \"label\" \"\" }}\n")
            })
            .collect();
        fs::write(
            steam.join("steamapps/libraryfolders.vdf"),
            format!("\"libraryfolders\" {{ {entries} }}"),
        )
        .unwrap();
    }

    fn titles(report: &SourceReport) -> Vec<&str> {
        report.games.iter().map(|game| game.title.as_str()).collect()
    }

    #[test]
    fn reads_every_library_once() {
        let steam = tempfile::tempdir().unwrap();
        let disk = tempfile::tempdir().unwrap();
        add_library(steam.path(), &[("1145360", "Hades", 4), ("620", "Portal 2", 6)]);
        add_library(disk.path(), &[("504230", "Celeste", 4), ("620", "Portal 2", 4)]);
        add_folders(steam.path(), &[steam.path(), disk.path()]);

        let report = scan(steam.path());
        assert_eq!((report.state, report.is_partial), (SourceState::Ok, false));
        assert_eq!(titles(&report), ["Hades", "Portal 2", "Celeste"]);
        let hades = &report.games[0];
        assert_eq!(hades.steam_app_id.as_deref(), Some("1145360"));
        assert_eq!(
            (hades.platform_id.as_str(), hades.status),
            ("steam", GameStatus::Installed)
        );
    }

    #[test]
    fn leaves_out_downloads_and_the_tools_of_steam() {
        let steam = tempfile::tempdir().unwrap();
        add_library(
            steam.path(),
            &[
                ("10", "Half downloaded", 1026),
                ("228980", "Steamworks Common Redistributables", 4),
                ("1493710", "Proton Experimental", 4),
                ("2805730", "Proton 9.0 (Beta)", 4),
                ("1628350", "Steam Linux Runtime 3.0 (sniper)", 4),
                ("1004110", "Proton Pulse", 4),
                ("0", "Strange", 4),
            ],
        );
        add_folders(steam.path(), &[]);
        assert_eq!(titles(&scan(steam.path())), ["Proton Pulse"]);
    }

    #[test]
    fn a_missing_disk_or_a_damaged_manifest_makes_the_scan_partial() {
        let steam = tempfile::tempdir().unwrap();
        add_library(steam.path(), &[("620", "Portal 2", 4)]);
        add_folders(steam.path(), &[&steam.path().join("missing")]);
        let report = scan(steam.path());
        assert_eq!((titles(&report), report.is_partial), (vec!["Portal 2"], true));

        add_folders(steam.path(), &[]);
        assert!(!scan(steam.path()).is_partial);
        fs::write(steam.path().join("steamapps/appmanifest_7.acf"), "\"AppState\" {").unwrap();
        let report = scan(steam.path());
        assert_eq!((titles(&report), report.is_partial), (vec!["Portal 2"], true));
    }

    #[test]
    fn understands_the_format_before_2021() {
        let steam = tempfile::tempdir().unwrap();
        let disk = tempfile::tempdir().unwrap();
        add_library(steam.path(), &[]);
        add_library(disk.path(), &[("504230", "Celeste", 4)]);
        let path = disk.path().to_str().unwrap().replace('\\', "\\\\");
        fs::write(
            steam.path().join("steamapps/libraryfolders.vdf"),
            format!("\"LibraryFolders\" {{ \"TimeNextStatsReport\" \"1\" \"1\" \"{path}\" }}"),
        )
        .unwrap();
        assert_eq!(titles(&scan(steam.path())), ["Celeste"]);
    }

    #[test]
    fn explains_why_there_is_nothing() {
        let steam = tempfile::tempdir().unwrap();
        assert_eq!(scan(steam.path()).state, SourceState::NotFound);
        fs::create_dir(steam.path().join("steamapps")).unwrap();
        fs::write(steam.path().join("steamapps/libraryfolders.vdf"), "\"broken").unwrap();
        assert_eq!(scan(steam.path()).state, SourceState::Unreadable);
    }

    #[test]
    fn changes_nothing() {
        let steam = tempfile::tempdir().unwrap();
        add_library(steam.path(), &[("620", "Portal 2", 4)]);
        add_folders(steam.path(), &[]);
        let snapshot = || {
            files_in(&steam.path().join("steamapps"), |_| true)
                .unwrap()
                .iter()
                .map(|file| {
                    (
                        file.clone(),
                        fs::read(file).unwrap(),
                        fs::metadata(file).unwrap().modified().unwrap(),
                    )
                })
                .collect::<Vec<_>>()
        };
        let before = snapshot();
        scan(steam.path());
        assert_eq!(snapshot(), before);
    }
}
