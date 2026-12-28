# The Android app and the server

An installed app keeps working for 90 days, whatever changes on the server. What it does not know shows "Update Echo to
see this", and the rest of the page is as before. The app is `apps/mobile`, on the plugin `packages/plugin-mobile`.

## When you change the server

Every address the app calls is in `apps/mobile/src/server/routes.ts`, and every live event it reads in
`apps/mobile/contract.ts`. What they look like is recorded in `apps/mobile/contract.shapes.json`. Two tests, run by
`pnpm gate`, compare the server with that record: `src/plugins/mobile/tests/config/app-contract.test.ts` and
`tests/messaging/config/phone-contract.test.ts`, both in `apps/web`.

- **Adding an optional field, a route or an event** passes. Record it before the next app is built: raise `api` in
  `apps/mobile/identity.ts` by a minor, then run the command below
- **Removing or renaming one, allowing null, adding a value to a list, asking for more in a request** fails. Leave the old
  one beside the new for 90 days after the release of an app that does without it
- **A new kind of message** goes in a new optional field, with `body` empty. Installed apps then show "Update Echo to see
  this". With words in `body` they show those, and nothing says that something is missing
- **If it has to break,** raise `api` by a major and record it

```bash
pnpm exec tsx packages/plugin-mobile/scripts/record-shapes.ts --app
```

## When you change the app

- **A new address** goes in `routes.ts`. The app's request functions take no address from anywhere else, and a test looks
  for others
- **Read answers through `src/server/read.ts`**, which takes each message, channel, file and person by itself. An unread
  message keeps its place, author and time; without an id, `seq` and `rev` it is left out
- **The server may be older than the app.** A route it does not have is an error with `unknownRoute`, and never means that
  a conversation is gone. A new field is optional until every server has it
- **A saved page** holds messages as they came. Another build of the app shows it, then asks for the page again

- **The message box** has native code (`react-native-enriched-html`): after changing its version, run `prebuild` and build the app
  again. Its text is only ever read by `useBox.ts`, and `docs/app/formatting.md` says what it cannot do

## Stop an old app

For emergencies only. Release the new app first, then set `MOBILE_MIN_APP_API_VERSION` to its `api` in both `wrangler`
files. Older apps show only "Update Echo". An app two majors behind the server is stopped without it. A value that cannot be
right is ignored and logged. `MOBILE_MIN_CLIENT_VERSION` does the same for the plugin's own routes.

The app offers an update when the server's `api` is above its own. The Update button opens the app's Google Play page
(`updateUrl` in `apps/mobile/mobile.config.ts`), since Google Play lets an app from it be updated from nowhere else. In 0.5.0 it opens
the GitHub releases page, so until those phones have moved on every release carries the APK too.

## Google Play

- **Have the new version in Google Play before the server that needs it is released:** phones offer the update from that moment
- Google Play must sign with our own key, given to it when the app was set up. Were it to sign with another, that key's SHA-256
  would have to join `androidCertificates` in `mobile.config.ts` (`pnpm cli mobile links`, then deploy), or nobody who installs from
  Google Play could sign in. A phone with an app signed by one key cannot update to one signed by another
- It takes a bundle, not an APK: `./gradlew :app:bundleRelease` in place of the last line below, which leaves
  `app/build/outputs/bundle/release/app-release.aab`. Each upload needs a higher `versionCode`

## Build an APK to install

It is signed with the upload key: `~/.config/echo-android/upload.keystore`, whose passwords are in
`~/.gradle/gradle.properties`. Keep a copy of both somewhere safe. An app signed with another key cannot update this one, and
the live site lets no other key return from sign-in (`ids` in `mobile.config.ts`, then `pnpm cli mobile links`). Raise
`version` and `versionCode` in `app.config.ts` first.

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@17 ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
export EXPO_PUBLIC_ORIGIN=https://echo.rocketflare.dev   # apps/mobile/.env may name the local server
pnpm --dir apps/mobile exec expo prebuild --platform android
cd apps/mobile/android && ./gradlew :app:assembleRelease  # app/build/outputs/apk/release/app-release.apk
```

Attach it to the GitHub Release as `echo-android-<version>.apk`, by the app's own version, not the release's. A release that carries
the same app over keeps the file's name, so nobody takes it for a new one.

Release the server first. To go back to the development app, unset `EXPO_PUBLIC_ORIGIN`, run `prebuild` again, then
`./gradlew :app:installDebug -PreactNativeDevServerPort=8082`.
