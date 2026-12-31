# The desktop app

`apps/desktop` is Echo in a window of its own, on the plugin `packages/plugin-desktop`. It shows the live site, so a new page
is in it as soon as the site is deployed. Only what is built into the app needs a new version of it: its name, icon,
address, colours and the plugin's engine. It is released for macOS and Windows.

These can never change, or installed apps stop working: the id `dev.rocketflare.echo.desktop`, the scheme
`rocketflare-echo-desktop`, and the update key.

## Notifications

The window has no browser push. When the live connection says that a direct message changed, or a channel where the person
asked for everything, or that they were mentioned, the page waits four seconds and asks `GET
/api/messaging/notifications/recent` what to show. The app shows it when its window is not in front.

- `server/notifications/recent.ts` answers by the same rules as a push. A changed rule goes in `recipients.ts` too:
  `notifications.test.ts` compares the two
- No message text is sent over the live connection for this
- The number on the icon is unread mentions, and direct messages with something unread
- What is said while the computer sleeps or has no connection is not notified later. It is unread in the list
- After Quit, nothing arrives. Closing the window keeps the app running

## Another site in a frame

A Mac asks the app about each frame's address as it does about the page's, and a page of another site opens in the browser.
So a page that shows one, as a fling's does (`fling.md`), calls `holdFrame()` first and ends it when it goes. An installed app
from before 0.2.0 does not know the call: the page then offers to open the site instead. Pinned in
`apps/web/tests/fling/ui/desktop-frame.test.ts`.

## Try it against a local server

```bash
pnpm dev
DESKTOP_ORIGIN=http://localhost:3140 pnpm --dir apps/desktop dev
```

## Release it

Follow `/desktop-release`. Installed apps read `latest.json` from Echo's newest GitHub Release, so the desktop files are
attached to a release of Echo:

1. Release the server first (`releasing.md`): the app signs in through routes the site must have
2. Raise `version` in `apps/desktop/desktop.config.ts`, build, and check the result as the skill says
3. Attach the `.dmg` and the update's files to the release, `latest.json` last

**Every later release of Echo carries these files too**, copied from the one before when the desktop app did not change.
Without them installed apps find no update until a release has them again.

### The Windows installer

`.github/workflows/desktop-windows.yml` builds it on a GitHub machine, installs and opens it there, and keeps the installer
and a picture of the open app as the run's `echo-windows` file. It holds no secret, so the update is signed on the
owner's machine: `pnpm --dir apps/desktop exec tauri signer sign <file>`, whose `.sig` text goes in `latest.json` under
`windows-x86_64-nsis`. No certificate signs it yet: Windows says "Windows protected your PC", and people choose
"More info", then "Run anyway".

### It is not signed by Apple yet

There is no Developer ID, so macOS blocks a downloaded copy the first time. People open it once, press Done, then choose
System Settings, Privacy & Security, "Open Anyway". `desktop doctor --release` therefore fails on "Release signing", and
only there. Each unsigned version looks like a new program to macOS, which may ask again about notifications after an update.

With a certificate, follow `.claude/skills/desktop-release/macos.md` and release as usual: installed apps take the signed
version as any other update, since that is checked with the update key.

### The update key

It signs each update; the installed apps hold its public half. The owner's machine has it in `~/.tauri/echo.key`, and its
password in the macOS Keychain as `echo-desktop-update-key`. Keep a copy of both somewhere safe: without either, every
person has to install by hand again. In the shell that builds:

```bash
export TAURI_SIGNING_PRIVATE_KEY=~/.tauri/echo.key
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(security find-generic-password -s echo-desktop-update-key -w)"
```
