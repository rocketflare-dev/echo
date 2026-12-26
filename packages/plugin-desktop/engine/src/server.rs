//! Whether the server answers, and whether it still takes this app.
use crate::shell::{Screen, Shell};
use crate::versions::{Compat, Verdict, verdict};
use crate::windows;
use std::time::Duration;
use tauri::{AppHandle, Manager};

enum Answer {
    Fine,
    Stop(Screen),
    /// No connection, or no answer that means anything.
    Silent(Screen),
}

async fn ask(app: &AppHandle) -> Answer {
    let config = &app.state::<Shell>().config;
    let request = reqwest::Client::new()
        .get(config.address("/api/hooks/desktop/compat"))
        .header("x-desktop-api", &config.client_api)
        .header("Cache-Control", "no-cache")
        .timeout(Duration::from_secs(10));
    let response = match request.send().await {
        Ok(response) => response,
        Err(error) => {
            log::info!("no answer from the server: {error}");
            return Answer::Silent(Screen::Offline);
        }
    };
    if response.status().is_server_error() {
        return Answer::Silent(Screen::ServerError);
    }
    // A server without this route, or with another answer, stops nobody.
    let Ok(compat) = response.json::<Compat>().await else {
        return Answer::Fine;
    };
    match verdict(&config.client_api, &compat) {
        Verdict::Fine => Answer::Fine,
        Verdict::Required => Answer::Stop(Screen::UpdateRequired),
        Verdict::ServerBehind => Answer::Stop(Screen::ServerBehind),
    }
}

/// Opens the web app, or the screen that says why not.
pub async fn enter(app: &AppHandle) {
    match ask(app).await {
        Answer::Fine => {
            windows::enter(app);
        }
        Answer::Stop(screen) | Answer::Silent(screen) => windows::show_screen(app, screen, None),
    }
}

/// While the app runs: only a server that says no interrupts. Being offline is the page's to show.
pub async fn check_again(app: &AppHandle) {
    if let Answer::Stop(screen) = ask(app).await {
        windows::show_screen(app, screen, None);
    }
}
