//! The desktop app: the same interface as the web, plus a read-only look at the installed games.

mod commands;
mod ota_signature;
mod picked_paths;
pub mod scanners;
mod updates;

use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::{App, Manager, Url};
use tauri_plugin_opener::open_url;

type Failure = Box<dyn std::error::Error>;

/// The window only shows GameBox. A link to another site opens in the browser of the person,
/// where none of the commands of this app exist.
fn open_main_window(app: &App) -> Result<(), Failure> {
    let config = app
        .config()
        .app
        .windows
        .first()
        .ok_or("tauri.conf.json has no window")?;
    WebviewWindowBuilder::from_config(app, config)?
        .on_navigation(is_own_page)
        .on_new_window(|url, _| {
            if url.scheme() == "https"
                && let Err(error) = open_url(url.as_str(), None::<&str>)
            {
                log::warn!("The browser did not open: {error}");
            }
            NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}

fn is_own_page(url: &Url) -> bool {
    let is_dev_server = cfg!(debug_assertions) && url.host_str() == Some("localhost");
    // Windows serves the interface from the first address and Linux from the second.
    url.host_str() == Some("tauri.localhost") || url.scheme() == "tauri" || is_dev_server
}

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
            open_main_window(app)
        })
        .invoke_handler(tauri::generate_handler![
            commands::scan_pc_sources,
            commands::pick_rom_folder,
            commands::pick_hydra_folder,
            commands::pick_playnite_export,
            commands::fetch_update_manifest,
        ])
        .run(tauri::generate_context!())
        .expect("GameBox could not open its window");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stays_in_its_own_pages() {
        for url in [
            "https://tauri.localhost/",
            "https://tauri.localhost/index.html#/perfil",
            "tauri://localhost",
        ] {
            assert!(is_own_page(&Url::parse(url).unwrap()), "{url}");
        }
        for url in [
            "https://example.com/",
            "https://tauri.localhost.example.com/",
            "file:///C:/x",
            "data:text/html,x",
        ] {
            assert!(!is_own_page(&Url::parse(url).unwrap()), "{url}");
        }
    }
}
