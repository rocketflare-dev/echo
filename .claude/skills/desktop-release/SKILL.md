---
name: desktop-release
description: Release the desktop app - choose the systems to ship, get each one's signing in place (Apple Developer ID and notarisation, Windows code signing, Linux package signatures), make the update key, build, check that a stranger's machine opens the result, and publish an update. Use when someone wants to sign, notarise, ship or update the desktop app, when macOS says the app is damaged or cannot be checked, when Windows shows "Windows protected your PC", when `desktop doctor --release` fails, or to build releases in CI. Not for setting the app up or running it in development (the plugin's README).
---

# desktop-release

Read only the guide of a system being released: `macos.md`, `windows.md`, `linux.md`. `ci.md` is for
building on GitHub's machines.

**The person does these, never you:** open and pay for accounts, prove who they are, accept terms, create
certificates and keys, and type passwords. Tell them the one step, wait, then check it with a command that
prints no secret. Never ask for a secret in the chat, and never write one to a file in the repository. They
set it in their own shell or CI secrets.

## 1. Settle with the person

- **Which systems, and who gets the app?** Each system is built on that system.
- **Which organisation signs?** Its legal name is what people see. An account or certificate can take days:
  start them all now.
- **Where will the files be downloaded from?** An https address they control, for the installers and
  `latest.json`.
- **By hand or in CI?** Do the first release by hand; CI repeats what already works.

Then check what cannot change after the first release: `id` in `desktop.config.ts`, and the scheme in
`identity.ts`. Get a yes to both.

## 2. Make the update key

Once per app. It is not the system's signature: it is how an installed app knows an update is yours.

1. The person runs, and chooses a password:
   `pnpm --dir apps/desktop exec tauri signer generate -w ~/.tauri/<app>.key`
2. They store the file and its password where the organisation keeps such things. **Lose either and no
   installed app takes another update; everyone has to install again by hand.** Wait for a yes.
3. Set `updates` in `desktop.config.ts`: the text of `<app>.key.pub`, and the address of `latest.json`.

In each shell that builds: `TAURI_SIGNING_PRIVATE_KEY` (the file's path, or its text) and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

An app released without `updates` never learns of a later one, so do this before the first release.

## 3. Get each system's signing in place

Follow its guide up to "Build". Then, on that system:

```bash
pnpm cli desktop doctor --release
```

## 4. Build

Raise `version` in `desktop.config.ts`, unless this is the first release. On each system:

```bash
pnpm --dir apps/desktop app
pnpm --dir apps/desktop release <folder> --notes "<what is new>"
```

`<folder>` is relative to `apps/desktop/`; use one outside it. `release` copies the files an update needs and writes `latest.json`. With one folder per machine, bring them
together: `pnpm --dir apps/desktop release <folder> --from <other> <other>`.

The first download is the installer in `src-tauri/target/release/bundle/`. On a Mac that is the `.dmg`,
which `release` does not copy: an update uses another file.

## 5. Check it as a stranger would

Run the guide's "Check" commands. Then download the installer **with a browser**, from the address people will
use, on a machine that has never had the app: a file copied across is not checked the way a downloaded one
is. Open it, sign in, open a link, and
have a colleague do something that notifies you while the window is closed.

## 6. Publish

Show the person the list of files, the version and the address, and ask. After a yes, upload the
folder, `latest.json` **last**: installed apps read it at their start and once a day.

Then install the version before and let it update. An update that fails is not repaired by
another: test this before many people have the app.

To withdraw a release, put back the previous `latest.json`. Apps that already updated stay on the new one;
send them a higher version. To stop an old version, see "Stop an old app" in the plugin's README.
