# Release for macOS

What Apple asks of an app that is not in its store: signed with a **Developer ID**, then **notarised** (Apple scans
it and issues a ticket). Without both, macOS refuses a downloaded app until its owner goes to System Settings,
Privacy & Security, "Open Anyway".

Not tried here: a real certificate, Apple's notary (the image's check ran against a stand-in) and a build for both kinds of Mac.

## 1. The account

[Apple Developer Program](https://developer.apple.com/programs/), paid yearly. A free account cannot notarise. An
organisation needs a D-U-N-S number, and its approval takes days. Its **Account Holder** is the only one who can create the
certificate.

## 2. The certificate

1. On the Mac that will build: Keychain Access, Certificate Assistant, "Request a Certificate From a Certificate Authority",
   "Saved to disk". This makes the private key, which stays in this keychain.
2. The Account Holder opens [Certificates](https://developer.apple.com/account/resources/certificates/list), "+", and chooses
   **Developer ID Application**. Not "Developer ID Installer", "Apple Development" or "Mac App Distribution": the
   notary refuses what those sign. They upload the request and download the `.cer`.
3. Open the `.cer` on the same Mac.
4. `security find-identity -v -p codesigning` lists it:
   `"Developer ID Application: Acme Ltd (TEAM123456)"`. That whole text is the identity.

Not listed? The certificate is on a Mac without its private key, or Apple's "Developer ID" intermediate is missing: get it
from [Apple PKI](https://www.apple.com/certificateauthority/).

Back up certificate **and key** together: in Keychain Access, "My Certificates", export as `.p12` with a password. An
organisation gets five of these certificates. A revoked one stops every app it signed; one that only expired does not.

## 3. The notary's credentials

One of the two. **An API key** is not tied to a person, and is the better one for CI:

1. [App Store Connect](https://appstoreconnect.apple.com/access/integrations/api), Users and Access, Integrations, Team Keys,
   access "Developer". The Account Holder asks for access to the API first, once.
2. Download the `.p8`. **Apple offers it once.** Keep it outside the repository.

```bash
export APPLE_API_ISSUER=<the issuer id above the list>
export APPLE_API_KEY=<the key's id>
export APPLE_API_KEY_PATH=<path to the .p8>
```

**Or an Apple Account**, with an app-specific password from [account.apple.com](https://account.apple.com), not the account's own:
`APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` (the ten characters in the identity).

Set all three of a set. If any is missing, Tauri skips the check and only warns. If both sets are there, the Apple Account is used.

## 4. Build

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Acme Ltd (TEAM123456)"
rustup target add aarch64-apple-darwin x86_64-apple-darwin
pnpm --dir apps/desktop app --target universal-apple-darwin
```

One app for Apple and Intel Macs. Without `--target` it is only for the kind of Mac that builds.

What happens: Tauri signs the app, has it notarised and puts the ticket in it, then packs and signs the `.dmg`. **Tauri does
not have the `.dmg` notarised**, so this plugin does that last. It means two waits, usually minutes; a new account's first can
take hours. If it was cut off during the second, `pnpm --dir apps/desktop notarize` goes on from there.

The keychain may ask to let `codesign` use the key: "Always Allow".

## 5. Check

```bash
cd apps/desktop/src-tauri/target/universal-apple-darwin/release/bundle
codesign --verify --deep --strict --verbose=2 macos/*.app
spctl --assess --type execute --verbose=2 macos/*.app
xcrun stapler validate macos/*.app
xcrun stapler validate dmg/*.dmg
spctl --assess --type open --context context:primary-signature --verbose=2 dmg/*.dmg
```

Both `spctl` lines must end in `source=Notarized Developer ID`. `Unnotarized Developer ID` means signed and not checked. If
`macos/` is empty, take the app out of the opened image.

## When it fails

| What you see | Why, and what to do |
|---|---|
| "skipping app notarization" | A credential of step 3 is missing in this shell |
| Status `Invalid` | The notary's log is printed under it and names each file. Again: `xcrun notarytool log <id>` with the credentials |
| "not signed with a valid Developer ID certificate" | The wrong kind of certificate: step 2 |
| "does not include a secure timestamp" | `codesign` could not reach `timestamp.apple.com`. Check the network and build again |
| `401`, or "a required agreement is missing or has expired" | The Account Holder has a new agreement to accept at developer.apple.com |
| `errSecInternalComponent` | The keychain is locked, as over SSH: `security unlock-keychain` |
| Still `In Progress` | Wait: `xcrun notarytool history` with the credentials. Sending it again does not help |
| "is damaged and can't be opened" | The app is unsigned, or was changed after signing. Do not repack it: hand out the `.dmg` as built |
| It opens here and nowhere else | This Mac trusts what it built. Test a copy a browser downloaded |
| No notification, and "Notifications are not allowed" in the app's log (`~/Library/Logs/<id>/`) | The app is signed without a certificate, or the person said no: System Settings, Notifications |
| It crashes only when signed | The hardened runtime forbids something a library of yours does. Allow only that, in a file named by `bundle.macOS.entitlements` |

Sources: [Tauri](https://v2.tauri.app/distribute/sign/macos/),
[Apple on notarisation](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution),
[its common problems](https://developer.apple.com/documentation/security/resolving-common-notarization-issues),
[Developer ID certificates](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/).
