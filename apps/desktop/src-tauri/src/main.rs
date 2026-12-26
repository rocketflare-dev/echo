// A release build on Windows opens no console beside the window.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Add plugins and commands of your own with `.with(|builder| builder.plugin(…))`.
    desktop_engine::App::new(tauri::generate_context!()).run();
}
