//! The desktop app of a kit app: the web app in a window of its own, and what a desktop adds around
//! it. `apps/desktop/` is the app; this is what every such app shares.
mod bridge;
mod config;
mod links;
mod menus;
mod notifications;
mod server;
mod shell;
mod sign_in;
mod updates;
mod versions;
mod windows;

use shell::Shell;
use std::sync::atomic::Ordering;
use std::time::Duration;
use tauri::{Builder, Context, Manager, WebviewUrl, WindowEvent, Wry};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_window_state::StateFlags;

const CHECK_AGAIN: Duration = Duration::from_secs(60 * 60);
/// In turns of `CHECK_AGAIN`.
const LOOK_FOR_UPDATES: u32 = 24;

pub struct App {
    context: Context<Wry>,
    builder: Builder<Wry>,
}

impl App {
    /// `context`: the app's `tauri::generate_context!()`.
    pub fn new(context: Context<Wry>) -> Self {
        // First of all: a second start only hands its link to the app that runs, and ends.
        let builder = Builder::default().plugin(tauri_plugin_single_instance::init(|app, _, _| {
            windows::show_main(app);
        }));
        Self { context, builder }
    }

    /// Adds to the app: a Tauri plugin, a state of its own. The engine sets the commands, the menu
    /// and what happens at the start.
    pub fn with(mut self, add: impl FnOnce(Builder<Wry>) -> Builder<Wry>) -> Self {
        self.builder = add(self.builder);
        self
    }

    pub fn run(self) {
        let config = config::Config::read(&self.context.config().plugins.0);
        let app = self
            .builder
            .manage(Shell::new(config))
            .manage(menus::Zoom::default())
            .plugin(
                tauri_plugin_log::Builder::new()
                    .level(log::LevelFilter::Info)
                    .build(),
            )
            .plugin(tauri_plugin_deep_link::init())
            .plugin(tauri_plugin_dialog::init())
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_autostart::init(
                MacosLauncher::LaunchAgent,
                None,
            ))
            .plugin(
                tauri_plugin_window_state::Builder::new()
                    .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                    .with_filter(|label| label == windows::MAIN)
                    .build(),
            )
            .invoke_handler(tauri::generate_handler![
                bridge::bridge,
                shell::screen,
                shell::act
            ])
            .on_menu_event(|app, event| menus::chosen(app, event.id().as_ref()))
            .on_window_event(|window, event| {
                let shell = window.state::<Shell>();
                if let WindowEvent::CloseRequested { api, .. } = event
                    && window.label() == windows::MAIN
                    && shell.has_tray.load(Ordering::Relaxed)
                {
                    api.prevent_close();
                    let _ = window.hide();
                }
            })
            .setup(|app| Ok(set_up(app.handle())?))
            .build(self.context)
            .expect("the desktop app did not start");
        app.run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } = _event
            {
                windows::show_main(_app);
            }
        });
    }
}

fn set_up(app: &tauri::AppHandle) -> tauri::Result<()> {
    notifications::prepare(app);
    #[cfg(target_os = "macos")]
    app.set_menu(menus::menu_bar(app)?)?;
    if let Err(error) = menus::tray(app) {
        log::warn!("no tray icon here: {error}");
    }

    let links = app.deep_link();
    // An installer does this; a development build has had none. macOS allows it to neither.
    #[cfg(all(debug_assertions, not(target_os = "macos")))]
    if let Err(error) = links.register_all() {
        log::warn!("links do not open this build: {error}");
    }
    if let Ok(Some(urls)) = links.get_current()
        && let Some(url) = urls.first()
    {
        let shell = app.state::<Shell>();
        *shell.next.lock().unwrap() = links::opened_by(url.as_str(), &shell.config);
    }
    let handle = app.clone();
    links.on_open_url(move |event| {
        if let Some(url) = event.urls().first() {
            let path = links::opened_by(url.as_str(), &handle.state::<Shell>().config);
            windows::open_path(&handle, path);
        }
    });

    windows::create(app, windows::MAIN, WebviewUrl::App("index.html".into()))?;
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        server::enter(&handle).await;
        loop {
            updates::check(&handle, updates::Asked::ByItself).await;
            for _ in 0..LOOK_FOR_UPDATES {
                tokio::time::sleep(CHECK_AGAIN).await;
                server::check_again(&handle).await;
            }
        }
    });
    Ok(())
}
