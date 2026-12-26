//! System notifications that do something when clicked, which Tauri's own plugin does on phones only.
use crate::shell::Shell;
use crate::{links, windows};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Clone, Debug, PartialEq)]
pub enum Click {
    /// A page of the web app.
    Page(String),
    /// A downloaded file, shown in its folder.
    File(PathBuf),
}

fn clicked(app: &AppHandle, click: Click) {
    match click {
        Click::Page(path) => {
            let path = links::safe_path(&path, &app.state::<Shell>().config);
            windows::open_path(app, path);
        }
        Click::File(file) => {
            if let Err(error) = tauri_plugin_opener::reveal_item_in_dir(file) {
                log::error!("the file is not shown: {error}");
            }
        }
    }
}

/// `id`: a second one with the same id takes the first one's place, where the system can.
pub fn show(app: &AppHandle, id: &str, title: &str, body: &str, click: Click) {
    system::show(app, id, title, body, click);
}

/// Before the first notification, and early, so that a click that started the app is heard.
pub fn prepare(app: &AppHandle) {
    system::prepare(app);
}

#[cfg(target_os = "macos")]
mod system {
    use super::{Click, clicked};
    use block2::{DynBlock, RcBlock};
    use objc2::rc::Retained;
    use objc2::runtime::{Bool, ProtocolObject};
    use objc2::{AnyThread, define_class, msg_send};
    use objc2_foundation::{NSBundle, NSError, NSObject, NSObjectProtocol, NSString};
    use objc2_user_notifications::{
        UNAuthorizationOptions, UNMutableNotificationContent, UNNotification,
        UNNotificationPresentationOptions, UNNotificationRequest, UNNotificationResponse,
        UNUserNotificationCenter, UNUserNotificationCenterDelegate,
    };
    use std::sync::OnceLock;
    use tauri::AppHandle;

    static APP: OnceLock<AppHandle> = OnceLock::new();

    define_class!(
        #[unsafe(super(NSObject))]
        #[name = "DesktopEngineNotifications"]
        struct Delegate;

        unsafe impl NSObjectProtocol for Delegate {}

        unsafe impl UNUserNotificationCenterDelegate for Delegate {
            #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
            fn received(
                &self,
                _center: &UNUserNotificationCenter,
                response: &UNNotificationResponse,
                done: &DynBlock<dyn Fn()>,
            ) {
                let id = response.notification().request().identifier().to_string();
                if let (Some(app), Some(click)) = (APP.get(), read(&id)) {
                    clicked(app, click);
                }
                done.call(());
            }

            #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
            fn present(
                &self,
                _center: &UNUserNotificationCenter,
                _notification: &UNNotification,
                done: &DynBlock<dyn Fn(UNNotificationPresentationOptions)>,
            ) {
                done.call((UNNotificationPresentationOptions::Banner
                    | UNNotificationPresentationOptions::List,));
            }
        }
    );

    /// What a click does is written in the notification's own id, so one from before the app was
    /// started again still works.
    fn write(id: &str, click: &Click) -> String {
        match click {
            Click::Page(path) => format!("{id}\npage\n{path}"),
            Click::File(file) => format!("{id}\nfile\n{}", file.display()),
        }
    }

    fn read(id: &str) -> Option<Click> {
        let mut parts = id.splitn(3, '\n').skip(1);
        match (parts.next()?, parts.next()?) {
            ("page", path) => Some(Click::Page(path.to_owned())),
            ("file", file) => Some(Click::File(file.into())),
            _ => None,
        }
    }

    /// macOS stops a program that asks for this outside an app bundle, as `tauri dev` runs.
    fn center() -> Option<Retained<UNUserNotificationCenter>> {
        NSBundle::mainBundle().bundleIdentifier()?;
        Some(UNUserNotificationCenter::currentNotificationCenter())
    }

    pub fn prepare(app: &AppHandle) {
        let _ = APP.set(app.clone());
        let Some(center) = center() else {
            return log::info!("no notifications: this is not a built app");
        };
        let delegate: Retained<Delegate> = unsafe { msg_send![Delegate::alloc(), init] };
        center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        // The centre holds it weakly, and it is needed for as long as the app runs.
        std::mem::forget(delegate);
    }

    pub fn show(_app: &AppHandle, id: &str, title: &str, body: &str, click: Click) {
        let Some(center) = center() else { return };
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(title));
        content.setBody(&NSString::from_str(body));
        let id = NSString::from_str(&write(id, &click));
        let request =
            UNNotificationRequest::requestWithIdentifier_content_trigger(&id, &content, None);
        // macOS asks the person the first time, and answers from then on by itself.
        let sender = center.clone();
        let allowed = RcBlock::new(move |allowed: Bool, error: *mut NSError| {
            if allowed.as_bool() {
                sender.addNotificationRequest_withCompletionHandler(&request, None);
            } else {
                let why = unsafe { error.as_ref() }.map(|error| error.localizedDescription());
                log::warn!("macOS does not let this app show notifications: {why:?}");
            }
        });
        center.requestAuthorizationWithOptions_completionHandler(
            UNAuthorizationOptions::Alert | UNAuthorizationOptions::Badge,
            &allowed,
        );
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn a_click_survives_in_the_id() {
            for click in [
                Click::Page("/chat/7?a=b".into()),
                Click::File("/a b/c.pdf".into()),
            ] {
                assert_eq!(read(&write("id", &click)), Some(click));
            }
            assert_eq!(read("id"), None);
        }
    }
}

#[cfg(target_os = "linux")]
mod system {
    use super::{Click, clicked};
    use tauri::{AppHandle, Manager};

    pub fn prepare(_app: &AppHandle) {}

    pub fn show(app: &AppHandle, _id: &str, title: &str, body: &str, click: Click) {
        let app = app.clone();
        let mut notification = notify_rust::Notification::new();
        notification
            .appname(&app.state::<crate::shell::Shell>().config.name)
            .summary(title)
            .body(&body.replace('&', "&amp;").replace('<', "&lt;"))
            .action("default", "Open");
        // Waits for the click, so not on a thread anything else needs.
        std::thread::spawn(move || match notification.show() {
            Ok(shown) => shown.wait_for_action(|action| {
                if action == "default" {
                    clicked(&app, click);
                }
            }),
            Err(error) => log::info!("no notification: {error}"),
        });
    }
}

#[cfg(windows)]
mod system {
    use super::{Click, clicked};
    use tauri::AppHandle;
    use tauri_winrt_notification::Toast;

    pub fn prepare(_app: &AppHandle) {}

    /// Windows shows one for an installed app only.
    pub fn show(app: &AppHandle, _id: &str, title: &str, body: &str, click: Click) {
        let handle = app.clone();
        let shown = Toast::new(&app.config().identifier)
            .title(title)
            .text1(body)
            .on_activated(move |_| {
                clicked(&handle, click.clone());
                Ok(())
            })
            .show();
        if let Err(error) = shown {
            log::info!("no notification: {error}");
        }
    }
}
