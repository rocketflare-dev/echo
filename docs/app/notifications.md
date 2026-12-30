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

In a phone's browser, Chrome on Android works as a computer does. On an iPhone, Echo must be on the home screen first.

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
