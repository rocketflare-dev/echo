//! Where an address goes: this window, another window, the system browser, or nowhere.
use crate::config::Config;
use url::Url;

/// Text in a page may come from anyone, so a link never opens another program by its own scheme.
const OUTSIDE: [&str; 5] = ["http", "https", "mailto", "tel", "sms"];

#[derive(Debug, PartialEq)]
pub enum Target {
    /// Stays in the window it is in.
    Here,
    /// The web app wants somebody to sign in, and then this path.
    SignIn {
        next: String,
        failed: bool,
    },
    Browser(Url),
    Nowhere,
}

/// Marks a redeem that failed, in the address of the sign-in page.
pub const FAILED: &str = "desktop-failed";

/// The screens the app brings itself, at the address each system gives them.
pub fn is_screen(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => cfg!(windows) && url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

/// Compares origins, never prefixes: `https://app.example.com.evil.test` starts with ours.
pub fn is_own(url: &Url, config: &Config) -> bool {
    url.origin() == config.own_origin()
}

pub fn route(url: &Url, config: &Config) -> Target {
    if is_screen(url) || url.scheme() == "about" {
        return Target::Here;
    }
    // A page's own data, such as a document it made: it carries the origin that made it.
    if url.scheme() == "blob" && url.origin() == config.own_origin() {
        return Target::Here;
    }
    if is_own(url, config) {
        if url.path().trim_end_matches('/') != "/login" {
            return Target::Here;
        }
        let value = |name| {
            url.query_pairs()
                .find(|(key, _)| key == name)
                .map(|(_, v)| v)
        };
        return Target::SignIn {
            next: safe_path(&value("returnUrl").unwrap_or_default(), config),
            failed: value(FAILED).is_some(),
        };
    }
    if config
        .frames
        .iter()
        .any(|frame| frame.origin() == url.origin())
    {
        return Target::Here;
    }
    outside(url)
}

/// What a frame of another site may show, itself or in frames of its own. Never the app's own address:
/// `route` answers those, sign-in included.
pub fn fits_a_frame(url: &Url, config: &Config) -> bool {
    matches!(url.scheme(), "http" | "https" | "blob") && !is_own(url, config)
}

/// For an address that must not open in the app, one of the app's own included.
pub fn outside(url: &Url) -> Target {
    if OUTSIDE.contains(&url.scheme()) {
        Target::Browser(url.clone())
    } else {
        Target::Nowhere
    }
}

/// A path from outside the web app, or `/` when it would leave the origin.
pub fn safe_path(path: &str, config: &Config) -> String {
    let odd = path.chars().any(|c| c.is_control() || c == '\\');
    let stays = path.starts_with('/')
        && !path.starts_with("//")
        && !odd
        && config
            .origin
            .join(path)
            .is_ok_and(|url| is_own(&url, config));
    if stays {
        path.to_owned()
    } else {
        "/".to_owned()
    }
}

/// The page for a link that opened the app, `acme://documents/7` or `acme:t/7`. Anyone can send one,
/// so it names a page and nothing else.
pub fn opened_by(link: &str, config: &Config) -> String {
    let Some((scheme, rest)) = link.split_once(':') else {
        return "/".into();
    };
    if !scheme.eq_ignore_ascii_case(&config.scheme) {
        return "/".into();
    }
    let path = safe_path(&format!("/{}", rest.trim_start_matches('/')), config);
    let (page, query, hash) = split(&path);
    for (from, to) in &config.app_links {
        if let Some(target) = fill(from, to, page) {
            return safe_path(&with_query(&target, query, hash), config);
        }
    }
    path
}

/// A path's three parts, the query without its `?` and the hash without its `#`.
fn split(path: &str) -> (&str, &str, &str) {
    let (rest, hash) = path.split_once('#').unwrap_or((path, ""));
    let (page, query) = rest.split_once('?').unwrap_or((rest, ""));
    (page, query, hash)
}

/// `to` with the names in `from` given what `page` has in their place; `None` when it does not fit.
fn fill(from: &str, to: &str, page: &str) -> Option<String> {
    let names: Vec<_> = from.trim_end_matches('/').split('/').collect();
    let parts: Vec<_> = page.trim_end_matches('/').split('/').collect();
    if names.len() != parts.len() {
        return None;
    }
    let mut values = Vec::new();
    for (name, part) in names.iter().zip(&parts) {
        match name.strip_prefix(':') {
            Some(name) if !part.is_empty() => values.push((name, *part)),
            None if name == part => {}
            _ => return None,
        }
    }
    let (page, query) = to.split_once('?').unwrap_or((to, ""));
    let named = |piece: &str, in_query: bool| match piece.strip_prefix(':') {
        Some(name) => match values.iter().find(|(known, _)| *known == name) {
            // Plain characters in a path, but they would add to a query or change it.
            Some((_, value)) if in_query => value.replace('&', "%26").replace('+', "%2B"),
            Some((_, value)) => (*value).to_owned(),
            None => piece.to_owned(),
        },
        None => piece.to_owned(),
    };
    let mut target = page
        .split('/')
        .map(|p| named(p, false))
        .collect::<Vec<_>>()
        .join("/");
    if !query.is_empty() {
        let pairs = query.split('&').map(|pair| match pair.split_once('=') {
            Some((key, value)) => format!("{key}={}", named(value, true)),
            None => pair.to_owned(),
        });
        target = format!("{target}?{}", pairs.collect::<Vec<_>>().join("&"));
    }
    Some(target)
}

/// Adds a link's query to a target. What the target says itself, the link cannot change.
fn with_query(target: &str, query: &str, hash: &str) -> String {
    let (page, own, _) = split(target);
    let key = |pair: &str| {
        url::form_urlencoded::parse(pair.as_bytes())
            .next()
            .map(|(key, _)| key.into_owned())
    };
    let taken: Vec<_> = own.split('&').filter_map(key).collect();
    let added = query
        .split('&')
        .filter(|pair| key(pair).is_some_and(|k| !taken.contains(&k)));
    let all: Vec<_> = own
        .split('&')
        .chain(added)
        .filter(|pair| !pair.is_empty())
        .collect();
    let query = if all.is_empty() {
        String::new()
    } else {
        format!("?{}", all.join("&"))
    };
    let hash = if hash.is_empty() {
        String::new()
    } else {
        format!("#{hash}")
    };
    format!("{page}{query}{hash}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::sample;

    fn to(url: &str) -> Target {
        route(&Url::parse(url).unwrap(), &sample())
    }
    fn browser(url: &str) -> Target {
        Target::Browser(Url::parse(url).unwrap())
    }

    #[test]
    fn a_page_of_the_app_stays() {
        assert_eq!(to("https://app.acme.test/documents?x=1"), Target::Here);
        assert_eq!(to("about:blank"), Target::Here);
        assert_eq!(to("blob:https://app.acme.test/3f2a"), Target::Here);
        assert_eq!(to("https://pay.test/frame"), Target::Here);
    }

    #[test]
    fn a_look_alike_goes_to_the_browser() {
        for url in [
            "https://app.acme.test.evil.test/",
            "http://app.acme.test/",
            "https://app.acme.test:8443/",
            "https://app.acme.test@evil.test/",
            "https://evil.test/login",
        ] {
            assert_eq!(to(url), browser(url));
        }
    }

    #[test]
    fn a_frame_shows_web_pages_and_nothing_else() {
        let fits = |url: &str| fits_a_frame(&Url::parse(url).unwrap(), &sample());
        assert!(fits("https://deck.sites.test/a"));
        assert!(fits("blob:https://deck.sites.test/1"));
        for url in [
            "https://app.acme.test/login",
            "mailto:a@b.test",
            "zoommtg://join",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "data:text/html,x",
        ] {
            assert!(!fits(url), "{url}");
        }
    }

    #[test]
    fn no_other_program_is_opened() {
        for url in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "zoommtg://join",
            "data:text/html,x",
            "blob:https://evil.test/1",
        ] {
            assert_eq!(to(url), Target::Nowhere, "{url}");
        }
        assert_eq!(to("mailto:a@b.test"), browser("mailto:a@b.test"));
    }

    #[test]
    fn the_sign_in_page_is_the_apps_own() {
        let sign_in = |next: &str, failed| Target::SignIn {
            next: next.into(),
            failed,
        };
        assert_eq!(to("https://app.acme.test/login"), sign_in("/", false));
        assert_eq!(
            to("https://app.acme.test/login?returnUrl=%2Fchat%2F7"),
            sign_in("/chat/7", false)
        );
        assert_eq!(
            to("https://app.acme.test/login?returnUrl=%2F%2Fevil.test"),
            sign_in("/", false)
        );
        assert_eq!(
            to("https://app.acme.test/login?desktop-failed=1"),
            sign_in("/", true)
        );
        assert_eq!(to("https://app.acme.test/login-help"), Target::Here);
    }

    #[test]
    fn a_path_cannot_leave_the_origin() {
        let config = sample();
        for path in [
            "",
            "documents",
            "//evil.test",
            "/\\evil.test",
            "/\t/evil.test",
            "https://evil.test",
        ] {
            assert_eq!(safe_path(path, &config), "/", "{path:?}");
        }
        assert_eq!(safe_path("/a?b=//c#d", &config), "/a?b=//c#d");
    }

    #[test]
    fn a_link_opens_a_page() {
        let opened = |link| opened_by(link, &sample());
        assert_eq!(opened("acme://documents/7?x=1#top"), "/documents/7?x=1#top");
        assert_eq!(opened("ACME:documents"), "/documents");
        assert_eq!(opened("acme://"), "/");
        assert_eq!(opened("other://documents"), "/");
        assert_eq!(opened("acme:////evil.test"), "/evil.test");
        assert_eq!(opened("acme://\\\\evil.test"), "/");
    }

    #[test]
    fn a_short_link_opens_its_page() {
        let opened = |link| opened_by(link, &sample());
        assert_eq!(opened("acme:t/7"), "/tickets/7?tab=open");
        assert_eq!(
            opened("acme://t/7?line=3&tab=closed#x"),
            "/tickets/7?tab=open&line=3#x"
        );
        assert_eq!(opened("acme://me"), "/profile");
        assert_eq!(opened("acme://t/7/more"), "/t/7/more");
        assert_eq!(opened("acme://t/"), "/t/");
    }
}
