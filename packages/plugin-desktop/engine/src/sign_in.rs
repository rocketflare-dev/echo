//! Signing in through the system browser: a one-time code comes back to a port on this machine, and
//! the window trades it for the session.
//!
//! The port is open only while somebody is signing in, for as long as a link in a mail lasts, and
//! asking again opens the browser at the same request. Another program on this machine could listen
//! too, but the code is worth nothing without `verifier`, which never leaves this process before the
//! window sends it to the server.
use crate::config::Config;
use crate::shell::{Screen, Shell, on_main};
use crate::{links, windows};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::timeout;
use url::Url;

const LASTS: Duration = Duration::from_secs(60 * 60);
const MAX_REQUEST: usize = 8 * 1024;
/// `src/contracts/return-link.ts` has both paths.
const RETURN_PATH: &str = "/signed-in";
pub const SIGNED_IN_PATH: &str = "/api/hooks/desktop/signed-in";

pub struct Pending {
    browser: Url,
    since: Instant,
    listening: tauri::async_runtime::JoinHandle<()>,
}

/// What the window sends to the server once it is on a page of the app's own origin.
pub struct Redeem {
    code: String,
    verifier: String,
}

pub fn random() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("this system gives no random numbers");
    URL_SAFE_NO_PAD.encode(bytes)
}

fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier))
}

/// Opens the browser, listening for its answer first.
pub async fn start(app: &AppHandle) {
    let shell = app.state::<Shell>();
    let going = {
        let pending = shell.pending.lock().unwrap();
        pending
            .as_ref()
            .filter(|p| p.since.elapsed() < LASTS)
            .map(|p| p.browser.clone())
    };
    let browser = match going {
        Some(browser) => browser,
        None => match listen(app).await {
            Ok(browser) => browser,
            Err(error) => {
                log::error!("no port to listen on: {error}");
                return windows::show_screen(app, Screen::SignedOut, Some("sign-in"));
            }
        },
    };
    // For signing in with another browser than the default one. It holds nothing secret.
    if cfg!(debug_assertions) {
        log::info!("sign in at {browser}");
    }
    let opened = tauri_plugin_opener::open_url(browser.as_str(), None::<&str>);
    if let Err(error) = &opened {
        log::error!("the browser did not open: {error}");
    }
    windows::show_screen(app, Screen::SigningIn, opened.is_err().then_some("browser"));
}

pub fn cancel(app: &AppHandle) {
    if let Some(pending) = app.state::<Shell>().pending.lock().unwrap().take() {
        pending.listening.abort();
    }
}

async fn listen(app: &AppHandle) -> std::io::Result<Url> {
    cancel(app);
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let port = listener.local_addr()?.port();
    let shell = app.state::<Shell>();
    let (verifier, state) = (random(), random());
    let mut browser = shell.config.address("/auth/native");
    browser
        .query_pairs_mut()
        .append_pair(
            "redirect_uri",
            &format!("http://127.0.0.1:{port}{RETURN_PATH}"),
        )
        .append_pair("challenge", &challenge(&verifier))
        .append_pair("state", &state);
    let handle = app.clone();
    let listening = tauri::async_runtime::spawn(async move {
        let name = handle.state::<Shell>().config.name.clone();
        let code = timeout(LASTS, wait_for_code(listener, &state, &name)).await;
        let shell = handle.state::<Shell>();
        shell.pending.lock().unwrap().take();
        match code {
            Ok(code) => {
                *shell.redeem.lock().unwrap() = Some(Redeem { code, verifier });
                on_main(&handle, |app| {
                    windows::show_main(app);
                    windows::load(app, SIGNED_IN_PATH);
                });
            }
            Err(_) => windows::show_screen(&handle, Screen::SignedOut, None),
        }
    });
    *shell.pending.lock().unwrap() = Some(Pending {
        browser: browser.clone(),
        since: Instant::now(),
        listening,
    });
    Ok(browser)
}

async fn wait_for_code(listener: TcpListener, state: &str, name: &str) -> String {
    loop {
        let Ok((stream, _)) = listener.accept().await else {
            tokio::time::sleep(Duration::from_millis(100)).await;
            continue;
        };
        // One that sends nothing must not hold up the browser for long.
        if let Ok(Some(code)) = timeout(Duration::from_secs(5), answer(stream, state, name)).await {
            return code;
        }
    }
}

async fn answer(mut stream: TcpStream, state: &str, name: &str) -> Option<String> {
    let mut request = Vec::new();
    let mut chunk = [0u8; 1024];
    while !request.windows(2).any(|w| w == b"\r\n") && request.len() < MAX_REQUEST {
        match stream.read(&mut chunk).await {
            Ok(0) | Err(_) => return None,
            Ok(read) => request.extend_from_slice(&chunk[..read]),
        }
    }
    let line = String::from_utf8_lossy(&request);
    let reply = read_return(line.lines().next().unwrap_or(""), state);
    let (status, title, body) = match &reply {
        Reply::Code(_) => (
            "200 OK",
            format!("Go back to {name}"),
            "You can close this page.",
        ),
        Reply::Stale => (
            "400 Bad Request",
            "This sign-in is not the current one".to_owned(),
            "Go back to the app and sign in from there.",
        ),
        Reply::NotFound => ("404 Not Found", "Nothing here".to_owned(), ""),
    };
    let page = page(&title, body);
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\
         Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n",
        page.len()
    );
    let _ = stream.write_all(format!("{head}{page}").as_bytes()).await;
    let _ = stream.shutdown().await;
    match reply {
        Reply::Code(code) => Some(code),
        _ => None,
    }
}

#[derive(Debug, PartialEq)]
enum Reply {
    Code(String),
    /// Another sign-in's, or a page guessing.
    Stale,
    NotFound,
}

/// Reads `GET /signed-in?code=…&state=… HTTP/1.1`.
fn read_return(line: &str, state: &str) -> Reply {
    let mut words = line.split(' ');
    let (Some("GET"), Some(target)) = (words.next(), words.next()) else {
        return Reply::NotFound;
    };
    let Ok(url) = Url::parse("http://127.0.0.1").and_then(|base| base.join(target)) else {
        return Reply::NotFound;
    };
    if target.starts_with("//") || url.path() != RETURN_PATH {
        return Reply::NotFound;
    }
    let value = |name: &str| {
        url.query_pairs()
            .find(|(key, _)| key == name)
            .map(|(_, v)| v.into_owned())
            .unwrap_or_default()
    };
    let code = value("code");
    let plain = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_';
    if value("state") == state && !code.is_empty() && code.chars().all(plain) {
        Reply::Code(code)
    } else {
        Reply::Stale
    }
}

fn page(title: &str, body: &str) -> String {
    let title = title.replace('&', "&amp;").replace('<', "&lt;");
    // The script takes the used code out of the address bar.
    format!(
        "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" \
         content=\"width=device-width\"><title>{title}</title><style>:root{{color-scheme:light dark}}\
         body{{font:1.0625rem/1.5 system-ui,sans-serif;max-width:32rem;margin:30vh auto 0;padding:0 \
         1.5rem;text-align:center}}h1{{font-size:1.5rem}}</style><h1>{title}</h1><p>{body}</p>\
         <script>history.replaceState(null,'','/')</script></html>"
    )
}

/// The window runs this on `SIGNED_IN_PATH`, so the cookie is set by the browser it will be used in,
/// and the server sees a request from its own page. A failure goes to the sign-in page, which the
/// engine takes over.
pub fn redeem_script(redeem: &Redeem, next: &str, config: &Config) -> String {
    let body = serde_json::json!({ "code": redeem.code, "verifier": redeem.verifier }).to_string();
    format!(
        "if (location.origin === {origin}) fetch('/auth/native/redeem', {{ method: 'POST', \
         headers: {{ 'Content-Type': 'application/json' }}, body: {body} }})\
         .then(function (r) {{ if (!r.ok) throw r; location.replace({next}) }})\
         .catch(function () {{ location.replace({failed}) }});",
        origin = js(&config.own_origin().ascii_serialization()),
        body = js(&body),
        next = js(&links::safe_path(next, config)),
        failed = js(&format!("/login?{}=1", links::FAILED)),
    )
}

/// Text as a JavaScript string.
pub fn js(text: &str) -> String {
    serde_json::Value::from(text).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::sample;

    #[test]
    fn a_challenge_is_the_one_in_the_standard() {
        // RFC 7636, appendix B.
        assert_eq!(
            challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        // What the server asks of a verifier, a state and a code.
        assert_eq!(random().len(), 43);
        assert_ne!(random(), random());
    }

    #[test]
    fn only_the_sign_in_that_was_started_is_answered() {
        let read = |line| read_return(line, "right");
        assert_eq!(
            read("GET /signed-in?code=ab_-9&state=right HTTP/1.1"),
            Reply::Code("ab_-9".into())
        );
        assert_eq!(
            read("GET /signed-in?code=abc&state=wrong HTTP/1.1"),
            Reply::Stale
        );
        assert_eq!(read("GET /signed-in?state=right HTTP/1.1"), Reply::Stale);
        assert_eq!(
            read("GET /signed-in?code=%3Cb%3E&state=right HTTP/1.1"),
            Reply::Stale
        );
        assert_eq!(read("GET /favicon.ico HTTP/1.1"), Reply::NotFound);
        assert_eq!(
            read("GET //x/signed-in?code=abc&state=right HTTP/1.1"),
            Reply::NotFound
        );
        assert_eq!(
            read("POST /signed-in?code=abc&state=right HTTP/1.1"),
            Reply::NotFound
        );
        assert_eq!(read(""), Reply::NotFound);
    }

    #[test]
    fn a_silent_or_wrong_visitor_does_not_end_the_wait() {
        tauri::async_runtime::block_on(async {
            let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
            let address = listener.local_addr().unwrap();
            let waiting =
                tokio::spawn(async move { wait_for_code(listener, "right", "Acme").await });
            let ask = |target: &'static str| async move {
                let mut stream = TcpStream::connect(address).await.unwrap();
                stream
                    .write_all(format!("GET {target} HTTP/1.1\r\n\r\n").as_bytes())
                    .await
                    .unwrap();
                let mut said = String::new();
                stream.read_to_string(&mut said).await.unwrap();
                said
            };
            drop(TcpStream::connect(address).await.unwrap());
            assert!(ask("/").await.starts_with("HTTP/1.1 404"));
            assert!(
                ask("/signed-in?code=abc&state=wrong")
                    .await
                    .starts_with("HTTP/1.1 400")
            );
            let good = ask("/signed-in?code=abc&state=right").await;
            assert!(good.starts_with("HTTP/1.1 200") && good.contains("Go back to Acme"));
            assert!(!good.contains("abc"));
            assert_eq!(waiting.await.unwrap(), "abc");
        });
    }

    #[test]
    fn the_window_is_told_nothing_it_could_run() {
        let redeem = Redeem {
            code: "c".into(),
            verifier: "v".into(),
        };
        let script = redeem_script(&redeem, "/a\"+alert(1)+\"", &sample());
        assert!(script.contains(r#"location.replace("/a\"+alert(1)+\"")"#));
    }
}
