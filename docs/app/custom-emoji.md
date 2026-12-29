# The workspace's own emoji

Any member adds emoji for everyone in the workspace, and uses them in messages and reactions as `:party-parrot:`. The contract, with who
may do what, is `packages/shared/src/custom-emoji/index.ts`; the server is `messaging/server/custom-emoji/`, the screens
`messaging/ui/custom-emoji/`.

- **Where**: Settings → Emoji, and "Add emoji" in the emoji picker, for every member. It is the only section of Settings a member sees: the
  page is open to them (`SETTINGS_PAGE_GUARD`, `ui/pages/settings/tabs.ts`), so every other section must carry a guard of its own
- **Adding**: drop pictures or a zip, and each is named after its file; or bring them from Slack
- **Removing**: a person removes their own, owners and admins remove any. Messages and reactions that used one show its name again
- **Guests** use them, and cannot add or remove any, or see who added one. The names are the whole workspace's, so a guest sees them all: do
  not name one after something people outside should not know
- **A standard emoji keeps its name.** Nobody can change what `:tada:` means
- **Limits**: PNG, GIF, JPEG or WebP, 512 KB each, 5,000 in a workspace. A still picture is made 128 pixels before it is sent
- **The message box** draws one as its picture however it gets there: chosen, typed out, pasted or in a message being edited (`ui/editor/own-emoji.ts`)
- **The Android app** (`apps/mobile/src/emoji/`, from 0.7.0) draws them and offers them, and cannot add any. Its list is kept on the phone. Its message
  box shows the name: the box takes text at the caret, and no picture

## How it is stored

A message's body is not changed: it holds the words `:party-parrot:`. So search, notifications, Echo, apps over MCP and phones that do not know
about them show the words. A reaction holds the same text in `emoji`. Never put an id or a picture's address in a body.

The picture is in R2 under `tenants/<tenant>/messaging/emoji/<id>`. An id is never reused, so a browser keeps a picture for good. One that was
removed may stay in the browsers that had it.

## From Slack

A person gives a Slack token with `emoji:read`. It is used for one request and never kept or logged. Slack answers names and
addresses; the person chooses, and the server fetches those pictures, from Slack's two emoji addresses only and following no redirect. Keep it
that way: the addresses come from a browser.

## Not from Slackmojis

Its terms (read on 29 December 2026) forbid scripts, copying in bulk and commercial use, so nothing here reads from it. Ask its owners first.
