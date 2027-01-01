# Notifications

A few seconds after a message is sent, a job (`messaging.push-message`) works out who to tell and sends each of
their browsers a push. The rules are the header of `packages/shared/src/notifications/index.ts`. The code is
`apps/web/src/messaging/server/notifications/` and `apps/web/src/messaging/ui/notifications/`.

- `recipients.ts` is the one query that decides who. It asks the database just before sending, so someone
  removed, muted or already reading gets nothing
- One device row per browser and workspace. The app renews it each time it opens. The login page drops the
  browser's subscription, and the push service then tells the server to forget the row
- What is sent is encrypted for that one browser. Only the browsers' own push services are ever posted to

## The key

`WEB_PUSH_PRIVATE_KEY` signs what is sent. Without it nobody is notified and the settings page says so.
`apps/web/.dev.vars.example` has the command that makes one. Production's is in
`apps/web/.provision.env`, set with `wrangler secret put WEB_PUSH_PRIVATE_KEY`. Keep the same key: a new one stops each
browser's notifications until Echo is next opened there.

## The desktop app

It has no browser push, and asks for what to show: `desktop.md`. Its rules, in `recent.ts`, are the ones here.

## Phones

In a phone's browser, Chrome on Android works as a computer does. In an iPhone's, Echo must be on the home screen first. Both phone apps
have notifications of their own, below.

## The Android app

A phone is one more device of `recipients.ts`, with `kind` `android`. Contracts: `packages/shared/src/android-push/index.ts`.

- **Google passes a notification on and cannot read it.** The phone makes its own keys, and `encryptPush` encrypts for that phone
  alone, as for a browser. `fcm.ts` sends the bytes in a data-only message: never add a `notification` to it, whose words Google reads
- `apps/mobile/modules/push` (Kotlin) keeps the keys, opens the message and shows it, with the app closed too. Its own test is
  `./gradlew :push:testDebugUnitTest` in `apps/mobile/android` after a `prebuild`; the gate does not run it
- Each conversation is one notification, which grows as its messages arrive (`Shown.kt`), and all of Echo's are one group. Who wrote and where are
  read from the title (`Place.kt`), so keep `pushPayload`'s "Sam in #general"
- A locked screen may get "New message" in place of the words, by the phone's own setting. With the app's own lock on, a notification
  always says only that, or how many there are
- Signing out, or finding the session ended, drops the keys and the token. A token Google no longer knows is forgotten by the server
- `apps/mobile/src/notifications/` has the switch in More, the offer on the first tab, and what a tap opens
- When Google changes a phone's token, that phone gets nothing until Echo is next opened there. Google does so rarely

`FCM_SERVICE_ACCOUNT` is the key of the service account `echo-push`, whose one role is Firebase Cloud Messaging API Admin: its JSON file
in base64. Without it the app offers no notifications. `apps/mobile/google-services.json` is the app's address at Google. It is
public, as every copy of the app holds it. Another copy of Echo needs a Firebase project, and both files, of its own.

## The iPhone app

A phone with `kind` `ios`, by the same routes. Contracts: `packages/shared/src/apple-push/index.ts`.

- **Apple passes a notification on and cannot read it.** `apns.ts` sends the fixed words "New message" and the bytes `encryptPush` made for
  that phone alone. Never put anything else in `aps`: Apple reads it
- iOS shows nothing of ours by itself, so a small extension, `EchoPush`, opens each one and puts the words in before it is shown, with the app
  closed too. Where it cannot, "New message" is what is shown: signed out, or before the phone is first unlocked after it was started
- `apps/mobile/modules/push/ios` (Swift): `shared/` is in both the app and the extension, `extension/` in the second alone.
  `plugins/with-push-extension.ts` adds the extension at `prebuild`. They share the keys through the keychain, in a group no other app has
- Its own test runs on a Mac, by the line at the top of `ios/tests/main.swift`; the gate does not run it
- The notifications of a conversation are one stack. iOS's own setting says whether a locked screen shows words; the app's own lock hides them always
- Apple answers 410, or 400 with `BadDeviceToken`, for a phone that no longer has the app, and the server forgets it
- **It sends to TestFlight and App Store copies only.** One put on a phone from Xcode has a token of Apple's test service, which the real one refuses
- Apple speaks HTTP/2 alone: a deployed Worker reaches it, a server on your machine does not

`APNS_KEY` is made from the key Apple gives once as a file (developer.apple.com → Keys, with Apple Push Notifications service). Without it the app
offers no notifications. From the root of the app:

```bash
pnpm -s exec tsx apps/mobile/scripts/apple-key.ts ~/Downloads/AuthKey_<its id>.p8 | pnpm --dir apps/web exec wrangler secret put APNS_KEY
```

Keep the file somewhere safe, never here. The key does not run out; to replace it, make another, run that again, then revoke the old one.
