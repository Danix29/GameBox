//! Readers of what other programs leave on the computer. They only read: no file is written,
//! locked or moved, and a program that is running never notices.

pub mod epic;
mod files;
pub mod hydra;
pub mod playnite;
pub mod roms;
mod sfo;
pub mod steam;
mod vdf;

use serde::Serialize;

/// More than any real library. Keeps the answer small if a file is damaged or hostile.
pub const MAX_GAMES: usize = 5000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    SteamLocal,
    EpicLocal,
    Hydra,
    Playnite,
    EmulatorRom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceState {
    Ok,
    NotFound,
    /// The program has its library open and does not share it. Closing it is enough.
    InUse,
    /// Playnite is here, but its library can only be read from an exported file.
    NeedsExport,
    Unreadable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum GameStatus {
    Installed,
    UnofficialLocal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Confidence {
    High,
    /// It may not be a game, or not be here. The person decides.
    Medium,
}

/// Everything that leaves the computer's side. There is deliberately no path in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedGame {
    pub platform_id: String,
    pub title: String,
    /// The title is a file name, which packages/core cleans.
    pub is_file_name: bool,
    pub steam_app_id: Option<String>,
    pub status: GameStatus,
    pub confidence: Confidence,
}

impl DetectedGame {
    fn new(platform_id: &str, title: &str, status: GameStatus) -> Self {
        Self {
            platform_id: platform_id.to_owned(),
            title: title.trim().to_owned(),
            is_file_name: false,
            steam_app_id: None,
            status,
            confidence: Confidence::High,
        }
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceReport {
    pub source: Source,
    pub state: SourceState,
    /// Something was left out, so a missing game proves nothing.
    pub is_partial: bool,
    pub games: Vec<DetectedGame>,
}

impl SourceReport {
    pub fn without_games(source: Source, state: SourceState) -> Self {
        Self {
            source,
            state,
            is_partial: false,
            games: Vec::new(),
        }
    }

    fn with_games(source: Source, mut games: Vec<DetectedGame>, is_partial: bool) -> Self {
        let is_partial = is_partial || games.len() > MAX_GAMES;
        games.truncate(MAX_GAMES);
        Self {
            source,
            state: SourceState::Ok,
            is_partial,
            games,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct ScanReport {
    pub sources: Vec<SourceReport>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speaks_the_language_of_the_page() {
        let game = DetectedGame::new("steam", " Hades ", GameStatus::UnofficialLocal);
        let report = SourceReport::with_games(Source::SteamLocal, vec![game], false);
        assert_eq!(
            serde_json::to_value(ScanReport {
                sources: vec![report]
            })
            .unwrap(),
            serde_json::json!({ "sources": [{
                "source": "steam_local",
                "state": "ok",
                "isPartial": false,
                "games": [{
                    "platformId": "steam",
                    "title": "Hades",
                    "isFileName": false,
                    "steamAppId": null,
                    "status": "unofficial_local",
                    "confidence": "high",
                }],
            }] })
        );
    }

    #[test]
    fn says_when_games_were_left_out() {
        let game = DetectedGame::new("steam", "Hades", GameStatus::Installed);
        let report = SourceReport::with_games(Source::SteamLocal, vec![game; MAX_GAMES + 1], false);
        assert_eq!((report.games.len(), report.is_partial), (MAX_GAMES, true));
    }
}
