//! The desktop app: the same interface as the web, plus a read-only look at the installed games.

mod commands;
mod picked_paths;
pub mod scanners;
mod updates;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let settings = app.path().app_config_dir()?.join("picked-paths.json");
            app.manage(picked_paths::PickedPaths::load(settings));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::scan_pc_sources,
            commands::pick_rom_folder,
            commands::pick_hydra_folder,
            commands::pick_playnite_export,
            commands::fetch_update_manifest,
            commands::open_release_page,
        ])
        .run(tauri::generate_context!())
        .expect("GameBox could not open its window");
}
