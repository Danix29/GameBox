//! The Epic launcher leaves one JSON file with the extension `.item` per installed product.

use std::collections::BTreeSet;
use std::path::Path;

use serde::Deserialize;

use super::files::{files_in, program_data, read_text, state_of};
use super::{Confidence, DetectedGame, GameStatus, Source, SourceReport, SourceState};

const MAX_BYTES: u64 = 4 * 1024 * 1024;
const MANIFESTS: &str = "Epic/EpicGamesLauncher/Data/Manifests";

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Item {
    display_name: String,
    /// Identifies the product. GameBox has no place to keep it, so it only removes repeats.
    catalog_item_id: String,
    #[serde(default)]
    app_name: String,
    #[serde(default)]
    main_game_app_name: String,
    #[serde(default)]
    app_categories: Vec<String>,
    #[serde(default, rename = "bIsIncompleteInstall")]
    is_incomplete: bool,
}

impl Item {
    fn is_addon(&self) -> bool {
        !self.main_game_app_name.is_empty() && self.main_game_app_name != self.app_name
    }

    /// Unreal Engine and its plugins are installed in the same way as games.
    fn confidence(&self) -> Option<Confidence> {
        if self.app_categories.is_empty() {
            return Some(Confidence::Medium);
        }
        self.app_categories
            .iter()
            .any(|category| category == "games")
            .then_some(Confidence::High)
    }
}

pub fn scan_installed() -> SourceReport {
    match program_data() {
        Some(folder) => scan(&folder.join(MANIFESTS)),
        None => SourceReport::without_games(Source::EpicLocal, SourceState::NotFound),
    }
}

pub fn scan(manifests: &Path) -> SourceReport {
    let files = match files_in(manifests, |name| name.ends_with(".item")) {
        Ok(files) => files,
        Err(error) => return SourceReport::without_games(Source::EpicLocal, state_of(&error)),
    };
    let mut games = Vec::new();
    let mut seen = BTreeSet::new();
    let mut is_partial = false;
    for file in files {
        let item = read_text(&file, MAX_BYTES)
            .ok()
            .and_then(|text| serde_json::from_str::<Item>(&text).ok());
        let Some(item) = item else {
            is_partial = true;
            continue;
        };
        if item.is_incomplete || item.is_addon() || item.display_name.trim().is_empty() {
            continue;
        }
        let Some(confidence) = item.confidence() else {
            continue;
        };
        if seen.insert(item.catalog_item_id) {
            let game = DetectedGame::new("epic", &item.display_name, GameStatus::Installed);
            games.push(DetectedGame { confidence, ..game });
        }
    }
    SourceReport::with_games(Source::EpicLocal, games, is_partial)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use serde_json::{Value, json};

    use super::*;

    fn item(name: &str, id: &str, changes: Value) -> Value {
        let mut item = json!({
            "FormatVersion": 0,
            "bIsIncompleteInstall": false,
            "DisplayName": name,
            "CatalogItemId": id,
            "AppName": id,
            "MainGameAppName": id,
            "AppCategories": ["public", "games", "applications"],
            "InstallLocation": "C:\\Secret\\Path",
        });
        item.as_object_mut()
            .unwrap()
            .extend(changes.as_object().unwrap().clone());
        item
    }

    fn scan_items(items: &[Value]) -> SourceReport {
        let folder = tempfile::tempdir().unwrap();
        for (index, item) in items.iter().enumerate() {
            fs::write(folder.path().join(format!("{index}.item")), item.to_string()).unwrap();
        }
        fs::write(folder.path().join("other.txt"), "{}").unwrap();
        scan(folder.path())
    }

    fn titles(report: &SourceReport) -> Vec<&str> {
        report.games.iter().map(|game| game.title.as_str()).collect()
    }

    #[test]
    fn reads_installed_games_once() {
        let report = scan_items(&[
            item("Rocket League®", "a", json!({})),
            item("Rocket League®", "a", json!({})),
            item("Alan Wake 2", "b", json!({})),
        ]);
        assert_eq!(titles(&report), ["Rocket League®", "Alan Wake 2"]);
        let game = &report.games[0];
        assert_eq!(
            (game.platform_id.as_str(), game.status, game.confidence),
            ("epic", GameStatus::Installed, Confidence::High)
        );
        assert!(!serde_json::to_string(&report).unwrap().contains("Secret"));
    }

    #[test]
    fn leaves_out_downloads_addons_and_programs() {
        let report = scan_items(&[
            item("Half", "a", json!({ "bIsIncompleteInstall": true })),
            item("Extra map", "b", json!({ "MainGameAppName": "a" })),
            item(
                "Unreal Engine",
                "c",
                json!({ "AppCategories": ["public", "engines"] }),
            ),
            item("  ", "d", json!({})),
        ]);
        assert_eq!((titles(&report), report.is_partial), (vec![], false));
    }

    #[test]
    fn doubts_about_products_without_category() {
        let report = scan_items(&[item("Fortnite", "a", json!({ "AppCategories": [] }))]);
        assert_eq!(report.games[0].confidence, Confidence::Medium);
    }

    #[test]
    fn a_damaged_file_does_not_hide_the_rest() {
        let report = scan_items(&[
            json!("broken"),
            json!({ "DisplayName": 7 }),
            item("Alan Wake 2", "b", json!({})),
        ]);
        assert_eq!((titles(&report), report.is_partial), (vec!["Alan Wake 2"], true));
    }

    #[test]
    fn says_when_epic_is_not_installed() {
        let folder = tempfile::tempdir().unwrap();
        assert_eq!(scan(&folder.path().join("missing")).state, SourceState::NotFound);
    }
}
