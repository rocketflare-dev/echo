//! A newer version of the app: found by itself, installed when the person says so.
use crate::shell::{Screen, Shell};
use crate::windows;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Clone, Copy, PartialEq)]
pub enum Asked {
    ByPerson,
    ByItself,
}

pub async fn check(app: &AppHandle, asked: Asked) {
    let shell = app.state::<Shell>();
    // The screen that says so offers the update itself.
    if asked == Asked::ByItself && must_update(app) {
        return;
    }
    if !shell.config.updates || shell.updating.swap(true, Ordering::Relaxed) {
        return;
    }
    let found = match app.updater() {
        Ok(updater) => updater.check().await,
        Err(error) => Err(error),
    };
    match found {
        Ok(Some(update)) => offer(app, update).await,
        Ok(None) if asked == Asked::ByPerson => {
            tell(
                app,
                format!("You have the newest version of {}.", shell.config.name),
            );
        }
        Ok(None) => {}
        Err(error) => {
            log::warn!("updates cannot be checked: {error}");
            if asked == Asked::ByPerson {
                failed(app, "Updates could not be checked. Try again later.");
            }
        }
    }
    shell.updating.store(false, Ordering::Relaxed);
}

fn must_update(app: &AppHandle) -> bool {
    app.state::<Shell>().screen.lock().unwrap().0 == Screen::UpdateRequired
}

async fn offer(app: &AppHandle, update: Update) {
    let name = &app.state::<Shell>().config.name;
    // The screen that asked said it already.
    if !must_update(app) {
        let (answer, answered) = tokio::sync::oneshot::channel();
        app.dialog()
            .message(format!(
                "Version {} is ready. {name} closes and opens again.",
                update.version
            ))
            .title(format!("Update {name}"))
            .buttons(MessageDialogButtons::OkCancelCustom(
                "Install".into(),
                "Later".into(),
            ))
            .show(move |yes| _ = answer.send(yes));
        if !answered.await.unwrap_or(false) {
            return;
        }
    }
    match update.download_and_install(|_, _| {}, || {}).await {
        Ok(()) => app.restart(),
        Err(error) => {
            log::error!("the update was not installed: {error}");
            failed(app, "The update could not be installed. Try again later.");
        }
    }
}

fn failed(app: &AppHandle, words: &str) {
    if must_update(app) {
        windows::show_screen(app, Screen::UpdateRequired, Some("update"));
    } else {
        tell(app, words.to_owned());
    }
}

fn tell(app: &AppHandle, words: String) {
    app.dialog()
        .message(words)
        .title(&app.state::<Shell>().config.name)
        .show(|_| {});
}
