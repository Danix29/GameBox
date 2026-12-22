//! What the page can ask for. No command returns the content of a file: only game names.

use std::path::PathBuf;

use serde::Deserialize;
use tauri::{AppHandle, State, async_runtime};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};
use tauri_plugin_opener::open_url;

use crate::picked_paths::PickedPaths;
use crate::scanners::{ScanReport, Source, SourceReport, SourceState, epic, hydra, playnite, roms, steam};
use crate::updates;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RomFolder {
    path: PathBuf,
    platform_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScanConfig {
    steam: bool,
    epic: bool,
    hydra: bool,
    /// Only when Hydra is not in its usual place.
    hydra_folder: Option<PathBuf>,
    playnite: bool,
    playnite_export: Option<PathBuf>,
    rom_folders: Vec<RomFolder>,
}

/// Reads the chosen sources. One that fails says so and does not stop the others.
#[tauri::command]
pub async fn scan_pc_sources(
    config: ScanConfig,
    picked: State<'_, PickedPaths>,
) -> Result<ScanReport, String> {
    let is_picked = |path: &PathBuf| picked.contains(path);
    let hydra_folder = config.hydra_folder.filter(is_picked);
    let playnite_export = config.playnite_export.filter(is_picked);
    let (rom_folders, unknown): (Vec<_>, Vec<_>) = config
        .rom_folders
        .into_iter()
        .partition(|folder| is_picked(&folder.path));

    let scan = move || {
        let mut sources = Vec::new();
        if config.steam {
            sources.push(steam::scan_installed());
        }
        if config.epic {
            sources.push(epic::scan_installed());
        }
        if config.hydra {
            sources.push(hydra::scan_installed(hydra_folder.as_deref()));
        }
        if config.playnite {
            sources.push(playnite::scan_installed(playnite_export.as_deref()));
        }
        sources.extend(
            rom_folders
                .iter()
                .map(|folder| roms::scan_folder(&folder.path, &folder.platform_id)),
        );
        sources.extend(
            unknown
                .iter()
                .map(|_| SourceReport::without_games(Source::EmulatorRom, SourceState::NotFound)),
        );
        ScanReport { sources }
    };
    async_runtime::spawn_blocking(scan).await.map_err(|error| {
        log::error!("The scan stopped: {error}");
        "scan_failed".to_owned()
    })
}

type Pick = fn(FileDialogBuilder<tauri::Wry>) -> Option<FilePath>;

/// The dialog belongs to the system: the page only learns what the person accepts in it.
async fn pick(app: AppHandle, picked: &PickedPaths, title: &str, choose: Pick) -> Option<PathBuf> {
    let dialog = app.dialog().file().set_title(title);
    let answer = async_runtime::spawn_blocking(move || choose(dialog))
        .await
        .ok()
        .flatten()?;
    let path = answer.into_path().ok()?;
    picked.add(path.clone());
    Some(path)
}

#[tauri::command]
pub async fn pick_rom_folder(
    app: AppHandle,
    picked: State<'_, PickedPaths>,
) -> Result<Option<PathBuf>, String> {
    Ok(pick(
        app,
        &picked,
        "Elige una carpeta de juegos",
        FileDialogBuilder::blocking_pick_folder,
    )
    .await)
}

#[tauri::command]
pub async fn pick_hydra_folder(
    app: AppHandle,
    picked: State<'_, PickedPaths>,
) -> Result<Option<PathBuf>, String> {
    Ok(pick(
        app,
        &picked,
        "Elige la carpeta de datos de Hydra",
        FileDialogBuilder::blocking_pick_folder,
    )
    .await)
}

#[tauri::command]
pub async fn pick_playnite_export(
    app: AppHandle,
    picked: State<'_, PickedPaths>,
) -> Result<Option<PathBuf>, String> {
    let choose: Pick = |dialog| {
        dialog
            .add_filter("JSON o CSV", &["json", "csv"])
            .blocking_pick_file()
    };
    Ok(pick(app, &picked, "Elige el archivo exportado de Playnite", choose).await)
}

/// The text of `ota-manifest.json`. The page validates it before using anything from it.
#[tauri::command]
pub async fn fetch_update_manifest() -> Result<String, String> {
    match async_runtime::spawn_blocking(updates::fetch_manifest).await {
        Ok(manifest) => manifest.map_err(|error| error.code().to_owned()),
        Err(error) => {
            log::error!("The update check stopped: {error}");
            Err("unknown".to_owned())
        }
    }
}

/// Opens the browser at a fixed address, so the page cannot open any other.
#[tauri::command]
pub fn open_release_page() -> Result<(), String> {
    open_url(updates::LATEST_RELEASE_PAGE, None::<&str>).map_err(|error| {
        log::warn!("The browser did not open: {error}");
        "no_browser".to_owned()
    })
}
