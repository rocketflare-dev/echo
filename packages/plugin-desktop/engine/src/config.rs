//! What `desktop.config.ts` said, as `scripts/tauri.ts` wrote it into the app's Tauri config.
use serde::{Deserialize, Serialize};
use tauri::window::Color;
use url::{Origin, Url};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Palette {
    background: String,
    text: String,
    muted: String,
    brand: String,
    on_brand: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Colors {
    light: Palette,
    dark: Palette,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    pub name: String,
    pub scheme: String,
    pub origin: Url,
    /// The version of the client API this app speaks (`src/contracts/client-api.ts`).
    pub client_api: String,
    pub colors: Colors,
    /// Short links, in the order they were written: the first that fits is taken.
    pub app_links: Vec<(String, String)>,
    /// Other origins a page may show in a frame.
    pub frames: Vec<Url>,
    /// Whether it updates itself. Where from is the updater plugin's own config.
    pub updates: bool,
    pub download_url: Option<Url>,
}

impl Colors {
    /// Of the bundled screens, where it is a plain `#rrggbb`.
    pub fn background(&self, dark: bool) -> Option<Color> {
        let palette = if dark { &self.dark } else { &self.light };
        palette.background.parse().ok()
    }
}

impl Config {
    pub fn read(plugins: &std::collections::HashMap<String, serde_json::Value>) -> Self {
        let written = plugins
            .get("desktop")
            .expect("built without its config: use `pnpm --dir apps/desktop dev` or `app`");
        serde_json::from_value(written.clone()).expect("the desktop app's config does not read")
    }

    pub fn own_origin(&self) -> Origin {
        self.origin.origin()
    }

    /// An address of the web app. `path` has passed `links::safe_path`.
    pub fn address(&self, path: &str) -> Url {
        self.origin
            .join(path)
            .unwrap_or_else(|_| self.origin.clone())
    }
}

#[cfg(test)]
pub fn sample() -> Config {
    let palette = serde_json::json!({
        "background": "#fff", "text": "#000", "muted": "#555", "brand": "#00f", "onBrand": "#fff"
    });
    serde_json::from_value(serde_json::json!({
        "name": "Acme", "scheme": "acme", "origin": "https://app.acme.test", "clientApi": "1.0.0",
        "colors": { "light": palette, "dark": palette },
        "appLinks": [["/t/:id", "/tickets/:id?tab=open"], ["/me", "/profile"]],
        "frames": ["https://pay.test"], "updates": false, "downloadUrl": null
    }))
    .unwrap()
}
