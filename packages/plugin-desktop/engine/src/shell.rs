//! What the engine knows while it runs, and what the bundled screens ask of it.
use crate::config::Config;
use crate::{server, sign_in, updates, windows};
use serde::Serialize;
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU32};
use tauri::{AppHandle, Manager, State};

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Screen {
    Loading,
    SignedOut,
    SigningIn,
    Offline,
    ServerError,
    UpdateRequired,
    ServerBehind,
}

pub struct Shell {
    pub config: Config,
    /// Known to the script in our own pages only.
    pub secret: String,
    pub screen: Mutex<(Screen, Option<&'static str>)>,
    /// The path to open once somebody is signed in or the server answers.
    pub next: Mutex<String>,
    /// The web app is being loaded or shown, so nothing will ask for `next` again.
    pub entered: AtomicBool,
    pub pending: Mutex<Option<sign_in::Pending>>,
    pub redeem: Mutex<Option<sign_in::Redeem>>,
    pub taken: Mutex<VecDeque<String>>,
    /// The windows whose page shows another site in a frame now.
    pub framing: Mutex<HashSet<String>>,
    /// Where each download under way is written: macOS does not say at the end.
    pub downloads: Mutex<HashMap<String, PathBuf>>,
    pub opened_windows: AtomicU32,
    /// With a tray icon, closing the window leaves the app running.
    pub has_tray: AtomicBool,
    pub updating: AtomicBool,
}

impl Shell {
    pub fn new(config: Config) -> Self {
        Self {
            config,
            secret: sign_in::random(),
            screen: Mutex::new((Screen::Loading, None)),
            next: Mutex::new("/".into()),
            entered: AtomicBool::new(false),
            pending: Mutex::default(),
            redeem: Mutex::default(),
            taken: Mutex::default(),
            framing: Mutex::default(),
            downloads: Mutex::default(),
            opened_windows: AtomicU32::new(0),
            has_tray: AtomicBool::new(false),
            updating: AtomicBool::new(false),
        }
    }

    /// The path that waits to be opened, once.
    pub fn take_next(&self) -> String {
        std::mem::replace(&mut self.next.lock().unwrap(), "/".into())
    }
}

/// Runs `work` where windows may be touched. Never from a lock that `work` takes.
pub fn on_main(app: &AppHandle, work: impl FnOnce(&AppHandle) + Send + 'static) {
    let handle = app.clone();
    if let Err(error) = app.run_on_main_thread(move || work(&handle)) {
        log::error!("the app is closing: {error}");
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenState {
    screen: Screen,
    problem: Option<&'static str>,
    name: String,
    colors: crate::config::Colors,
    can_update: bool,
    can_download: bool,
}

/// What the bundled page draws.
#[tauri::command]
pub fn screen(shell: State<'_, Shell>) -> ScreenState {
    let (screen, problem) = *shell.screen.lock().unwrap();
    let config = &shell.config;
    ScreenState {
        screen,
        problem,
        name: config.name.clone(),
        colors: config.colors.clone(),
        can_update: config.updates,
        can_download: config.download_url.is_some(),
    }
}

/// A button of the bundled page.
#[tauri::command]
pub async fn act(app: AppHandle, act: String) {
    match act.as_str() {
        "sign-in" => sign_in::start(&app).await,
        "cancel" => {
            sign_in::cancel(&app);
            windows::show_screen(&app, Screen::SignedOut, None);
        }
        "retry" => server::enter(&app).await,
        "update" => updates::check(&app, updates::Asked::ByPerson).await,
        "download" => {
            if let Some(url) = &app.state::<Shell>().config.download_url {
                let _ = windows::open_browser(url);
            }
        }
        _ => log::warn!("the screens ask for {act}, which is nothing"),
    }
}
