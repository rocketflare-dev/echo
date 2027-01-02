@KIT.md

## This app

<!-- The app's own guidance. KIT.md (imported above) is the kit's: kit:upgrade replaces it whole.
This file is the app's: an upgrade never changes it. Write below the import, so it is read after
the kit's text; where the app differs from KIT.md, say so here. -->

**Echo** is a team chat app with many separate workspaces; Rocketflare's is the first. It replaces Slack, and
will run at echo.rocketflare.dev. The design is signed off: `docs/design/` holds the decisions, the stages and the
rules for the screens (`DESIGN.md`). Read it before building.

- Domains: `messaging` (channels, direct messages, threads, reactions, mentions, unread state), `fling`, `gantry`, `ask-echo` and `joining`
  (which company's people join which workspace when they sign in: `docs/app/joining.md`)
- The kit's Chat is off, by one switch (`apps/web/src/chat-switch.ts`, `docs/app/chat.md`). Ask Echo is not it. AI uses the kit's own
  settings; with none, Cloudflare Workers AI answers (no Anthropic key on the live site)
- Nobody, platform admins included, may read a private channel or direct message they are not in
  (`docs/design/02-shape.md`, "Private conversations and search"). One owner's switch records Ask Echo questions and answers
  for owners, in a table of its own (`docs/app/at-echo.md`, "Owners reading it"): it adds no exception to the membership check
- Production only, no staging. Publishing a GitHub Release deploys it: `docs/app/releasing.md`. The Worker runs beside the
  database in London and reaches Neon through Hyperdrive (`echo-production`, the `postgres` driver)
- Logs, spans and metrics go to houston when `HOUSTON_API_KEY` is set, all through the allowlist in
  `apps/web/src/observability/houston-filter.ts`: nothing a person typed or named may leave, but the short name of a connected server
  and the names of tools a run holds. Every job that asks a model, and every tool call, is traced, private ones too, never what was read or answered. After changing a log
  line, regenerate its list (`docs/app/houston.md`)
- Browser notifications are the app's own, signed with the secret `WEB_PUSH_PRIVATE_KEY`. The Android app's go through Google with
  `FCM_SERVICE_ACCOUNT`, the iPhone app's through Apple with `APNS_KEY`, both encrypted for the one phone: never put a word in what either is sent.
  `docs/app/notifications.md`, pinned in `apps/web/tests/messaging/api/{android,apple}-push.test.ts`
- Who belongs to the workspace is asked of the database (`requireWorkspaceMember` in `messaging/server/access.ts`), but for the
  plain reads a page makes at once: `requireMemberOfRequest` takes the role the session's own query has just read. Never for a write
  or an agent's tool. Pinned in `apps/web/tests/messaging/api/member-of-request.test.ts`
- Reads a screen starts together go as one request, `POST /api/batch` (`apps/web/src/ui/joined-reads.ts`, `api/routes/batch.ts`), each through
  the whole app with its own checks. A new read asked for beside others joins by its path in `packages/shared/src/batch/index.ts`. Kit edits,
  marked `App edit (Echo)`: `setApiFetch` in kit-ui's `api-client.ts`, and `once` in kit-core's `middleware/auth.ts`, which reads the session
  once for them all. Pinned in `apps/web/tests/messaging/api/batch.test.ts` and `apps/web/tests/ui/joined-reads.test.ts`
- A conversation shows a small copy of each picture, made by Cloudflare Images (`IMAGES`) and kept in R2: `docs/app/images.md`
- "Ann is typing…" (`@rocketflare/shared/typing`) is told to the channel's other members only, and stored nowhere
- A message's body is plain text with Slack-like marks, read and written only by `packages/shared/src/messages/format.ts`:
  `docs/app/formatting.md`
- **Policies, reports, blocking and deleting an account**, for the stores: `docs/app/policies.md`. The addresses are settings, blank for
  a copy someone else runs. A report is the only way an admin reads anything of a private conversation: the one message its reporter
  sent. Anything new that shows or notifies of a message must respect a block. Kit edits, marked `App edit (Echo)`: kit-core's
  `identity/delete-own-account.ts` and what it needs, pinned in `apps/web/tests/messaging/api/delete-account.test.ts`; kit-sdk's
  `aiDestinations` (`policies.test.ts` beside it); the mobile plugin's `underSignIn`. The extensions `login.footer`, `login.sent` and `admin.reports`
  let the app's pages draw messaging's parts
- The Android and iPhone apps are `apps/mobile`, on the `mobile` plugin: `docs/app/mobile.md`. A changed route or live event it uses must keep
  installed phones working; the gate checks it against `apps/mobile/contract.shapes.json`.
  Kit edit: a decision made by Clef is sent as `typesafe` (`sentMethod` in kit-contracts), which phones know, until the mobile plugin
  takes `clef`; `provider` names it. Pinned in `background-work.test.ts`
- The desktop app is `apps/desktop`, on the `desktop` plugin: `docs/app/desktop.md`. It shows the live site and has no browser push,
  so `messaging` tells it what notifies (`ui/notifications/desktop.ts`). Each GitHub Release carries its files
- `apps/web/src/ui/App.tsx` and `pages/Profile.tsx` draw what a unit adds through the extensions `app.root` and
  `account.sections`
- The checkout folder is `quack`; the dev server is on port 3140 (`DEV_PORT` in `apps/web/.dev.vars`)
- `packages/kit-ui/src/components/shell/WebSocketProvider.tsx` is edited: the queries marked
  `meta: { refetchOnSocketOpen: true }` are refetched at the live connection's first opening too, where the kit does it
  only after a loss. A page under a minute old first asks the hub what it missed (`catch_up`; kit edits in `websocketClient.ts` and
  kit-platform-cloudflare's `notifications-hub.ts`) and reads nothing again when that is nothing. An entity goes in `realtime.alone`
  only if its events change no query but its own. Pinned in `apps/web/tests/ui/socket-catch-up.test.tsx` and
  `apps/web/tests/api/hub-catch-up.test.ts`. A unit may also
  take an event itself (extension `realtime.handlers`): `messaging` moves its unread marks from the numbers a nudge
  carries (`channelHintSchema`), with no request, and takes in a new message sent with it, an edit or a reaction
  (`packages/shared/src/messaging/live.ts`). Text goes by name to the members read after the message was saved, never to a guest nor from a community channel. Who loses
  a channel is told so (`removed`), and their app drops what it holds. Pinned in `apps/web/tests/ui/arrivals.test.tsx` and `apps/web/tests/messaging/api/scale.test.ts`
- **The count of waiting approvals** has a root of its own, `agent-interrupt`, nudged when an ask is raised, answered or expires (kit edits:
  `nudgeInterrupts` in kit-agents' `interrupts/internal/interrupts.ts`, `agentRuns.awaiting` in kit-ui). Never put it back under `agent-run`, which is nudged
  at every row a run writes. Pinned in `apps/web/tests/ui/approvals-count.test.tsx` and `apps/web/tests/messaging/api/echo-tools.test.ts`
- **Performance**: `docs/app/performance/index.html` is the review and every saved run. `pnpm load` compares a working copy
  with the last one. Run it after changing how a message is sent, nudged or read; `--save "<name>"` keeps the run. Never
  edit the page: its words are in `review.mjs` beside it
- kit-core's sign-in is edited: a unit may say which workspace a proved email address belongs to
  (`addressJoining`, in `units/units.ts` and kit-sdk's `plugin-types.ts`). `identity/address-joining.ts` (new)
  writes the membership and holds every refusal; `sign-in/{magic-link,oauth}-sign-in.ts`, `identity/admission.ts`,
  `admin/internal/admin.ts` and `org/internal/tenant-creation.ts` call it. Pinned in
  `apps/web/tests/joining/api/joining.test.ts`
- `pnpm gate` runs typecheck beside the tests from eight cores up (kit edit: `stepsSideBySide` in kit-tools' `gate/gate-lib.mjs`, `bin/gate.mjs`), until
  the kit does. Pinned in the package's own `gate.test.ts` and `timings.test.ts` (`pnpm test --kit kit-tools`)
- **Private conversations in the knowledge index** (`docs/design/02-shape.md`) are kit edits, marked `App edit (Echo)`
  and pinned in `apps/web/tests/messaging/api/private-index.test.ts`. `messaging` is a members-only unit: admin rights and
  ownership open nothing in it, and a reader's current membership is asked of the database on every read
  - kit-core `permissions/internal/access-sql.ts` holds the rule. `org/internal/groups.ts` and
    `identity/sessions/internal/sessions.ts` hide group types named `system:…` from every list, session and write
  - kit-ai `knowledge/documents/{document-visibility,documents,reindex}.ts` and `knowledge/home-knowledge.ts` apply it, and
    leave conversations out of the Documents and Search pages, their counts and Home. `knowledge/facts/internal/extract.ts`
    reads no facts from them.
  - kit-agents `runs/run-actions.ts` lists Echo to owners and admins (`background-work.test.ts`);
    `runs/internal/visibility.ts` and `evals/evals.ts`: a run in `messaging` is its requester's alone, and only
    the asker may export an assistant answer. Of others' runs owners and admins get an outline
    (`runs/internal/outline.ts`): who, when, how it ended, tools, tokens and cost, written out field by field and never the words
    or the conversation. Pinned in `run-outlines.test.ts`
- **Guests** (`docs/app/guests.md`): a person from outside, in the channels they were invited to, by the confined role `guest`. A guest reads a
  public channel only while in it, so ask `mayRead` (`messaging/server/community/open.ts`), never `kind === 'public'` alone. Nothing is learned from their words (`by_guest`; `taught` in `facts/stretch.ts`). Where a guest reads the answer Echo uses that
  conversation alone. Kit edits, listed there: live updates, files and member-sent invitations for a confined role. Pinned in
  `apps/web/tests/messaging/api/{guests,guest-kit,echo-guests}.test.ts`
- **Community channels** (`docs/app/community.md`): anyone on the internet joins one from its page, `/community/<slug>`, by emailed link, as a
  guest held to it. Stored `private` with `is_community` and sent to members as public, so never compare `kind` to say who reads a channel: ask
  `messaging/server/community/open.ts`. There a changing tool of Echo's always asks. Turnstile guards the emailed link, on only with both its
  keys. Kit edits, listed there: `linkJoining`, inviting a guest as a member. Pinned in
  `apps/web/tests/messaging/api/{community,community-echo,joining-page,turnstile,guest-to-member}.test.ts`
- **The workspace's own emoji** (`docs/app/custom-emoji.md`): in a body or a reaction one is only its name, `:party-parrot:`, never an id. Settings → Emoji opens Settings to members, so every other section carries its own guard. Pictures
  from Slack are fetched from Slack's emoji addresses alone. Pinned in `apps/web/tests/messaging/{api,ui}/custom-emoji*.test.ts*`
- **Who is active, and statuses** (`docs/app/presence.md`): a guest is told only of people they share a conversation with, and someone who appears
  offline is told of as anyone away is. Rows read what `PresenceKeeper` holds and never fetch. Pinned in `apps/web/tests/messaging/{api,ui}/presence.test.ts*`
- **Echo from other apps**, over the kit's MCP server (`docs/app/mcp.md`): messaging's tools call the services the pages call, which take a
  `PersonCtx` and ids as arguments for that. A post from an app is refused where a guest reads and never asks Echo (`fromApp`). Pinned in
  `apps/web/tests/messaging/api/mcp.test.ts`
- **Apps that post** (`docs/app/apps.md`): an app has a key and channels, and is nobody. A message of one has `app_id` and no author, so whatever reads
  authors must allow for that; one with a card keeps it whole as words in `body`. An app's words are only words (`withoutTokens`), and Echo asks before changing
  anything once it has read some. GitHub and Linear are ready-made. The SDK `packages/echo-sdk` is published from here by the tag `sdk-v…`: never make a
  GitHub Release of it. A card marked `waiting` is on Home for its whole channel until the app settles it. Kit edit: `ToolCallInfo.appName`, for "via Claude".
  Pinned in `apps/web/tests/messaging/api/{apps,app-services,echo-apps,mcp,waiting-cards}.test.ts`
- **Fling** (`docs/app/fling.md`): the domain `fling`, one a workspace, each person connected once. All of it is asked of Fling as the person
  looking and kept nowhere: never use one person's connection for another, nor put a card's words in a message. Cards come under a message by the
  extension `messages.link-cards`. A fling in the page is sandboxed: never `allow-top-navigation`. Kit edits, listed there: `requestIntegrations`,
  `integrationStanding`, `ctx.framePage`, `holdFrame`. Pinned in `apps/web/tests/fling/{api,ui}` and `tests/ui/shell/panel-flings.test.tsx`
- Kit edit: the test kit's `fakeVendor` ends a call when its caller gives up, as a real `fetch` does, so no late answer writes in the middle of another
  test. Pinned in kit-integrations' `integrations-testkit.test.ts` and `apps/web/tests/fling/api/fling.test.ts`
- **Gantry** (`docs/app/gantry.md`): the domain `gantry`, as Fling is: one a workspace, each person by their own connection. Buttons under its cards
  and links come only from what Gantry says this person may do. Echo's calls ask for no approval, so what ends, starts or spends confirms on screen
- **Search** is the kit's (`/api/search`, ⌘K and `/search`). Messaging's lists are `messaging/server/search/lists.ts`; `src/kit.ts` puts its
  people in the place of the kit's and keeps agents for admins. Threads are found as messages, never as documents. Installed phones ask
  `/api/global-search` (`api/routes/phone-search.ts`): keep it. Kit edits: `tabNames` in kit-ui's `SearchView`, three icons and
  the extension `search.icons` in `search-parts.tsx`. Pinned in `apps/web/tests/messaging/{api,ui}/search.test.ts*`
- **Home, decisions and earlier answers** (`docs/app/noticing.md`): Clef answers typed questions about what is said and writes nothing. Answers go by `decisions/standing.ts`: one replaced or past its `last_day` is no answer. Home reads
  private conversations too, for each of their members alone, until they, or an owner or admin for the workspace, turn it off: no admin, tool, search or log may read `messaging_home_items`. Words
  reach a person only through `messaging/server/noticing/shown.ts`. How sure Echo must be before it answers from an earlier answer or a fact,
  and how often a day, are settings (`earlier-answers/steps.ts`): measure before changing a limit. Kit edit: `clef-only.ts` in kit-ai, so private text goes to Cloudflare and no other company. Earlier answers and decisions read public channels
  alone, so they ask the workspace's own decision model (`decisions/workspace.ts`) and its chat model words them: name no model there.
  Pinned in `apps/web/tests/messaging/api/{noticing,home,decisions,noticed-decisions,earlier-answers}.test.ts`
- `Layout`'s `navPanel` draws Echo's one navigation panel (`apps/web/src/ui/shell/EchoPanel.tsx`) in place of the kit's
  side nav. Pinned in `apps/web/tests/ui/shell/panel.test.tsx`
- **Echo, the assistant** (`docs/app/at-echo.md`) is an agent of `messaging` that replies in the thread. Ask Echo is a
  person's own direct message with it, where each question starts a thread and it reads what they may read. As @echo
  elsewhere it searches public channels and the conversation it was asked in, by code and never by its prompt. The
  `ask-echo` domain is the one switch for both
  - It uses connected services as the asker. An answer that used their own account is theirs alone where others read
    (`private_to_user_id`), until they choose Show to channel; the web, or a connection the whole workspace shares, is open. Decided
    by code from the calls made: anything new that reads `messaging_messages.body` must respect it (`docs/app/at-echo.md`).
    Pinned in `apps/web/tests/messaging/api/echo-tools.test.ts`

- **Google** is the plugin `packages/plugin-google`: each person connects their own account. Its secrets are `GOOGLE_APPS_CLIENT_ID` and
  `GOOGLE_APPS_CLIENT_SECRET`, not sign-in's `GOOGLE_CLIENT_ID`; `/google-setup` sets them up. An admin may save the workspace's own client
  in Settings instead (`apps/web/tests/messaging/api/google-own-app.test.ts`). A service's own question is shown on Echo's
  Approve card (`docs/app/at-echo.md`), pinned in `apps/web/tests/messaging/api/echo-google.test.ts`
- A person chooses for the tools of their own connection, looser than the admin too, but never over Off. Always allow on Echo's card
  is saved as the same choice (`alwaysAllowOwnTool`)
- **Echo reads the Knowledge base** and the facts kept from its documents, only what is open to the whole workspace where others
  read the answer: `docs/app/knowledge.md`. What facts are kept about is `apps/web/src/ask-echo/server/facts.ts`; never from a private conversation. The kit's new document reads leave conversations out by `libraryScope` and `readable` in kit-ai (kit edits).
  Pinned in `apps/web/tests/messaging/api/echo-documents.test.ts`
- **Facts are found by meaning** (kit edits: kit-ai's `facts/nearest.ts`, table `knowledge_fact_vectors`, job `knowledge.reindex-facts`, the button in Settings →
  Facts): `docs/app/knowledge.md`. Pinned in `apps/web/tests/messaging/api/facts-by-meaning.test.ts`
- **Facts from public channels** (`messaging/server/facts/`): read after 15 quiet minutes or at 50 unread, or when asked ("@echo remember
  this"), which saves at once and links to where the asker or an admin can correct it. The stretch read is a document that nobody can open: only readers of facts see it. Never private
  channels or direct messages. Kit edits, pinned in `apps/web/tests/messaging/api/chat-facts.test.ts`: kit-core's `AccessScope.chatFacts` and
  `forMembers`, kit-ai's `facts/{chat,given-facts,state}.ts` (chat never replaces a document's fact), given facts may use undeclared keys and the
  `askedOnly` type `ask-echo.other`, `facts/links.ts` links a person's organisation to the one customer, partner or competitor of that name
  (`linksTo`), `SOURCE_TRUST` ends with `chat` (a kit-ai
  test of its own expects otherwise), kit-ui's links to `/said/<fact>`: `docs/app/knowledge.md`
- **A document sent in a message** can be added to the Knowledge base. From a private conversation it is its members' alone, by the
  rule that guards threads (kit edit `AccessScope.conversationFiles`): `docs/app/knowledge.md`, pinned in
  `apps/web/tests/messaging/api/file-knowledge.test.ts`
- **Web search** is the plugin `packages/plugin-web-knowledge`: Settings → Integrations → Web search holds the key and says for each tool
  Always allow, Needs approval or Off. Pinned with Echo in `apps/web/tests/messaging/api/echo-web.test.ts`

The kit's guidance is `KIT.md`, imported above; an agent that does not follow `@` imports reads
it first. This file is the app's own: what the app is, its domains, its ports, and where it differs
from the kit.
