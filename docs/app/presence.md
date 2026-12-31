# Who is active, and statuses

As in Slack. The contracts and the rules are in `packages/shared/src/presence/index.ts`, the server's half in
`apps/web/src/messaging/server/presence/`, the screens' in `messaging/ui/presence/`.

## Active

- **Someone is active for ten minutes after they last used Echo**: a key, the mouse, a touch, or coming back to the page. A page nobody
  touches says nothing, so closing Echo shows as away up to ten minutes later
- A page in use says so every four minutes at most (`POST /presence/active`). The server keeps one time for the person, whichever tab or
  device said it, and writes it only when it is about to run out
- **The others are told when someone becomes active and when they stop**, not in between. A delayed job, `messaging.check-active`
  (`server/presence/job.ts`), looks when their ten minutes are up: used since, it asks for itself again; if not, it tells the others
- What the others are told holds for an hour (`told_until`), and is told again before it runs out. So if a job is lost, someone looks
  active for an hour at most. Apps show someone as away when that time ends, or when told
- The answer and the nudge say for how much longer, never when they were last here
- **The Android app says so while it is in front**, from 0.8.1. Older ones say nothing, so someone only on such a phone is away. The desktop
  app shows the site, so it does as a page does. It counts what is done in Echo's own window, not elsewhere on the computer

## Who sees it

Everyone in the workspace. A guest sees, and is told of, only the people they share a conversation with (`knownTo` and
`mayKnowOf` in `server/guests/rules.ts`). A visiting platform admin sees nobody and is seen by nobody.

**Appear offline** makes someone away to everyone, owners included. Nothing in an answer tells them from someone who is away, and
neither `active_until` nor `told_until` is kept, which the table itself enforces. "Ann is typing…" and what they send are shown as ever.

## Statuses

An emoji, up to 100 characters, or both, until a time or until cleared. One that has ended is no longer sent, and an open page takes it out by
itself. It is its person's own words, so someone the reader has blocked has none on their screen (`useStatus`). Echo and connected apps are
not given statuses.

## Drawing it

What the web and the Android app share, held by their own clock, is `packages/shared/src/presence/held.ts`. In the Android app
(`apps/mobile/src/presence/`) a status is seen, and set only on the web page. Without a connection nobody is shown as active or away.

`PresenceKeeper` is mounted on every page and is the only one that asks. What draws a person (`PersonDot`, `StatusEmoji`, `PresenceLine`)
reads what is held and never fetches, or one failed request would be made again by every message on the page.

Pinned in `apps/web/tests/messaging/{api,ui}/presence.test.ts*` and `config/phone-presence.test.ts`.
