//! Playnite keeps its library in LiteDB, a format of .NET without a reader for Rust. Its own
//! extensions export it to JSON or CSV, and that file is what this module reads.

use std::path::Path;

use serde_json::{Map, Value};

use super::files::{app_data, read_text, state_of};
use super::steam::is_app_id;
use super::{Confidence, DetectedGame, GameStatus, Source, SourceReport, SourceState};

const MAX_BYTES: u64 = 32 * 1024 * 1024;

/// One exported game: names of columns in lower case and without spaces.
type Record = Vec<(String, String)>;

pub fn scan_installed(export: Option<&Path>) -> SourceReport {
    if let Some(export) = export {
        return scan(export);
    }
    let has_library = app_data().is_some_and(|data| data.join("Playnite").join("library").is_dir());
    let state = if has_library {
        SourceState::NeedsExport
    } else {
        SourceState::NotFound
    };
    SourceReport::without_games(Source::Playnite, state)
}

pub fn scan(export: &Path) -> SourceReport {
    let text = match read_text(export, MAX_BYTES) {
        Ok(text) => text,
        Err(error) => return SourceReport::without_games(Source::Playnite, state_of(&error)),
    };
    let records = if text.trim_start().starts_with('[') {
        read_json(&text)
    } else {
        read_csv(&text)
    };
    match records {
        Some(records) => SourceReport::with_games(
            Source::Playnite,
            records.iter().filter_map(read_game).collect(),
            false,
        ),
        None => SourceReport::without_games(Source::Playnite, SourceState::Unreadable),
    }
}

fn column_name(name: &str) -> String {
    name.chars()
        .filter(|char| char.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

fn read_json(text: &str) -> Option<Vec<Record>> {
    let games: Vec<Map<String, Value>> = serde_json::from_str(text).ok()?;
    Some(
        games
            .iter()
            .map(|game| {
                game.iter()
                    .map(|(name, value)| (column_name(name), plain_text(value)))
                    .collect()
            })
            .collect(),
    )
}

/// Each exporter writes a plain value, an object with a name, or a list of either.
fn plain_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Bool(flag) => flag.to_string(),
        Value::Number(number) => number.to_string(),
        Value::Array(values) => values.iter().map(plain_text).collect::<Vec<_>>().join(", "),
        Value::Object(fields) => fields.get("Name").map(plain_text).unwrap_or_default(),
        Value::Null => String::new(),
    }
}

fn read_csv(text: &str) -> Option<Vec<Record>> {
    let first_line = text.lines().next()?;
    let delimiter = b",;\t"
        .iter()
        .copied()
        .max_by_key(|delimiter| first_line.bytes().filter(|byte| byte == delimiter).count())?;
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(delimiter)
        .flexible(true)
        .from_reader(text.as_bytes());
    let columns: Vec<_> = reader.headers().ok()?.iter().map(column_name).collect();
    if !columns.iter().any(|column| column == "name") {
        return None;
    }
    let row = |cells: csv::StringRecord| {
        columns
            .iter()
            .cloned()
            .zip(cells.iter().map(str::to_owned))
            .collect()
    };
    Some(reader.records().flatten().map(row).collect())
}

fn read_game(record: &Record) -> Option<DetectedGame> {
    let cell = |names: &[&str]| {
        record
            .iter()
            .find(|(name, _)| names.contains(&name.as_str()))
            .map(|(_, value)| value.trim())
    };
    let title = cell(&["name"]).filter(|title| !title.is_empty())?;
    // Not every exporter says it. Then the person has to.
    let confidence = match cell(&["isinstalled", "installed", "installationstatus"]) {
        Some(answer) if is_yes(answer) => Confidence::High,
        Some(answer) if !answer.is_empty() => return None,
        _ => Confidence::Medium,
    };
    let source = cell(&["source", "sources", "library"])
        .unwrap_or_default()
        .to_lowercase();
    let platform = cell(&["platform", "platforms"])
        .unwrap_or_default()
        .to_lowercase();
    let platform_id = platform_of(&source, &platform);
    let status = if platform_id == "hydra" || platform_id.starts_with("emulator_") {
        GameStatus::UnofficialLocal
    } else {
        GameStatus::Installed
    };
    let steam_app_id = cell(&["gameid"])
        .filter(|id| platform_id == "steam" && is_app_id(id))
        .map(str::to_owned);
    Some(DetectedGame {
        steam_app_id,
        confidence,
        ..DetectedGame::new(platform_id, title, status)
    })
}

fn is_yes(answer: &str) -> bool {
    ["true", "1", "yes", "installed", "sí", "si", "instalado"].contains(&answer.to_lowercase().as_str())
}

/// The store says more than "PC (Windows)". A console game installed on a computer is emulated.
fn platform_of(source: &str, platform: &str) -> &'static str {
    const STORES: [(&str, &str); 4] = [
        ("steam", "steam"),
        ("epic", "epic"),
        ("hydra", "hydra"),
        ("xbox", "xbox"),
    ];
    const CONSOLES: [(&str, &str); 14] = [
        ("switch", "emulator_switch"),
        ("playstation 3", "emulator_ps3"),
        ("ps3", "emulator_ps3"),
        ("playstation", "emulator_retro"),
        ("nintendo", "emulator_retro"),
        ("game boy", "emulator_retro"),
        ("gamecube", "emulator_retro"),
        ("wii", "emulator_retro"),
        ("sega", "emulator_retro"),
        ("atari", "emulator_retro"),
        ("arcade", "emulator_retro"),
        ("neo geo", "emulator_retro"),
        ("xbox", "emulator_retro"),
        ("psp", "emulator_retro"),
    ];
    let find = |names: &[(&str, &'static str)], text: &str| {
        names
            .iter()
            .find(|(name, _)| text.contains(name))
            .map(|(_, id)| *id)
    };
    find(&STORES, source)
        .or_else(|| find(&CONSOLES, platform))
        .unwrap_or("other")
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    fn scan_text(text: &str) -> SourceReport {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("export");
        fs::write(&file, text).unwrap();
        scan(&file)
    }

    fn summary(report: &SourceReport) -> Vec<(&str, &str, GameStatus, Confidence)> {
        report
            .games
            .iter()
            .map(|game| {
                (
                    game.title.as_str(),
                    game.platform_id.as_str(),
                    game.status,
                    game.confidence,
                )
            })
            .collect()
    }

    #[test]
    fn reads_json_with_plain_values_and_objects() {
        let report = scan_text(
            r#"[
              { "Name": "Hades", "GameId": "1145360", "Source": { "Name": "Steam" }, "IsInstalled": true },
              { "Name": "Celeste", "Source": "Epic", "Platforms": [{ "Name": "PC (Windows)" }], "IsInstalled": false },
              { "Name": "Metroid", "Platforms": [{ "Name": "Nintendo Game Boy Advance" }], "IsInstalled": true },
              { "Name": "Zelda", "Platforms": ["Nintendo Switch"], "IsInstalled": true },
              { "Name": "Gwent", "GameId": "123", "Source": "GOG", "IsInstalled": true },
              { "Name": null }
            ]"#,
        );
        assert_eq!(
            summary(&report),
            [
                ("Hades", "steam", GameStatus::Installed, Confidence::High),
                (
                    "Metroid",
                    "emulator_retro",
                    GameStatus::UnofficialLocal,
                    Confidence::High
                ),
                (
                    "Zelda",
                    "emulator_switch",
                    GameStatus::UnofficialLocal,
                    Confidence::High
                ),
                ("Gwent", "other", GameStatus::Installed, Confidence::High),
            ]
        );
        assert_eq!(report.games[0].steam_app_id.as_deref(), Some("1145360"));
        assert_eq!(report.games[3].steam_app_id, None);
    }

    #[test]
    fn reads_csv_with_any_separator() {
        for separator in [",", ";", "\t"] {
            let line = |cells: [&str; 4]| cells.join(separator);
            let text = [
                line(["Name", "Source", "Installation Status", "Game Id"]),
                line(["\"Ori; and, the\tBlind Forest\"", "Steam", "Installed", "261570"]),
                line(["Hollow Knight", "Steam", "Uninstalled", "367520"]),
            ]
            .join("\r\n");
            let report = scan_text(&text);
            assert_eq!(
                summary(&report),
                [(
                    "Ori; and, the\tBlind Forest",
                    "steam",
                    GameStatus::Installed,
                    Confidence::High
                )]
            );
            assert_eq!(report.games[0].steam_app_id.as_deref(), Some("261570"));
        }
    }

    #[test]
    fn doubts_when_the_file_does_not_say_what_is_installed() {
        let report = scan_text("Name,Source\nHades,Steam\n");
        assert_eq!(report.games[0].confidence, Confidence::Medium);
    }

    #[test]
    fn refuses_other_files() {
        for text in ["", "[1, 2]", "[{", "a,b\n1,2", "{\"Name\":\"x\"}"] {
            assert_eq!(scan_text(text).state, SourceState::Unreadable, "{text}");
        }
        assert_eq!(scan(Path::new("missing.json")).state, SourceState::NotFound);
    }
}
