/// Commands listed here need a permission in capabilities/main.json. Anything else is refused.
const COMMANDS: &[&str] = &[
    "scan_pc_sources",
    "pick_rom_folder",
    "pick_hydra_folder",
    "pick_playnite_export",
    "fetch_update_manifest",
    "open_release_page",
];

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("the Tauri configuration is not valid");
}
