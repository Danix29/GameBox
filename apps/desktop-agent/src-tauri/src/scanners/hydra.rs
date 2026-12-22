//! Hydra Launcher. Versions 3 and 4 keep a LevelDB database in `hydralauncher/hydra-db`, version
//! 5 has its own copy in `hydralauncher-native`, and the oldest ones used SQLite.

use std::fs;
use std::io::{self, Write};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::rc::Rc;

use rusqlite::{Connection, OpenFlags, Row};
use rusty_leveldb::env::Env;
use rusty_leveldb::{DB, LdbIterator, MemEnv, Options};
use serde::Deserialize;
use url::Url;

use super::files::{app_data, files_in, read_limited, state_of};
use super::steam::is_app_id;
use super::{Confidence, DetectedGame, GameStatus, MAX_GAMES, Source, SourceReport, SourceState};

/// Newest first: each version leaves the data of the previous one where it was.
const FOLDERS: [&str; 3] = ["hydralauncher-native", "hydralauncher", "hydra"];
/// Where `abstract-level` puts the sublevel `games`: `!games!steam:1145360`.
const GAMES_PREFIX: &[u8] = b"!games!";
const MEMORY_FOLDER: &str = "hydra";
const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES: usize = 256 * 1024 * 1024;
/// Hydra may replace a file of its database while it is being copied.
const ATTEMPTS: usize = 3;

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Game {
    title: String,
    object_id: String,
    shop: String,
    is_deleted: bool,
    executable_path: Option<String>,
    selected_disc_path: Option<String>,
    /// "steam" and "epic" are games imported from the real store.
    source: Option<String>,
}

impl Game {
    fn is_here(&self) -> bool {
        [&self.executable_path, &self.selected_disc_path]
            .into_iter()
            .any(|path| path.as_deref().is_some_and(|path| !path.trim().is_empty()))
    }

    fn into_detected(self) -> Option<DetectedGame> {
        let is_import = matches!(self.source.as_deref(), Some("steam" | "epic"));
        if self.is_deleted || self.title.trim().is_empty() || (is_import && !self.is_here()) {
            return None;
        }
        // Without a known program it may only be saved to download later.
        let confidence = if self.is_here() && !is_import {
            Confidence::High
        } else {
            Confidence::Medium
        };
        let is_steam_id = self.shop == "steam" && is_app_id(&self.object_id);
        Some(DetectedGame {
            steam_app_id: is_steam_id.then_some(self.object_id),
            confidence,
            ..DetectedGame::new("hydra", &self.title, GameStatus::UnofficialLocal)
        })
    }
}

enum Library {
    Level(PathBuf),
    Sqlite(PathBuf),
}

/// `folder` is the one chosen by the person, when Hydra is not in its usual place.
pub fn scan_installed(folder: Option<&Path>) -> SourceReport {
    match folder {
        Some(folder) => scan(&[folder.to_path_buf()]),
        None => scan(
            &app_data()
                .map(|data| FOLDERS.map(|name| data.join(name)).to_vec())
                .unwrap_or_default(),
        ),
    }
}

pub fn scan(folders: &[PathBuf]) -> SourceReport {
    let games = match folders.iter().find_map(|folder| find_library(folder)) {
        Some(Library::Level(path)) => read_level(&path),
        Some(Library::Sqlite(path)) => read_sqlite(&path),
        None => Err(SourceState::NotFound),
    };
    match games {
        Ok(games) => {
            let games = games.into_iter().filter_map(Game::into_detected).collect();
            SourceReport::with_games(Source::Hydra, games, false)
        }
        Err(state) => SourceReport::without_games(Source::Hydra, state),
    }
}

fn find_library(folder: &Path) -> Option<Library> {
    [folder.join("hydra-db"), folder.to_path_buf()]
        .into_iter()
        .find(|path| path.join("CURRENT").is_file())
        .map(Library::Level)
        .or_else(|| {
            Some(folder.join("hydra.db"))
                .filter(|path| path.is_file())
                .map(Library::Sqlite)
        })
}

/// Works on a copy in memory: opening a LevelDB database writes in its folder, and this one also
/// holds the session of Hydra, which must not end up in a second place on the disk.
fn read_level(folder: &Path) -> Result<Vec<Game>, SourceState> {
    let mut state = SourceState::Unreadable;
    for _ in 0..ATTEMPTS {
        match copy_to_memory(folder) {
            // The library panics with some damaged files. Nothing survives from this closure.
            Ok(copy) => match catch_unwind(AssertUnwindSafe(|| read_games(copy))) {
                Ok(Ok(games)) => return Ok(games),
                Ok(Err(error)) => log::warn!("The Hydra library could not be read: {error}"),
                Err(_) => log::warn!("The Hydra library is damaged"),
            },
            Err(error) => {
                state = match state_of(&error) {
                    SourceState::NotFound => SourceState::Unreadable,
                    other => other,
                };
            }
        }
        if state == SourceState::InUse {
            break;
        }
    }
    Err(state)
}

fn copy_to_memory(folder: &Path) -> io::Result<MemEnv> {
    let copy = MemEnv::new();
    let mut total = 0;
    for file in files_in(folder, is_database_file)? {
        let content = read_limited(&file, MAX_FILE_BYTES)?;
        total += content.len();
        if total > MAX_TOTAL_BYTES {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        let name = Path::new(MEMORY_FOLDER).join(file.file_name().unwrap_or_default());
        copy.open_writable_file(&name)
            .map_err(io::Error::other)?
            .write_all(&content)?;
    }
    Ok(copy)
}

/// Leaves out LOCK, which belongs to the running Hydra, and its log.
fn is_database_file(name: &str) -> bool {
    name == "CURRENT"
        || name.starts_with("MANIFEST-")
        || [".ldb", ".sst", ".log"]
            .iter()
            .any(|extension| name.ends_with(extension))
}

fn read_games(copy: MemEnv) -> rusty_leveldb::Result<Vec<Game>> {
    let options = Options {
        env: Rc::new(Box::new(copy)),
        create_if_missing: false,
        ..Options::default()
    };
    let mut database = DB::open(MEMORY_FOLDER, options)?;
    let mut entries = database.new_iter()?;
    let mut games = Vec::new();
    entries.seek(GAMES_PREFIX);
    while let Some((key, value)) = entries.current() {
        if !key.starts_with(GAMES_PREFIX) {
            break;
        }
        // A game that this version does not understand is one game less, not an error.
        games.extend(serde_json::from_slice::<Game>(&value).ok());
        if !entries.advance() {
            break;
        }
    }
    Ok(games)
}

/// `immutable` makes SQLite read the file as it is: no locks and no files next to it.
fn read_sqlite(path: &Path) -> Result<Vec<Game>, SourceState> {
    // The limits of the other format: no links and no file larger than a library can be.
    let is_library =
        fs::symlink_metadata(path).is_ok_and(|data| data.is_file() && data.len() <= MAX_FILE_BYTES);
    if !is_library {
        return Err(SourceState::Unreadable);
    }
    // Fails first with the reason, which SQLite would not tell.
    fs::File::open(path).map_err(|error| state_of(&error))?;
    let mut address = Url::from_file_path(path).map_err(|()| SourceState::Unreadable)?;
    address.set_query(Some("mode=ro&immutable=1"));
    query_games(address.as_str()).map_err(|error| {
        log::warn!("The old Hydra library could not be read: {error}");
        SourceState::Unreadable
    })
}

fn query_games(address: &str) -> rusqlite::Result<Vec<Game>> {
    let flags =
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let database = Connection::open_with_flags(address, flags)?;
    // One more than the maximum, so that the report can say that some are missing.
    let mut statement = database.prepare(&format!("select * from game limit {}", MAX_GAMES + 1))?;
    let games = statement.query_map([], |row| Ok(read_row(row)))?;
    games.collect()
}

/// The columns changed between versions, so a missing one is only missing.
fn read_row(row: &Row<'_>) -> Game {
    let text = |column: &str| row.get::<_, Option<String>>(column).ok().flatten();
    Game {
        title: text("title").unwrap_or_default(),
        object_id: text("objectID").unwrap_or_default(),
        shop: text("shop").unwrap_or_default(),
        is_deleted: row.get("isDeleted").unwrap_or(false),
        executable_path: text("executablePath"),
        ..Game::default()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn write_level(folder: &Path, entries: &[(&str, Value)]) {
        let mut database = DB::open(folder, Options::default()).unwrap();
        for (key, value) in entries {
            database
                .put(key.as_bytes(), value.to_string().as_bytes())
                .unwrap();
        }
        database.close().unwrap();
    }

    fn game(title: &str, id: &str, changes: Value) -> Value {
        let mut game = json!({
            "title": title,
            "iconUrl": null,
            "playTimeInMilliseconds": 0,
            "lastTimePlayed": null,
            "objectId": id,
            "shop": "steam",
            "remoteId": null,
            "isDeleted": false,
            "executablePath": "C:\\Games\\game.exe",
        });
        game.as_object_mut()
            .unwrap()
            .extend(changes.as_object().unwrap().clone());
        game
    }

    fn scan_one(folder: &Path) -> SourceReport {
        scan(&[folder.to_path_buf()])
    }

    fn titles(report: &SourceReport) -> Vec<&str> {
        report.games.iter().map(|game| game.title.as_str()).collect()
    }

    #[test]
    fn reads_the_games_and_nothing_else() {
        let data = tempfile::tempdir().unwrap();
        write_level(
            &data.path().join("hydra-db"),
            &[
                ("!downloads!steam:1", json!({ "title": "Not a game" })),
                (
                    "!games!custom:x",
                    game("Mi juego", "x", json!({ "shop": "custom" })),
                ),
                ("!games!steam:1145360", game("Hades", "1145360", json!({}))),
                (
                    "!games!steam:2",
                    game("Saved for later", "2", json!({ "executablePath": null })),
                ),
                (
                    "!games!steam:3",
                    game("Removed", "3", json!({ "isDeleted": true })),
                ),
                (
                    "!games!steam:4",
                    game(
                        "From Steam",
                        "4",
                        json!({ "source": "steam", "executablePath": null }),
                    ),
                ),
                ("!games!steam:5", json!("strange")),
                ("!gamesArchive!steam:6", game("Other sublevel", "6", json!({}))),
                ("auth", json!({ "accessToken": "secret" })),
            ],
        );
        let report = scan_one(data.path());
        assert_eq!(report.state, SourceState::Ok);
        assert_eq!(titles(&report), ["Mi juego", "Hades", "Saved for later"]);
        let ids: Vec<_> = report
            .games
            .iter()
            .map(|game| game.steam_app_id.as_deref())
            .collect();
        assert_eq!(ids, [None, Some("1145360"), Some("2")]);
        let doubts: Vec<_> = report.games.iter().map(|game| game.confidence).collect();
        assert_eq!(doubts, [Confidence::High, Confidence::High, Confidence::Medium]);
        for game in &report.games {
            assert_eq!(
                (game.platform_id.as_str(), game.status),
                ("hydra", GameStatus::UnofficialLocal)
            );
        }
        let sent = serde_json::to_string(&report).unwrap();
        assert!(!sent.contains("secret") && !sent.contains("game.exe"));
    }

    #[test]
    fn does_not_touch_the_database_even_when_it_is_open() {
        let data = tempfile::tempdir().unwrap();
        let folder = data.path().join("hydra-db");
        let mut running = DB::open(&folder, Options::default()).unwrap();
        running
            .put(
                b"!games!steam:620",
                game("Portal 2", "620", json!({})).to_string().as_bytes(),
            )
            .unwrap();
        running.flush().unwrap();
        let snapshot = || {
            files_in(&folder, |name| name != "LOCK")
                .unwrap()
                .into_iter()
                .map(|file| (fs::read(&file).unwrap(), file))
                .collect::<Vec<_>>()
        };
        let before = snapshot();
        assert_eq!(titles(&scan_one(data.path())), ["Portal 2"]);
        assert_eq!(snapshot(), before);
        running.put(b"still", b"open").unwrap();
    }

    #[test]
    fn prefers_the_newest_version_and_accepts_the_database_itself() {
        let data = tempfile::tempdir().unwrap();
        let folders = FOLDERS.map(|name| data.path().join(name));
        write_level(
            &folders[1].join("hydra-db"),
            &[("!games!steam:1", game("Old", "1", json!({})))],
        );
        assert_eq!(titles(&scan(&folders)), ["Old"]);
        write_level(
            &folders[0].join("hydra-db"),
            &[("!games!steam:1", game("New", "1", json!({})))],
        );
        assert_eq!(titles(&scan(&folders)), ["New"]);
        assert_eq!(titles(&scan_one(&folders[1].join("hydra-db"))), ["Old"]);
    }

    #[test]
    fn a_damaged_database_is_reported_without_failing() {
        let data = tempfile::tempdir().unwrap();
        let folder = data.path().join("hydra-db");
        write_level(&folder, &[("!games!steam:1", game("Hades", "1", json!({})))]);
        fs::write(folder.join("CURRENT"), "MANIFEST-999999\n").unwrap();
        assert_eq!(scan_one(data.path()).state, SourceState::Unreadable);
        fs::write(folder.join("CURRENT"), [0; 64]).unwrap();
        assert_eq!(scan_one(data.path()).state, SourceState::Unreadable);
    }

    #[test]
    fn says_when_hydra_is_not_installed() {
        let data = tempfile::tempdir().unwrap();
        assert_eq!(scan_one(data.path()).state, SourceState::NotFound);
        assert_eq!(scan(&[]).state, SourceState::NotFound);
    }

    #[test]
    fn reads_the_old_format() {
        let data = tempfile::tempdir().unwrap();
        // Characters that mean something else in an address.
        let folder = data.path().join("Año #1 100% ok");
        fs::create_dir(&folder).unwrap();
        let database = Connection::open(folder.join("hydra.db")).unwrap();
        database
            .execute_batch(
                "create table game (id integer primary key, objectID text, title text, shop text,
                   executablePath text, isDeleted boolean not null default 0);
                 insert into game (objectID, title, shop, executablePath, isDeleted) values
                   ('1145360', 'Hades', 'steam', 'C:/g.exe', 0), ('2', 'Removed', 'steam', null, 1);",
            )
            .unwrap();
        database.close().unwrap();
        let report = scan_one(&folder);
        assert_eq!((report.state, titles(&report)), (SourceState::Ok, vec!["Hades"]));
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);

        fs::write(folder.join("hydra.db"), "not a database").unwrap();
        assert_eq!(scan_one(&folder).state, SourceState::Unreadable);
    }

    fn write_old_games(file: &Path, count: usize) {
        let mut database = Connection::open(file).unwrap();
        database
            .execute("create table game (objectID text, title text, shop text)", [])
            .unwrap();
        let changes = database.transaction().unwrap();
        for number in 0..count {
            changes
                .execute(
                    "insert into game values (?1, 'Game', 'steam')",
                    [number.to_string()],
                )
                .unwrap();
        }
        changes.commit().unwrap();
        database.close().unwrap();
    }

    #[test]
    fn stops_reading_the_old_format_at_the_limit() {
        let data = tempfile::tempdir().unwrap();
        let file = data.path().join("hydra.db");
        write_old_games(&file, MAX_GAMES + 20);
        assert_eq!(read_sqlite(&file).unwrap().len(), MAX_GAMES + 1);
        let report = scan_one(data.path());
        assert_eq!((report.games.len(), report.is_partial), (MAX_GAMES, true));
    }

    #[test]
    fn refuses_an_old_database_over_the_size_limit() {
        let data = tempfile::tempdir().unwrap();
        let file = data.path().join("hydra.db");
        write_old_games(&file, 1);
        assert_eq!(scan_one(data.path()).state, SourceState::Ok);
        // Still a valid database: SQLite ignores what comes after its last page.
        fs::File::options()
            .write(true)
            .open(&file)
            .unwrap()
            .set_len(MAX_FILE_BYTES + 1)
            .unwrap();
        assert_eq!(scan_one(data.path()).state, SourceState::Unreadable);
    }

    #[cfg(unix)]
    #[test]
    fn never_follows_a_link_to_an_old_database() {
        let outside = tempfile::tempdir().unwrap();
        write_old_games(&outside.path().join("other.db"), 1);
        let data = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path().join("other.db"), data.path().join("hydra.db")).unwrap();
        assert_eq!(scan_one(data.path()).state, SourceState::Unreadable);
    }

    #[test]
    fn reads_the_first_versions_without_the_deleted_column() {
        let data = tempfile::tempdir().unwrap();
        let database = Connection::open(data.path().join("hydra.db")).unwrap();
        database
            .execute_batch(
                "create table game (objectID text, title text, shop text);
                 insert into game values ('1145360', 'Hades', 'steam');",
            )
            .unwrap();
        database.close().unwrap();
        let report = scan_one(data.path());
        assert_eq!(titles(&report), ["Hades"]);
        assert_eq!(report.games[0].confidence, Confidence::Medium);
    }
}
