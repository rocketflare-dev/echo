fn main() {
    // The commands the engine answers. Which window and which page may use one: `capabilities/`.
    let commands = tauri_build::AppManifest::new().commands(&["bridge", "screen", "act"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("the desktop app could not be configured");
}
