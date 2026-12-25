@KIT.md

## This app

<!-- The app's own guidance. KIT.md (imported above) is the kit's: kit:upgrade replaces it whole.
This file is the app's: an upgrade never changes it. Write below the import, so it is read after
the kit's text; where the app differs from KIT.md, say so here. -->

**Echo** is a team chat app with many separate workspaces; Rocketflare's is the first. It replaces Slack, and
will run at echo.rocketflare.dev. The design is signed off: `docs/design/` holds the decisions, the stages and the
rules for the screens (`DESIGN.md`). Read it before building.

- Domains: `messaging` (channels, direct messages, threads, reactions, mentions, unread state), `ask-echo` and `joining`
  (which company's people join which workspace when they sign in: `docs/app/joining.md`)
- The kit's Chat is off, by one switch (`apps/web/src/chat-switch.ts`, `docs/app/chat.md`). Ask Echo is not it. AI uses the kit's own
  settings; with none, Cloudflare Workers AI answers (no Anthropic key on the live site)
- Nobody, platform admins included, may read a private channel or direct message they are not in
  (`docs/design/02-shape.md`, "Private conversations and search")
- Production only, no staging. Publishing a GitHub Release deploys it: `docs/app/releasing.md`. The Worker runs beside the
  database in London and reaches Neon through Hyperdrive (`echo-production`, the `postgres` driver)
- Logs, spans and metrics go to houston when `HOUSTON_API_KEY` is set, all through the allowlist in
  `apps/web/src/observability/houston-filter.ts`: nothing a person typed or named may leave. After changing a log line,
  regenerate its list (`docs/app/houston.md`)
- Browser notifications are the app's own, signed with the secret `WEB_PUSH_PRIVATE_KEY`: `docs/app/notifications.md`
- A conversation shows a small copy of each picture, made by Cloudflare Images (`IMAGES`) and kept in R2: `docs/app/images.md`
- "Ann is typing…" (`@rocketflare/shared/typing`) is told to the channel's other members only, and stored nowhere
- `apps/web/src/ui/App.tsx` and `pages/Profile.tsx` draw what a unit adds through the extensions `app.root` and
  `account.sections`
- The checkout folder is `quack`; the dev server is on port 3140 (`DEV_PORT` in `apps/web/.dev.vars`)
- `packages/kit-ui/src/components/shell/WebSocketProvider.tsx` is edited: when the live connection opens, it
  refetches the queries marked `meta: { refetchOnSocketOpen: true }`, and a burst of events runs one refetch
  at a time instead of cancelling each other's. Pinned in `apps/web/tests/ui/socket-catch-up.test.tsx`. A unit may also
  take an event itself (extension `realtime.handlers`): `messaging` moves its unread marks from the numbers a nudge
  carries (`channelHintSchema`), with no request, and takes in a public channel's new message sent with it
  (`ui/messages/live.ts`). Text goes to the channel's members only, and never for a private channel or direct message. Pinned in `apps/web/tests/ui/arrivals.test.tsx`
- `packages/kit-ui/src/streams/internal/websocketClient.ts` is edited: after a release each tab reconnects at its own
  moment within five seconds. Pinned in the package's `tests/ui/websocket-client.test.ts`
- **Performance**: `docs/app/performance/index.html` is the review and every saved run. `pnpm load` compares a working copy
  with the last one. Run it after changing how a message is sent, nudged or read; `--save "<name>"` keeps the run. Never
  edit the page: its words are in `review.mjs` beside it
- `packages/kit-ui/src/hooks/useNavBadges.ts` is edited: a badge declared by a unit is refetched when the live
  connection opens. Pinned in `apps/web/tests/messaging/ui/mentions.test.tsx`
- kit-core's sign-in is edited: a unit may say which workspace a proved email address belongs to
  (`addressJoining`, in `units/units.ts` and kit-sdk's `plugin-types.ts`). `identity/address-joining.ts` (new)
  writes the membership and holds every refusal; `sign-in/{magic-link,oauth}-sign-in.ts`, `identity/admission.ts`,
  `admin/internal/admin.ts` and `org/internal/tenant-creation.ts` call it. Pinned in
  `apps/web/tests/joining/api/joining.test.ts`
- `packages/kit-core/src/files/files.ts` is edited: a file that belongs to a unit's record is served `private, no-cache`,
  so a deleted one stops opening at once, and a name that is not ASCII goes in `filename*`. Pinned in
  `apps/web/tests/messaging/api/files.test.ts`
- **Private conversations in the knowledge index** (`docs/design/02-shape.md`) are kit edits, marked `App edit (Echo)`
  and pinned in `apps/web/tests/messaging/api/private-index.test.ts`. `messaging` is a members-only unit: admin rights and
  ownership open nothing in it, and a reader's current membership is asked of the database on every read
  - kit-core `permissions/internal/access-sql.ts` holds the rule. `org/internal/groups.ts` and
    `identity/sessions/internal/sessions.ts` hide group types named `system:…` from every list, session and write
  - kit-ai `knowledge/documents/{document-visibility,documents,reindex}.ts` and `knowledge/home-knowledge.ts` apply it, and
    leave conversations out of the Documents and Search pages, their counts and Home. `knowledge/facts/internal/extract.ts`
    reads no facts from them. kit-ai's own `retrieval-reads.test.ts` counts one more round trip for an admin's search
  - kit-agents `runs/internal/visibility.ts` and `evals/evals.ts`: a run in `messaging` is its requester's alone, and only
    the asker may export an assistant answer
- GLM 5.3's thinking level is a kit edit, marked `App edit (Echo)`: kit-contracts `ai/internal/models.ts`, kit-ai
  `models/internal/client.ts` and `models/providers.ts` send Workers AI's `reasoning_effort`, so Settings, AI offers it and an
  agent's `modelCall.reasoning` works. Pinned in `apps/web/tests/messaging/api/echo-agent.test.ts`
- `packages/plugin-global-search` is edited: a claimed source ending in `:` matches as a prefix, so threads are found as
  messages and never as documents. Pinned in `apps/web/tests/messaging/api/search.test.ts`
- `packages/kit-ui/src/components/shell/Layout.tsx` is edited: a `navPanel` prop draws Echo's one navigation panel
  (`apps/web/src/ui/shell/EchoPanel.tsx`) in place of the kit's side nav. Pinned in `apps/web/tests/ui/shell/panel.test.tsx`
- **Echo, the assistant** (`docs/app/at-echo.md`) is an agent of `messaging` that replies in the thread. Ask Echo is a
  person's own direct message with it, where each question starts a thread and it reads what they may read. As @echo
  elsewhere it reads public channels and the conversation it was asked in, by code and never by its prompt. The
  `ask-echo` domain is the one switch for both

The kit's guidance is `KIT.md`, imported above; an agent that does not follow `@` imports reads
it first. This file is the app's own: what the app is, its domains, its ports, and where it differs
from the kit.
