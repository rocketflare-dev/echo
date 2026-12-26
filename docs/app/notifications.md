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

Chrome on Android works as a computer does. On an iPhone, Echo must be on the home screen first. A phone app would
come from the kit's mobile plugin, whose push was only planned in December 2026.
