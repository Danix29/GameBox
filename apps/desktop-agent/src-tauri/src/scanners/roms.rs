//! Games for emulators, in the folders that the person has chosen.

use std::collections::BTreeSet;
use std::fs::{self, DirEntry};
use std::path::{Path, PathBuf};

use super::files::state_of;
use super::{Confidence, DetectedGame, GameStatus, MAX_GAMES, Source, SourceReport, SourceState, sfo};

/// Mirrors ROM_EXTENSIONS in packages/core/src/rom-names.ts.
const EXTENSIONS: [&str; 17] = [
    "nsp", "xci", "iso", "chd", "rvz", "cia", "3ds", "nds", "gba", "sfc", "nes", "z64", "pbp", "bin", "cue",
    "wbfs", "pkg",
];
/// Also used by firmware, updates and add-ons.
const DOUBTFUL: [&str; 2] = ["bin", "pkg"];
const PLATFORMS: [&str; 3] = ["emulator_switch", "emulator_ps3", "emulator_retro"];
const MAX_DEPTH: usize = 6;
const MAX_ENTRIES: usize = 100_000;

pub fn scan_folder(folder: &Path, platform_id: &str) -> SourceReport {
    if !PLATFORMS.contains(&platform_id) {
        return SourceReport::without_games(Source::EmulatorRom, SourceState::Unreadable);
    }
    if let Err(error) = fs::read_dir(folder) {
        return SourceReport::without_games(Source::EmulatorRom, state_of(&error));
    }
    let mut walk = Walk {
        platform_id,
        games: Vec::new(),
        entries: 0,
        is_partial: false,
    };
    let mut pending = vec![(folder.to_path_buf(), 0)];
    while let Some((folder, depth)) = pending.pop() {
        if walk.is_over() {
            walk.is_partial = true;
            break;
        }
        let folders = walk.visit(&folder);
        if depth < MAX_DEPTH {
            // From last to first, because the pile is emptied from the top.
            pending.extend(folders.into_iter().rev().map(|folder| (folder, depth + 1)));
        } else if !folders.is_empty() {
            walk.is_partial = true;
        }
    }
    SourceReport::with_games(Source::EmulatorRom, walk.games, walk.is_partial)
}

struct Walk<'a> {
    platform_id: &'a str,
    games: Vec<DetectedGame>,
    entries: usize,
    is_partial: bool,
}

impl Walk<'_> {
    fn is_over(&self) -> bool {
        self.entries >= MAX_ENTRIES || self.games.len() > MAX_GAMES
    }

    /// Adds the games directly in a folder and returns the folders inside it.
    fn visit(&mut self, folder: &Path) -> Vec<PathBuf> {
        let Ok(entries) = fs::read_dir(folder) else {
            self.is_partial = true;
            return Vec::new();
        };
        let mut entries: Vec<DirEntry> = entries.flatten().take(MAX_ENTRIES - self.entries).collect();
        self.entries += entries.len();
        entries.sort_by_key(DirEntry::file_name);

        // A PS3 game is a folder with hundreds of files: its name is in one of them.
        // The disc folder is checked too: a link there would lead out of the chosen folder.
        let disc = Some(folder.join("PS3_GAME")).filter(|disc| is_plain_folder(disc));
        if let Some(table) = [Some(folder.to_path_buf()), disc]
            .into_iter()
            .flatten()
            .map(|place| place.join("PARAM.SFO"))
            .find(|path| is_plain_file(path))
        {
            self.add_unpacked_game(&table);
            return Vec::new();
        }

        let (mut folders, mut files) = (Vec::new(), Vec::new());
        for entry in entries {
            // The type of the entry itself: links are neither files nor folders here.
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() && !is_hidden(&entry) {
                folders.push(entry.path());
            } else if kind.is_file() {
                files.push(entry.path());
            }
        }
        self.add_files(&files);
        folders
    }

    fn add_unpacked_game(&mut self, table: &Path) {
        match sfo::read_file(table) {
            // Updates and saved games have the same table.
            Some(info) if matches!(info.category.as_str(), "GD" | "SD") => {}
            Some(info) => self.games.push(self.game(&info.title)),
            None => self.is_partial = true,
        }
    }

    fn add_files(&mut self, files: &[PathBuf]) {
        let extensions: BTreeSet<_> = files.iter().filter_map(|file| extension(file)).collect();
        for file in files {
            let Some(extension) = extension(file).filter(|found| EXTENSIONS.contains(&found.as_str())) else {
                continue;
            };
            // The .cue file already names the game; its .bin files are the tracks.
            if extension == "bin" && extensions.contains("cue") {
                continue;
            }
            let Some(name) = file.file_name().and_then(|name| name.to_str()) else {
                self.is_partial = true;
                continue;
            };
            let game = match (extension.as_str(), sfo_title(file, &extension)) {
                (_, Some(title)) => self.game(&title),
                // The same name for every PSP game.
                ("pbp", None) if name.eq_ignore_ascii_case("EBOOT.PBP") => match parent_name(file) {
                    Some(title) => DetectedGame {
                        is_file_name: true,
                        ..self.game(&title)
                    },
                    None => continue,
                },
                _ => DetectedGame {
                    is_file_name: true,
                    ..self.game(name)
                },
            };
            let confidence = if DOUBTFUL.contains(&extension.as_str()) {
                Confidence::Medium
            } else {
                Confidence::High
            };
            self.games.push(DetectedGame { confidence, ..game });
        }
    }

    fn game(&self, title: &str) -> DetectedGame {
        DetectedGame::new(self.platform_id, title, GameStatus::UnofficialLocal)
    }
}

fn sfo_title(file: &Path, extension: &str) -> Option<String> {
    (extension == "pbp")
        .then(|| sfo::read_pbp(file))
        .flatten()
        .map(|info| info.title)
}

fn parent_name(file: &Path) -> Option<String> {
    Some(file.parent()?.file_name()?.to_str()?.to_owned())
}

fn is_plain_file(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|data| data.is_file())
}

fn is_plain_folder(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|data| data.is_dir())
}

fn is_hidden(entry: &DirEntry) -> bool {
    entry
        .file_name()
        .to_str()
        .is_some_and(|name| name.starts_with(['.', '$']))
}

fn extension(file: &Path) -> Option<String> {
    Some(file.extension()?.to_str()?.to_ascii_lowercase())
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;

    fn folder_with(files: &[&str]) -> TempDir {
        let folder = tempfile::tempdir().unwrap();
        for file in files {
            add(folder.path(), file, b"not a real game");
        }
        folder
    }

    fn add(folder: &Path, file: &str, content: &[u8]) {
        let path = folder.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    fn scan(folder: &TempDir) -> SourceReport {
        scan_folder(folder.path(), "emulator_retro")
    }

    fn titles(report: &SourceReport) -> Vec<&str> {
        report.games.iter().map(|game| game.title.as_str()).collect()
    }

    #[test]
    fn finds_games_in_folders_and_ignores_the_rest() {
        let folder = folder_with(&[
            "Tetris (World).NES",
            "GBA/Golden Sun (Europe).gba",
            "GBA/readme.txt",
            "save.sav",
            "noextension",
        ]);
        let report = scan(&folder);
        assert_eq!((report.state, report.is_partial), (SourceState::Ok, false));
        assert_eq!(titles(&report), ["Tetris (World).NES", "Golden Sun (Europe).gba"]);
        for game in &report.games {
            assert!(game.is_file_name);
            assert_eq!(
                (game.platform_id.as_str(), game.status),
                ("emulator_retro", GameStatus::UnofficialLocal)
            );
        }
    }

    #[test]
    fn knows_every_extension() {
        for extension in EXTENSIONS {
            assert_eq!(
                scan(&folder_with(&[&format!("Game.{extension}")])).games.len(),
                1,
                "{extension}"
            );
        }
    }

    #[test]
    fn a_disc_with_tracks_is_one_game() {
        let folder = folder_with(&[
            "Ridge/Ridge.cue",
            "Ridge/Ridge (Track 1).bin",
            "Ridge/Ridge (Track 2).bin",
            "bios.bin",
        ]);
        let report = scan(&folder);
        assert_eq!(titles(&report), ["bios.bin", "Ridge.cue"]);
        assert_eq!(report.games[0].confidence, Confidence::Medium);
        assert_eq!(report.games[1].confidence, Confidence::High);
    }

    #[test]
    fn reads_the_name_of_unpacked_ps3_games() {
        let folder = folder_with(&["BLES00932/PS3_GAME/USRDIR/movie.pkg", "NPEB01234/USRDIR/data.bin"]);
        let table = |category, title| sfo::tests::build(&[("CATEGORY", category), ("TITLE", title)]);
        add(
            folder.path(),
            "BLES00932/PS3_GAME/PARAM.SFO",
            &table("DG", "Demon's Souls"),
        );
        add(folder.path(), "NPEB01234/PARAM.SFO", &table("HG", "Journey"));
        add(
            folder.path(),
            "BLES00932_UPDATE/PARAM.SFO",
            &table("GD", "Demon's Souls"),
        );
        let report = scan_folder(folder.path(), "emulator_ps3");
        assert_eq!(titles(&report), ["Demon's Souls", "Journey"]);
        assert!(!report.games[0].is_file_name);
    }

    #[test]
    fn reads_the_name_of_psp_games_or_uses_their_folder() {
        let folder = folder_with(&["ULES00002/EBOOT.PBP"]);
        let table = sfo::tests::build(&[("TITLE", "Patapon")]);
        add(
            folder.path(),
            "ULES00001/EBOOT.PBP",
            &sfo::tests::build_pbp(&table),
        );
        assert_eq!(titles(&scan(&folder)), ["Patapon", "ULES00002"]);
    }

    #[test]
    fn stops_at_the_depth_limit_and_says_so() {
        let shallow = format!("{}Game.gba", "a/".repeat(MAX_DEPTH));
        let deep = format!("{}Hidden.gba", "a/".repeat(MAX_DEPTH + 1));
        assert!(!scan(&folder_with(&[&shallow])).is_partial);
        let report = scan(&folder_with(&[&shallow, &deep]));
        assert_eq!((titles(&report), report.is_partial), (vec!["Game.gba"], true));
    }

    #[test]
    fn skips_hidden_folders() {
        assert_eq!(
            scan(&folder_with(&[".trash/A.gba", "$RECYCLE.BIN/B.gba", "C.gba"]))
                .games
                .len(),
            1
        );
    }

    #[cfg(unix)]
    #[test]
    fn never_follows_links() {
        use std::os::unix::fs::symlink;
        let outside = folder_with(&["Secret.gba"]);
        let folder = folder_with(&["Game.gba"]);
        symlink(outside.path(), folder.path().join("link")).unwrap();
        symlink(outside.path().join("Secret.gba"), folder.path().join("Link.gba")).unwrap();
        symlink(folder.path(), folder.path().join("loop")).unwrap();
        assert_eq!(titles(&scan(&folder)), ["Game.gba"]);
    }

    #[cfg(unix)]
    #[test]
    fn never_follows_a_link_to_a_disc_folder() {
        use std::os::unix::fs::symlink;
        let table = sfo::tests::build(&[("CATEGORY", "DG"), ("TITLE", "Secret")]);
        let outside = tempfile::tempdir().unwrap();
        add(outside.path(), "PS3_GAME/PARAM.SFO", &table);
        let folder = folder_with(&["BLES00001/Game.iso"]);
        symlink(
            outside.path().join("PS3_GAME"),
            folder.path().join("BLES00001/PS3_GAME"),
        )
        .unwrap();
        assert_eq!(
            titles(&scan_folder(folder.path(), "emulator_ps3")),
            ["Game.iso"]
        );
        // The same folder, without the link.
        assert_eq!(
            titles(&scan_folder(outside.path(), "emulator_ps3")),
            ["Secret"]
        );
    }

    #[test]
    fn refuses_other_platforms_and_missing_folders() {
        let folder = folder_with(&["Game.gba"]);
        assert_eq!(scan_folder(folder.path(), "steam").state, SourceState::Unreadable);
        assert_eq!(
            scan_folder(&folder.path().join("missing"), "emulator_retro").state,
            SourceState::NotFound
        );
    }
}
