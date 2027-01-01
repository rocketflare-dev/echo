# Fling

A workspace's Fling inside Echo: a person's flings and those shared with them, cards under links, the fling itself in the page, and a
fling's updates in a channel. The routes and shapes: the header of `packages/shared/src/fling/index.ts`. The domain is `apps/web/src/fling`.

## Setting it up

1. Whoever runs the Fling sets `EMBED_ORIGINS=https://echo.rocketflare.dev` (Fling's own deploy guide, "Embedding") and `webhooks`. A
   Fling without one of them still works; Echo asks what it can do (`/.well-known/fling`) and leaves the rest out
2. An admin adds Fling in Settings → Integrations, with its address. One a workspace
3. Each person connects once, from Flings or My connections. There is no client id or secret: Fling's own server describes the sign-in

A local Echo cannot connect: Fling learns who an app is from a page at its public address. Try it on the live site, or with the page's
answers made up, as the tests do.

A Fling added by hand as an AI tool connection should be removed then, or Echo has each tool twice.

## Who sees what

**Everything is asked of Fling as the person looking, and Fling decides.** Echo never uses one person's connection for another, and keeps
no copy. A fling that is missing, archived or not theirs gives the same answer.

- A card is not part of the message. Each reader's browser asks for its own, so nobody is shown what they may not open, and nothing of a
  fling is stored, sent live, indexed or read by the assistant. Whoever cannot open it sees the plain link
- A guest sees plain links, and no Flings
- Pictures come through Echo (`/api/fling/thumbnail`) and only the reader's browser keeps them
- A fling's name never reaches a log line: `requestLogPath` in kit-core takes it out
- Disconnecting ends the access at Fling (`revoke` in `server/integration.ts`), and what is open in a frame with it. A Fling with a
  sign-in server of its own cannot be told, and its frame ends within 12 hours

## Cards

Messaging offers the extension `messages.link-cards`: a component given the `links` of one message, or a posted card's own link with the `card`,
which Fling leaves alone. Fling's is `ui/cards/FlingCards.tsx`.
Links written as code are left out (`linksOf` in `messages/format.ts`). Three a message at most, one request for all on the screen, kept
five minutes. The space is held from the start, so messages do not jump. A conversation with no links asks nothing of Fling.

## A fling in the page

`/flings/<name>` holds `/api/fling/frame`, a page of Echo's server, which holds the fling. Two frames, so that Echo's own policy goes on
allowing no other site: only that small page's does, and it names this workspace's Fling and its sites alone (`ctx.framePage`).

Fling gives an address that works once and starts a sign-in for that frame only: it views and reviews, and can do nothing else. Sites are
pages people wrote, so the frame is sandboxed. **Never add `allow-top-navigation`**: a fling could then replace Echo. When the browser
refuses the frame's cookie, or the sign-in has ended, Fling says so by message; the frame is loaded once more, and then *Open in Fling* is
offered. The desktop app must be told of the frame first: `docs/app/desktop.md`.

## Updates in a channel

*Post updates* on a fling you own makes an app in the channel and a webhook on the fling: `docs/app/apps.md`. Everyone in the channel sees
them, whether or not they can open the fling, and the form says so. Suggested edits and form answers start off.

## In the search box and for the assistant

⌘K asks Fling for at most a second and leaves flings out when it does not answer. The assistant uses Fling's tools as the asker: reading
runs, everything that changes something asks first. Fling's admin tools are not offered.

## Kit edits, marked `App edit (Echo)`

| Edit | Where |
|---|---|
| `requestIntegrations`, `integrationStanding`: a page may use the reader's own connection | kit-sdk `integrations.ts`, kit-integrations `client/acting.ts` |
| `ctx.framePage(origins)`: one answer may frame the origins it names | kit-core `http/middleware/security-headers.ts`, `http/types.ts`, kit-sdk `http.ts`, kit-testkit `unit.ts` |
| A unit's own icon in search, by the UI extension `search.icons` | kit-ui `components/search/search-parts.tsx` |
| A fling's name kept out of the logs | kit-core `http/middleware/request-log.ts` |
| A declared tool may be `optional`: a Fling lists some by its settings (`fling_keep` only where sites are archived by themselves) and few to a guest, and Settings calls that no problem | kit-integrations `define.ts`, `client/mcp-declared.ts` |
| `holdFrame` and the bridge call `frame` | plugin-desktop |

Pinned in `apps/web/tests/fling/{api,ui}`. The Android app has none of this but the updates' cards: a link there stays a link.
