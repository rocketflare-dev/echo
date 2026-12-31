//! What a page of the app may ask of the window it is in. The messages are those of
//! `src/contracts/bridge.ts`, the same as the phone app's, and the desktop's own `notify`,
//! `titleBar` and `frame` (`src/contracts/{notify,title-bar,frame}.ts`).
//!
//! The capability lets only the app's origin send one. The secret is for what that leaves open: Tauri
//! cannot tell a frame from its page on every system, and only the script in the page has the secret.
use crate::shell::Shell;
use crate::{links, notifications, windows};
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::window::Color;
use tauri::{Manager, State, WebviewWindow};
use url::Url;

const VERSION: u64 = 1;
const MAX_MESSAGE: usize = 16_384;
/// Calls already taken, so that one delivered twice acts once.
const REMEMBERED: usize = 100;
/// `share` is not one: a page then offers its own way, such as copying the link.
const CALLS: [&str; 5] = ["openExternal", "badge", "notify", "titleBar", "frame"];

#[derive(Deserialize)]
struct Request {
    v: u64,
    id: String,
    call: String,
    #[serde(default)]
    args: Value,
}

#[derive(Debug, PartialEq)]
pub enum Call {
    OpenExternal(Url),
    Badge(u32),
    Notify {
        id: String,
        title: String,
        body: String,
        path: String,
    },
    TitleBar(Color),
    Frame(bool),
    Capabilities,
}

type Refusal = &'static str;

/// `Err` is a message that gets no answer at all.
#[tauri::command]
pub fn bridge(
    window: WebviewWindow,
    shell: State<'_, Shell>,
    message: String,
    secret: String,
) -> Result<String, ()> {
    let ours = window
        .url()
        .is_ok_and(|url| links::is_own(&url, &shell.config));
    if !ours || secret != shell.secret || message.len() > MAX_MESSAGE {
        return Err(());
    }
    let request: Request = serde_json::from_str(&message).map_err(|_| ())?;
    if request.id.is_empty() || request.id.len() > 64 {
        return Err(());
    }
    {
        let mut taken = shell.taken.lock().unwrap();
        if taken.contains(&request.id) {
            return Err(());
        }
        taken.push_back(request.id.clone());
        if taken.len() > REMEMBERED {
            taken.pop_front();
        }
    }
    let result = if request.v != VERSION {
        json!({ "ok": false, "why": "unavailable" })
    } else {
        match read(&request.call, &request.args).and_then(|call| perform(&window, &shell, call)) {
            Ok(Value::Null) => json!({ "ok": true }),
            Ok(value) => json!({ "ok": true, "value": value }),
            Err(why) => json!({ "ok": false, "why": why }),
        }
    };
    Ok(json!({ "v": VERSION, "id": request.id, "result": result }).to_string())
}

fn read(call: &str, args: &Value) -> Result<Call, Refusal> {
    let text = |name: &str, max: usize| {
        args[name]
            .as_str()
            .filter(|text| text.chars().count() <= max)
            .ok_or("invalid")
    };
    match call {
        "capabilities" => Ok(Call::Capabilities),
        "openExternal" => match Url::parse(text("url", 2000)?).as_ref().map(links::outside) {
            Ok(links::Target::Browser(url)) => Ok(Call::OpenExternal(url)),
            _ => Err("invalid"),
        },
        "badge" => {
            let count = args["count"].as_u64().ok_or("invalid")?;
            Ok(Call::Badge(count.min(u32::MAX.into()) as u32))
        }
        "notify" => {
            let (id, title) = (text("id", 64)?, text("title", 200)?);
            if id.is_empty() || title.is_empty() {
                return Err("invalid");
            }
            let body = if args["body"].is_null() {
                ""
            } else {
                text("body", 500)?
            };
            Ok(Call::Notify {
                id: id.to_owned(),
                title: title.to_owned(),
                body: body.to_owned(),
                path: text("path", 2000)?.to_owned(),
            })
        }
        "titleBar" => text("color", 7)?
            .parse()
            .map(Call::TitleBar)
            .map_err(|_| "invalid"),
        "frame" => args["on"].as_bool().map(Call::Frame).ok_or("invalid"),
        _ => Err("unavailable"),
    }
}

fn perform(window: &WebviewWindow, shell: &Shell, call: Call) -> Result<Value, Refusal> {
    let app = window.app_handle();
    let main = window.label() == windows::MAIN;
    let in_front = window.is_focused().unwrap_or(false);
    match call {
        Call::Capabilities => return Ok(json!({ "shell": "desktop", "calls": CALLS })),
        // A page behind others opens nothing: nobody asked it to.
        Call::OpenExternal(_) if !in_front => return Err("refused"),
        Call::OpenExternal(url) => windows::open_browser(&url).map_err(|_| "failed")?,
        // Each window has the same page in it: one speaks for all.
        Call::Badge(_) | Call::Notify { .. } if !main => return Err("refused"),
        Call::TitleBar(color) => windows::set_title_bar(window, color),
        Call::Frame(on) => windows::set_framing(window, on),
        Call::Badge(count) => windows::set_badge(window, count),
        // The page in front shows it already.
        Call::Notify { .. } if in_front => {}
        Call::Notify {
            id,
            title,
            body,
            path,
        } => {
            let path = links::safe_path(&path, &shell.config);
            notifications::show(app, &id, &title, &body, notifications::Click::Page(path));
        }
    }
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_the_contract_says() {
        let url = Url::parse("https://a.test/").unwrap();
        assert_eq!(
            read("openExternal", &json!({ "url": "https://a.test" })),
            Ok(Call::OpenExternal(url))
        );
        assert_eq!(read("badge", &json!({ "count": 4 })), Ok(Call::Badge(4)));
        assert_eq!(
            read("titleBar", &json!({ "color": "#3b2824" })),
            Ok(Call::TitleBar(Color(59, 40, 36, 255)))
        );
        assert_eq!(read("frame", &json!({ "on": true })), Ok(Call::Frame(true)));
        assert_eq!(read("capabilities", &json!({})), Ok(Call::Capabilities));
        let notify = json!({ "id": "1", "title": "Hi", "path": "/x" });
        let expected = Call::Notify {
            id: "1".into(),
            title: "Hi".into(),
            body: "".into(),
            path: "/x".into(),
        };
        assert_eq!(read("notify", &notify), Ok(expected));
    }

    #[test]
    fn refuses_the_rest() {
        for url in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "acme://x",
            "/relative",
            "",
        ] {
            assert_eq!(
                read("openExternal", &json!({ "url": url })),
                Err("invalid"),
                "{url}"
            );
        }
        assert_eq!(read("frame", &json!({ "on": "yes" })), Err("invalid"));
        assert_eq!(read("badge", &json!({ "count": -1 })), Err("invalid"));
        assert_eq!(read("badge", &json!({ "count": "4" })), Err("invalid"));
        assert_eq!(
            read(
                "notify",
                &json!({ "id": "1", "title": "x".repeat(201), "path": "/" })
            ),
            Err("invalid")
        );
        assert_eq!(
            read("titleBar", &json!({ "color": "url(x)" })),
            Err("invalid")
        );
        assert_eq!(read("share", &json!({ "text": "x" })), Err("unavailable"));
        assert_eq!(read("shell", &json!({})), Err("unavailable"));
    }
}
