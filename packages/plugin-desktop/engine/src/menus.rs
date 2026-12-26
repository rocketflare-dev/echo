//! The menu bar on macOS, and the tray icon everywhere.
use crate::shell::Shell;
use crate::{updates, windows};
use std::sync::Mutex;
use std::sync::atomic::Ordering;
#[cfg(target_os = "macos")]
use tauri::menu::{AboutMetadata, Menu, SubmenuBuilder};
use tauri::menu::{CheckMenuItem, MenuBuilder, MenuItem, MenuItemBuilder, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_autostart::ManagerExt;

fn updates_item(app: &AppHandle) -> tauri::Result<Option<MenuItem<Wry>>> {
    let on = app.state::<Shell>().config.updates;
    on.then(|| MenuItemBuilder::with_id("updates", "Check for Updates…").build(app))
        .transpose()
}

/// Without this macOS has no Copy and Paste keys either. Windows and Linux need no menu for them.
#[cfg(target_os = "macos")]
pub fn menu_bar(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let name = &app.state::<Shell>().config.name;
    let item = |id: &str, label: &str, keys: &str| {
        MenuItemBuilder::with_id(id, label)
            .accelerator(keys)
            .build(app)
    };
    let mut first = SubmenuBuilder::new(app, name).about(Some(AboutMetadata::default()));
    if let Some(updates) = updates_item(app)? {
        first = first.item(&updates);
    }
    let first = first
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let file = SubmenuBuilder::new(app, "File").close_window().build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let view = SubmenuBuilder::new(app, "View")
        .item(&item("reload", "Reload", "CmdOrCtrl+R")?)
        .separator()
        .item(&item("zoom-reset", "Actual Size", "CmdOrCtrl+0")?)
        .item(&item("zoom-in", "Zoom In", "CmdOrCtrl+=")?)
        .item(&item("zoom-out", "Zoom Out", "CmdOrCtrl+-")?)
        .separator()
        .fullscreen()
        .build()?;
    let history = SubmenuBuilder::new(app, "History")
        .item(&item("back", "Back", "CmdOrCtrl+[")?)
        .item(&item("forward", "Forward", "CmdOrCtrl+]")?)
        .build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .build()?;
    MenuBuilder::new(app)
        .items(&[&first, &file, &edit, &view, &history, &window])
        .build()
}

/// `Err` where the desktop has no tray, as some on Linux: closing the window then ends the app.
pub fn tray(app: &AppHandle) -> tauri::Result<()> {
    let name = &app.state::<Shell>().config.name;
    let starts = app.autolaunch().is_enabled().unwrap_or(false);
    let at_login =
        CheckMenuItem::with_id(app, "at-login", "Open at Login", true, starts, None::<&str>)?;
    let mut menu = MenuBuilder::new(app)
        .item(&MenuItemBuilder::with_id("open", format!("Open {name}")).build(app)?)
        .separator()
        .item(&at_login);
    if let Some(updates) = updates_item(app)? {
        menu = menu.item(&updates);
    }
    let menu = menu
        .separator()
        .item(&PredefinedMenuItem::quit(
            app,
            Some(&format!("Quit {name}")),
        )?)
        .build()?;
    let mut tray = TrayIconBuilder::new().menu(&menu).tooltip(name);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    app.manage(AtLogin(at_login));
    app.state::<Shell>().has_tray.store(true, Ordering::Relaxed);
    Ok(())
}

struct AtLogin(CheckMenuItem<Wry>);

/// How far each window is zoomed: a web view does not say.
#[derive(Default)]
pub struct Zoom(Mutex<std::collections::HashMap<String, f64>>);

pub fn chosen(app: &AppHandle, id: &str) {
    match id {
        "open" => windows::show_main(app),
        "updates" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                updates::check(&app, updates::Asked::ByPerson).await;
            });
        }
        "at-login" => {
            let launch = app.autolaunch();
            let on = launch.is_enabled().unwrap_or(false);
            if let Err(error) = if on {
                launch.disable()
            } else {
                launch.enable()
            } {
                log::error!("opening at login could not be changed: {error}");
            }
            // The tick says what is, not what was asked for.
            let _ = app
                .state::<AtLogin>()
                .0
                .set_checked(launch.is_enabled().unwrap_or(false));
        }
        id => in_window(app, id),
    }
}

fn in_window(app: &AppHandle, id: &str) {
    let front = app
        .webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false));
    let Some(window) = front else { return };
    let zoom = |by: Option<f64>| {
        let zoom = app.state::<Zoom>();
        let mut zoom = zoom.0.lock().unwrap();
        let now = zoom.entry(window.label().to_owned()).or_insert(1.0);
        *now = by.map_or(1.0, |by| (*now * by).clamp(0.5, 3.0));
        window.set_zoom(*now)
    };
    let done = match id {
        "reload" => window.eval("location.reload()"),
        "back" => window.eval("history.back()"),
        "forward" => window.eval("history.forward()"),
        "zoom-in" => zoom(Some(1.1)),
        "zoom-out" => zoom(Some(1.0 / 1.1)),
        "zoom-reset" => zoom(None),
        _ => Ok(()),
    };
    if let Err(error) = done {
        log::error!("{id} did not work: {error}");
    }
}
