# The phone apps and the server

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

- **Something asked for per message** is asked only for those on the screen: `useOnScreen` in `src/conversation/on-screen.ts`, as
  Gantry's answers do (`docs/app/gantry.md`)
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

## Build and submit on Expo's servers

Anyone in the Expo organisation can do it, with no key and no Android tools on their machine. The profiles are in
`apps/mobile/eas.json`, the job in `apps/mobile/.eas/workflows/android.yml`. Run everything from `apps/mobile`:

```bash
pnpm dlx eas-cli workflow:run .eas/workflows/android.yml   # builds, then puts it on Google Play's internal testing track
pnpm dlx eas-cli build --platform android --profile apk    # an APK, for the GitHub Release
```

- Raise `version` in `app.config.ts` first. Expo counts `versionCode` itself and ignores the one there, which only a build on your own
  machine uses: raise that too when you build a bundle here
- From internal testing, promote it to production in Play Console
- It builds what is in your checkout, changes not committed included. So build from `main`
- The source goes to Expo. What `.gitignore` names does not

**Set up on 29 December 2026**: the project is `rocketflare-echo` in the `rocketflare` organisation on expo.dev, which holds the upload key and the
Google service account that submits (`echo-play-submit`). To let somebody build, add them to that organisation; they run
`pnpm dlx eas-cli login` first. To do it again, in `pnpm dlx eas-cli credentials --platform android`, profile `production`:

- **The upload key** has to be the one Google Play knows. **Never let Expo make a new one.** A build's key is right when
  `keytool -printcert -jarfile <the .aab>` says what `androidCertificates` in `mobile.config.ts` does
- **The service account's key**: Google's organisation policy `iam.managed.disableServiceAccountKeyCreation` refuses new ones. Override it for the
  Echo project alone, make the key, and inherit the policy again. Delete the file once Expo has it. In Play Console the account needs, for
  this app: see app information, edit draft apps, release to testing tracks and production, manage testing tracks, manage store presence

## The iPhone app, on TestFlight

From `apps/mobile`, and from `main`, as for Android:

```bash
pnpm dlx eas-cli workflow:run .eas/workflows/ios.yml   # builds, then puts it on TestFlight
```

- **Set up on 1 January 2027**: Expo holds the certificate and the profile, and `ascAppId` in `eas.json` is the app's number in App Store
  Connect. To do it again, run `pnpm dlx eas-cli build --platform ios --profile production --auto-submit` in a terminal: it asks for the
  Apple account
- **Sign-in returns to a link that Apple checks with the live server**, in `.well-known/apple-app-site-association`. It names the team
  `appleTeam` in `mobile.config.ts`. After changing that, `pnpm cli mobile links` and release the server before building.
  `pnpm cli mobile links --check` says whether the live site has it
- It needs iOS 17.4. Its notifications: `docs/app/notifications.md`. Their extension is a second target with an id and a profile of its own, so
  after adding another the build must be started in a terminal once more, signed in to Apple
- A file is given to another app and not saved to Downloads, which is native Android code
- It has no Update button (`updateUrl`) until Echo is in the App Store: TestFlight offers updates itself
- A setting for Apple alone in `app.config.ts` must be left out in `fingerprint.config.js`, or installed Android apps take no more updates
- To try it in the simulator: `pnpm exec expo run:ios --port 8082`

## Send an update over the air

From 0.7.1 an installed app takes new JavaScript and pictures without the store: screens, words, rules. From `apps/mobile`, once it is on `main`:

```bash
pnpm dlx eas-cli workflow:run .eas/workflows/update.yml --ref main -F message="What changed"
```

- A phone downloads it when the app starts and shows it the next time it starts. With no connection it goes on with what it has
- **It reaches only apps with the same native code**, which Expo tells by a fingerprint. A new native library, permission, icon, scheme or Expo
  version changes it: raise `version`, build, and submit to the store. Changing a screen, `identity.ts`'s `api` or the version alone does not
  (`fingerprint.config.js`, `.fingerprintignore`). To see it: `pnpm exec expo-updates runtimeversion:resolve --platform android`
- **Release the server first** when the update calls something new, as with an app from the store
- **It skips the store's review and reaches everyone at once.** So: from `main` only, tried in the development build first. Who may send one is who may
  publish in the `rocketflare` organisation on expo.dev; keep that list short
- **To take one back**: `pnpm dlx eas-cli update:rollback`. An update that crashes as it starts is dropped by the phone itself
- A build made on your own machine names no channel, so it takes no updates. Give people the ones Expo builds

## Work on the app

The development build (`expo-dev-client`) loads the JavaScript from this machine. With an emulator running or a phone plugged in:

```bash
echo 'EXPO_PUBLIC_ORIGIN=http://localhost:3140' > apps/mobile/.env
adb reverse tcp:3140 tcp:3140
cd apps/mobile && pnpm exec expo run:android --port 8082   # `--device` to choose a phone. Afterwards `expo start --port 8082` is enough
```

Run `pnpm exec expo prebuild --clean --platform android` before building again when a native library or `app.config.ts` changes.
It cannot be installed over the signed app: remove that first.

## Build an APK to install, on your own machine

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
