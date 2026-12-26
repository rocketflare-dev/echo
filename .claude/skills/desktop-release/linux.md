# Release for Linux

No system refuses an unsigned app, so signing is optional. The updater checks its own signature either way (step 2 of
`SKILL.md`). Both signatures below were made and checked in a container.

## 1. Choose the packages

| Package | For | Updates itself |
|---|---|---|
| `.AppImage` | any distribution, nothing to install | yes |
| `.deb` | Debian, Ubuntu | yes, and asks for the administrator's password |
| `.rpm` | Fedora, RHEL, openSUSE | the same |

The build makes them all. `--bundles deb,appimage` makes only those.

**Build on the oldest system you support.** An app built on a new one asks for a newer glibc than an old one has, and does
not start there. Ubuntu 22.04 is the oldest with the WebKitGTK 4.1 that Tauri needs. Build ARM on ARM.

## 2. A signing key, if you want one

The person makes it, chooses the passphrase and keeps a backup:

```bash
gpg --full-generate-key
gpg --list-secret-keys --keyid-format=long
```

They publish the public half (`gpg --armor --export <id>`) on the download page.

```bash
# .rpm
export TAURI_SIGNING_RPM_KEY="$(gpg --armor --export-secret-keys <id>)"
export TAURI_SIGNING_RPM_KEY_PASSPHRASE=…
# .AppImage
export SIGN=1 SIGN_KEY=<id> APPIMAGETOOL_SIGN_PASSPHRASE=… APPIMAGETOOL_FORCE_SIGN=1
```

Without `APPIMAGETOOL_FORCE_SIGN` a failed signature is passed over. Tauri does not sign a `.deb`: Debian's tools trust a
signed **repository**, not a file. Serve one if your users want `apt upgrade`; then leave `updates` to it.

## 3. Build

```bash
pnpm --dir apps/desktop app
```

Where FUSE is missing, as in a container, set `APPIMAGE_EXTRACT_AND_RUN=1` for the build.

## 4. Check

```bash
cd apps/desktop/src-tauri/target/release/bundle
rpm --import <public key file> && rpm -K rpm/*.rpm     # "digests signatures OK"
./appimage/*.AppImage --appimage-signature             # prints a PGP signature
dpkg -I deb/*.deb                                      # name, version, what it needs
```

An AppImage does not check its own signature when it starts: people have to, with `validate` from
[AppImageUpdate](https://github.com/AppImageCommunity/AppImageUpdate/releases).

Install each on a clean machine **with a desktop**: sign in, open a link, and look for the tray icon.

## When it fails

| What you see | Why, and what to do |
|---|---|
| `GLIBC_2.xx not found` | Built on a newer system than this one: step 1 |
| "failed to run linuxdeploy" | FUSE is missing: step 3 |
| `NOKEY` from `rpm -K` | Import the public key first |
| An empty window | A graphics driver's fault with WebKitGTK. See whether `WEBKIT_DISABLE_DMABUF_RENDERER=1` helps |

Sources: [Tauri on signing](https://v2.tauri.app/distribute/sign/linux/), and its pages on
[AppImage](https://v2.tauri.app/distribute/appimage/), [Debian](https://v2.tauri.app/distribute/debian/) and
[RPM](https://v2.tauri.app/distribute/rpm/) packages.
