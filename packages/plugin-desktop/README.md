# @rocketflare/plugin-desktop

A desktop app for a Rocketflare app, built with Tauri 2: the web app in a window of its own, with
notifications, a tray icon, links that open it and automatic updates. One project builds for macOS,
Windows and Linux.

Installing it creates `apps/desktop/`, the app itself, which is yours to edit. The engine stays here.
A new page of the web app is in the desktop app as soon as it is deployed: only signing in, no connection
and a needed update are screens of its own. What is not tried yet: [Known gaps](#known-gaps).

## Where it sits

`engine/` is a Rust crate that `apps/desktop/src-tauri/` builds against by path. The rest is TypeScript for
the app's Worker, web app and CLI, and for the build. The two halves share no code: where both hold the same
constant, a test compares them.

## Folders

| Folder | What lives there |
|---|---|
| `engine/` | the desktop app: windows, sign-in, bridge, notifications, tray, links, updates |
| `src/contracts/` | the version the app and the server agree on, sign-in's return address, the bridge calls |
| `src/web/` | what web pages may ask of the app around them |
| `src/ui/` | what the web app does for its window: tells it of notifications and the menu's colour |
| `src/build/`, `scripts/` | `desktop.config.ts` made into Tauri's configuration, Apple's check of the disk image, an update's files |
| `src/doctor/`, `src/cli/` | `desktop doctor` |
| `skills/` | `desktop-release`: sign, build and publish |
| `scaffold/apps/desktop/` | the app, laid into yours: its config, icons, bundled screens and `main.rs` |
| `scaffold/apps/web/`, `scaffold/apps/cli/` | the routes, the window's component, their tests, and the command |

## Public and private

Public is what `package.json` `exports` lists; every other module is private.

- `./contracts`: `./src/contracts/index.ts`
- `./server`: `./src/server.ts`
- `./ui`: `./src/ui/index.ts`, wiring only
- `./ui/page`: `./src/ui/page.ts`, for the window's component
- `./cli`: `./src/cli/index.ts`
- `./web`: `./src/web/index.ts`, what the app's web pages import
- `./config`: `./src/build/config.ts`, the type of `desktop.config.ts`

Of the Rust crate, only `App` is public: `App::new(…).with(|builder| …)` adds a Tauri plugin of your own.

## Set up

Needs kit 1.19, [Rust](https://rustup.rs) 1.94, and [Tauri's own needs](https://v2.tauri.app/start/prerequisites/)
for your system. Each system's app is built on that system.

1. Set the name and the scheme in `apps/desktop/identity.ts`. The server reads that file too.
2. Set the id, origin and colours in `apps/desktop/desktop.config.ts`. Replace `apps/desktop/assets/icon.png` (1024 by 1024)
   and `screens/logo.png`, then run `pnpm --dir apps/desktop icon`.
3. Against a local server, with `<port>` its dev port:

```bash
DESKTOP_ORIGIN=http://localhost:<port> pnpm --dir apps/desktop dev
```

`pnpm --dir apps/desktop app` builds the app and its installers into `src-tauri/target/release/bundle/`. The
name, id, scheme, origin and icons are built in: build again after changing one. Commit `src-tauri/Cargo.lock`.

`pnpm cli desktop doctor` checks the kit's version, Rust, the system's build tools, the settings, signing and
updates, and says how to fix each. With `--release`, what only a release needs fails too.

On macOS, notifications and links work in a built app only, and links only once it is in `/Applications`.

## Open the app with a link

`<scheme>://<path>` opens that page: `acme://documents`. `appLinks` in `desktop.config.ts` adds shorter ones: with
`'/t/:id': '/tickets/:id'`, `acme:t/7` opens ticket 7. Anyone can send such a link, so it only ever opens a page,
with what the person may see there.

## Notifications

The app shows each new notification once while its window is not in front, and the unread count on its
icon. A click opens its page. For a unit's own notification types, repeat what its UI half says in
`notificationLinks` in `apps/web/src/plugins/desktop/ui/DesktopWindow.tsx`; without that, a click opens the
list of notifications.

They arrive over the web app's live connection. Closing the window keeps the app running in the tray, so
they go on arriving; after Quit, none do.

## Release it

`/desktop-release` walks a person through it, from the accounts to the first update. Its guides can also be read by themselves:

| Guide | What it covers |
|---|---|
| [`SKILL.md`](skills/desktop-release/SKILL.md) | the order, the update key, building, publishing an update |
| [`macos.md`](skills/desktop-release/macos.md) | Developer ID, notarisation, what Gatekeeper says |
| [`windows.md`](skills/desktop-release/windows.md) | Azure Artifact Signing or a certificate, and SmartScreen |
| [`linux.md`](skills/desktop-release/linux.md) | packages, their signatures, which system to build on |
| [`ci.md`](skills/desktop-release/ci.md) | a GitHub workflow |

Keep certificates, keys and passwords in the environment of whoever builds, never in the repository.

## Stop an old app

`DESKTOP_MIN_CLIENT_VERSION` (in both `wrangler` files) is the oldest client API version the server lets in. An
older app shows only "Update". Raise it once the new app is out. Unset or mistyped, the server takes its own
major version and the one before. `downloadUrl` in `desktop.config.ts` is where that screen sends someone whose app
cannot update itself.

## Ask the app from a web page

```ts
import { capabilities, openExternal } from '@rocketflare/plugin-desktop/web'
```

The same calls as `@rocketflare/plugin-mobile/web`: a page may import either, and it works in both apps and in a
browser. No call throws. `share` answers `unavailable` here: offer a link to copy.

## How it works

- **One session.** The system browser signs the person in and hands a one-time code to a port on this machine,
  open only meanwhile (PKCE). The window redeems it on a page of the app's own origin, so the cookie is the web
  view's own. A link in a mail works for an hour.
- **Signing out of the app leaves the browser signed in.** The next sign-in names that account and offers "Use a
  different account".
- **A page of the web app can do one thing to the app**: send the bridge's few messages. Only the configured origin
  can, not a frame in it, and no command of Tauri's is open to it.
- **Links.** A page of the app stays in the window; one that asks for a window of its own gets one. Every other site opens
  in the browser, frames too unless `frames` names their origin, or the page has called `holdFrame()`
  (`@rocketflare/plugin-desktop/ui/page`, an app edit of Echo's) before it draws a sandboxed one.
- **The title bar** on macOS takes the colour of the web app's menu (`--rail-surface`).
- **Versions.** The app asks `/api/hooks/desktop/compat` at its start and each hour. A server that does not answer
  stops nobody.

## Where a new thing goes

What only your app does: `apps/desktop/src-tauri/src/`. What every desktop app needs: `engine/src/`. A new bridge call is
added in `src/contracts/`, `engine/src/bridge.rs` and, if a phone could answer it, in the mobile plugin at the same time:
`contracts/bridge.ts` and `web/` are one text in both.

## Tests

`cargo test` and `cargo clippy --all-targets -- -D warnings` in `engine/`, on macOS and Linux: each compiles code the other does not.
`pnpm test --kit plugin-desktop config` runs the TypeScript, and the app's own `pnpm test` a whole sign-in. CI runs no Rust.

## Known gaps

- Windows: the installer is cross-compiled, signed with a test certificate, and has never been started. No taskbar count: a
  dot instead.
- Linux: the package was installed and run in a container, without a real desktop: not the tray, a shown notification
  or an update. Where the desktop shows no tray icons, start the app again to get its window back.
- macOS: signing with a Developer ID and Apple's check have not been tried here with a real certificate, nor one
  app for both Apple and Intel Macs.
- The title bar on Windows and Linux keeps the system's colours.
- macOS notifications have not been seen here. macOS refuses them to the test builds, which are signed without a
  certificate: "Notifications are not allowed for this application" in the app's log. Try them first in a build signed
  with a Developer ID.
- Nothing is shown offline but a screen that says so, and no notification arrives after Quit.
- Not for the app stores.
- Removing the plugin leaves what git ignores in `apps/desktop/` (`src-tauri/target/`, `node_modules/`). Delete the folder
  before you install it again.
