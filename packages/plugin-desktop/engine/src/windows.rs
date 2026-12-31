//! The windows: the main one, which outlives being closed, and one for each page opened beside it.
use crate::links::{self, Target};
use crate::notifications::{self, Click};
use crate::shell::{Screen, Shell, on_main};
use crate::sign_in::{self, js};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use tauri::Theme;
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::window::Color;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use url::Url;

pub const MAIN: &str = "main";
/// Window event of `src/contracts/notify.ts`.
const OPEN_EVENT: &str = "rocketflare:open";

pub fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN)
}

pub fn open_browser(url: &Url) -> Result<(), tauri_plugin_opener::Error> {
    tauri_plugin_opener::open_url(url.as_str(), None::<&str>)
        .inspect_err(|error| log::error!("nothing opened {}: {error}", url.scheme()))
}

/// A window on the web app, or for `MAIN` on the bundled screens until the server has answered.
pub fn create(app: &AppHandle, label: &str, url: WebviewUrl) -> tauri::Result<WebviewWindow> {
    let config = &app.state::<Shell>().config;
    let script = include_str!("page.js")
        .replace("ORIGIN", &js(&config.own_origin().ascii_serialization()))
        .replace("SECRET", &js(&app.state::<Shell>().secret));
    let (navigating, opening) = (app.clone(), app.clone());
    let from = label.to_owned();
    let builder = WebviewWindowBuilder::new(app, label, url)
        .title(&config.name)
        .inner_size(1280.0, 860.0)
        .min_inner_size(480.0, 400.0)
        .initialization_script(script)
        // The live connection, and so notifications, go on while the window is hidden.
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        // A page takes dropped files itself.
        .disable_drag_drop_handler()
        .zoom_hotkeys_enabled(!cfg!(target_os = "macos"))
        .on_navigation(move |url| navigate(&navigating, &from, url))
        .on_new_window(move |url, _| {
            open_beside(&opening, url);
            NewWindowResponse::Deny
        })
        .on_download(|webview, event| {
            download(webview.app_handle(), event);
            true
        })
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Started {
                set_framing(&window, false);
            }
            if page.event() == PageLoadEvent::Started && links::is_screen(page.url()) {
                let colors = &window.state::<Shell>().config.colors;
                let dark = window.theme().is_ok_and(|theme| theme == Theme::Dark);
                if let Some(color) = colors.background(dark) {
                    set_title_bar(&window, color);
                }
            }
            if page.event() == PageLoadEvent::Finished
                && page.url().path() == sign_in::SIGNED_IN_PATH
            {
                redeem(&window, page.url());
            }
        });
    // The page's own colour shows through the title bar, which then needs no name in it: the web app's
    // menu says it.
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Transparent)
        .hidden_title(true);
    builder.build()
}

/// The colour behind the title bar. Windows and Linux draw theirs as the system is set.
pub fn set_title_bar(window: &WebviewWindow, color: Color) {
    #[cfg(target_os = "macos")]
    {
        let _ = window.set_background_color(Some(color));
        let in_it = window.clone();
        let _ = window.run_on_main_thread(move || dress_buttons(&in_it, is_dark(color)));
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (window, color);
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn is_dark(Color(red, green, blue, _): Color) -> bool {
    u32::from(red) * 299 + u32::from(green) * 587 + u32::from(blue) * 114 < 128_000
}

/// The window's buttons are drawn for a light or a dark bar. Only the bar is told which: the page
/// goes on following the system.
#[cfg(target_os = "macos")]
fn dress_buttons(window: &WebviewWindow, dark: bool) {
    use objc2_app_kit::{
        NSAppearance, NSAppearanceCustomization, NSAppearanceNameAqua, NSAppearanceNameDarkAqua,
        NSWindow, NSWindowButton,
    };
    let Ok(pointer) = window.ns_window() else {
        return;
    };
    // SAFETY: Tauri's own window, alive while `window` is, and this is the main thread.
    let ns_window = unsafe { &*pointer.cast::<NSWindow>() };
    let bar = ns_window
        .standardWindowButton(NSWindowButton::CloseButton)
        .and_then(|button| unsafe { button.superview() });
    let name = unsafe {
        if dark {
            NSAppearanceNameDarkAqua
        } else {
            NSAppearanceNameAqua
        }
    };
    if let Some(bar) = bar {
        bar.setAppearance(NSAppearance::appearanceNamed(name).as_deref());
    }
}

/// Whether the page in this window shows another site in a frame. A new page starts without one.
pub fn set_framing(window: &WebviewWindow, on: bool) {
    let shell = window.state::<Shell>();
    let mut framing = shell.framing.lock().unwrap();
    if on {
        framing.insert(window.label().to_owned());
    } else {
        framing.remove(window.label());
    }
}

fn navigate(app: &AppHandle, label: &str, url: &Url) -> bool {
    // A Mac does not say whether a frame or the page is going there. The page's own links to other
    // sites ask for a window, and its frame is sandboxed, so neither takes the page away.
    if app.state::<Shell>().framing.lock().unwrap().contains(label)
        && links::fits_a_frame(url, &app.state::<Shell>().config)
    {
        return true;
    }
    match links::route(url, &app.state::<Shell>().config) {
        Target::Here => true,
        Target::Browser(url) => {
            let _ = open_browser(&url);
            false
        }
        Target::Nowhere => {
            log::warn!(
                "a page asked for a {} address, which is refused",
                url.scheme()
            );
            false
        }
        Target::SignIn { next, failed } => {
            *app.state::<Shell>().next.lock().unwrap() = next;
            let label = label.to_owned();
            // After this answer: the window is still being asked.
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                on_main(&handle, move |app| {
                    if label != MAIN {
                        let _ = app.get_webview_window(&label).map(|window| window.close());
                        show_main(app);
                    }
                    show_screen(app, Screen::SignedOut, failed.then_some("sign-in"));
                });
            });
            false
        }
    }
}

/// A link that asks for a window of its own.
fn open_beside(app: &AppHandle, url: Url) {
    let shell = app.state::<Shell>();
    if !links::is_own(&url, &shell.config) {
        if let Target::Browser(url) = links::outside(&url) {
            let _ = open_browser(&url);
        }
        return;
    }
    let label = format!(
        "page-{}",
        shell.opened_windows.fetch_add(1, Ordering::Relaxed)
    );
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        on_main(&handle, move |app| {
            if let Err(error) = create(app, &label, WebviewUrl::External(url)) {
                log::error!("no window opened: {error}");
            }
        });
    });
}

fn redeem(window: &WebviewWindow, url: &Url) {
    let shell = window.state::<Shell>();
    if window.label() != MAIN || !links::is_own(url, &shell.config) {
        return;
    }
    // Opened without a sign-in under way: there is nothing here to see.
    let script = match shell.redeem.lock().unwrap().take() {
        Some(code) => sign_in::redeem_script(&code, &shell.take_next(), &shell.config),
        None => "location.replace('/')".to_owned(),
    };
    if let Err(error) = window.eval(script) {
        log::error!("signing in could not be finished: {error}");
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Leaves the bundled screens for the page that waits.
pub fn enter(app: &AppHandle) {
    on_main(app, |app| {
        let shell = app.state::<Shell>();
        shell.entered.store(true, Ordering::Relaxed);
        load(app, &shell.take_next());
    });
}

/// Loads a page of the web app in the main window. `path` has passed `links::safe_path`.
pub fn load(app: &AppHandle, path: &str) {
    let url = app.state::<Shell>().config.address(path);
    on_main(app, move |app| {
        if let Some(Err(error)) = main_window(app).map(|window| window.navigate(url)) {
            log::error!("the page did not open: {error}");
        }
    });
}

/// Shows one of the app's own screens in the main window.
pub fn show_screen(app: &AppHandle, screen: Screen, problem: Option<&'static str>) {
    *app.state::<Shell>().screen.lock().unwrap() = (screen, problem);
    on_main(app, |app| {
        app.state::<Shell>().entered.store(false, Ordering::Relaxed);
        let Some(window) = main_window(app) else {
            return;
        };
        if window.url().is_ok_and(|url| links::is_screen(&url)) {
            let _ = window.eval("window.dispatchEvent(new Event('desktop:changed'))");
            return;
        }
        let address = if cfg!(windows) {
            "http://tauri.localhost/"
        } else {
            "tauri://localhost/"
        };
        let _ = window.navigate(Url::parse(address).expect("a fixed address"));
    });
}

/// Opens a page because of a link or a notification. The page in the window goes there itself, so
/// what is being written elsewhere in it is not lost; one that does not is loaded anew.
pub fn open_path(app: &AppHandle, path: String) {
    on_main(app, move |app| {
        show_main(app);
        let shell = app.state::<Shell>();
        let Some(window) = main_window(app) else {
            return;
        };
        if !window
            .url()
            .is_ok_and(|url| links::is_own(&url, &shell.config))
        {
            // A link that starts the app may come just after its first page was chosen.
            if shell.entered.load(Ordering::Relaxed) {
                load(app, &path);
            } else {
                *shell.next.lock().unwrap() = path;
            }
            return;
        }
        let path = js(&path);
        let _ = window.eval(format!(
            "if (location.origin === {origin} && window.dispatchEvent(new CustomEvent({event}, \
             {{ detail: {path}, cancelable: true }}))) location.assign({path})",
            origin = js(&shell.config.own_origin().ascii_serialization()),
            event = js(OPEN_EVENT),
        ));
    });
}

pub fn set_badge(window: &WebviewWindow, count: u32) {
    #[cfg(not(windows))]
    let set = window.set_badge_count((count > 0).then_some(count.into()));
    #[cfg(windows)]
    let set = window.set_overlay_icon((count > 0).then(dot));
    if let Err(error) = set {
        log::info!("no badge here: {error}");
    }
}

/// Windows has no count: a dot on the taskbar icon says there is something.
#[cfg(windows)]
fn dot() -> tauri::image::Image<'static> {
    const SIZE: i32 = 32;
    let pixels = (0..SIZE * SIZE).flat_map(|i| {
        let (x, y) = (i % SIZE - SIZE / 2, i / SIZE - SIZE / 2);
        if x * x + y * y < 13 * 13 {
            [211, 47, 47, 255]
        } else {
            [0; 4]
        }
    });
    tauri::image::Image::new_owned(pixels.collect(), SIZE as u32, SIZE as u32)
}

fn download(app: &AppHandle, event: DownloadEvent<'_>) {
    let shell = app.state::<Shell>();
    match event {
        DownloadEvent::Requested { url, destination } => {
            if let Ok(folder) = app.path().download_dir() {
                let name = destination.file_name().unwrap_or("download".as_ref());
                *destination = free_name(&folder, Path::new(name));
            }
            shell
                .downloads
                .lock()
                .unwrap()
                .insert(url.into(), destination.clone());
        }
        DownloadEvent::Finished { url, path, success } => {
            let asked = shell.downloads.lock().unwrap().remove(url.as_str());
            let Some(file) = path.or(asked) else { return };
            let name = file
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            let (title, click) = if success {
                ("Downloaded", Click::File(file))
            } else {
                ("The download did not finish", Click::Page("/".into()))
            };
            notifications::show(app, &sign_in::random(), title, &name, click);
        }
        _ => {}
    }
}

/// `report.pdf`, or `report (1).pdf` when that is taken.
fn free_name(folder: &Path, name: &Path) -> PathBuf {
    let stem = name
        .file_stem()
        .unwrap_or("download".as_ref())
        .to_string_lossy();
    let extension = name
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    (0..)
        .map(|n| match n {
            0 => folder.join(format!("{stem}{extension}")),
            n => folder.join(format!("{stem} ({n}){extension}")),
        })
        .find(|path| !path.exists())
        .expect("a name that is free")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_a_dark_bar_from_a_light_one() {
        assert!(is_dark(Color(59, 40, 36, 255)));
        assert!(!is_dark(Color(245, 239, 238, 255)));
    }

    #[test]
    fn a_download_replaces_nothing() {
        let folder = std::env::temp_dir().join(sign_in::random());
        std::fs::create_dir(&folder).unwrap();
        let name = Path::new("report.pdf");
        assert_eq!(free_name(&folder, name), folder.join("report.pdf"));
        std::fs::write(folder.join("report.pdf"), "").unwrap();
        assert_eq!(free_name(&folder, name), folder.join("report (1).pdf"));
        std::fs::remove_dir_all(folder).unwrap();
    }
}
