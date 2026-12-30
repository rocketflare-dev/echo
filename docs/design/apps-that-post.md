# Apps that post into Echo: webhooks, cards, an SDK, a Rocketflare plugin, and Houston's alerts

## Context

Echo's backlog held two ways for other systems to reach it.

- **MCP is done** (0.18.0): list, read, create a channel, post, ask Echo, get the answer. It acts as a *person*. Nothing here changes it
- **Incoming webhooks (Stage 6) and link previews (Stage 12) were designed and never built**

The owner also wants something richer than a webhook: an Echo plugin for Rocketflare apps, with a TypeScript SDK, so an app can post cards,
and later forms and previews, with very little code. **Houston** (`~/work/houston`, not a Rocketflare app) is to be an early user, for its alerts.

**Decided by the owner, 30 December 2026**

| Question | Answer |
|---|---|
| First release | Webhooks, cards, SDK, plugin, and Houston's alerts. Buttons only open links. Forms and previews follow |
| Who adds an app | Owners and admins, in channels they can read; also whoever manages a private channel's settings, in that channel |
| SDK | A small npm package of its own, `@rocketflare/echo`, published from Echo's repository, not the kit's. This replaces "inside the plugin only", since Houston cannot install a plugin |
| Previews | From connected apps, and perhaps a card service of our own for public pages (see "Later") |

**Settled in the grilling. Where these differ from the text below, these win**

1. **The plugin stays in, and RocketCRM (`~/work/rocketcrm`) is its first user.** Its kit, 1.20, has what the plugin needs
2. **A discovery run posts one digest card**: the search, how many are new, the top five with scores and links. People decide in RocketCRM. Deciding on a lead inside
   Echo, with the reason for a dismissal, becomes the first use of forms
3. **An app may interrupt people only if allowed.** Channels start on "mentions only", so an ordinary app post notifies nobody. An app has a switch, "May notify everyone in the
   channel", off at first. A post may then say `urgent: true`, which counts as a mention for everyone there. A few an hour for each app; beyond that they arrive as ordinary messages. Muting
   and quiet hours still win. Houston marks new firing alerts urgent, and nothing else. It has its own path for what must wake someone
4. **What Echo reads from an app is marked, by code, for the model and for the code.** The model gets it wrapped and named as an app's, possibly written by outsiders. A run that has read any then asks
   before every tool that changes something, even one on Always allow. The card's `why` says so and names the app: "You set this to Always allow. Echo is asking this time because…". It does not offer Always allow. Reading never asks

5. **Scheduled discovery is a separate project, straight after.** The plugin's first message in RocketCRM is a firm moving stage (`crm.firm.stage_changed`), for chosen stages
6. **Posting as a person**: "via Claude" and cards on `messaging_post` are in this release. `echoAs()` in the SDK and `asPerson()` in the plugin wait for a real "Share to Echo" button
7. **Admins see every app, never the name of a private channel they are not in**: "posts in a private channel you're not in", who added it, whom to contact (`removersOf`: the creator, or whoever has
   been in it longest), when it last posted, and Revoke. The person adding it is told that admins see this, the app's name included
8. **The Android app draws cards as this project's last step**, after real alerts: cards, the "App" and "via" labels, no profile or block on an app's message. Until then a phone shows the card as text

9. **Houston**: the owner lands the MCP branch and the uncommitted monitor work first. Part 4 starts from a clean `main`
10. **Smaller defaults**: replacing a key offers "stop the old one now" (it leaked) or "keep it for 24 hours" (so no alert is lost while it is changed). The app's posts can be deleted by whoever may delete Echo's
    messages there, and by the app. An app that is refused 429 loses nothing from Houston's side but that message: the next reminder makes the card again by its `key`

11. **Ready-made apps: GitHub and Linear, with their own cards**, one for each pull request or issue, changed in place. The person chooses which events post. Not Notion yet: its integration
    webhooks carry only ids, and its automations whatever properties a person picks

## The shape

**One new thing: an app.** It has a name, a picture, one secret, and the channels it may post to. A webhook is an app with one channel. The same
secret opens two doors:

| Door | For | Address |
|---|---|---|
| Slack-style | anything that can already post to Slack | `POST /api/hooks/messaging/apps/:appId/slack?key=…` |
| Echo's own API | the SDK, or any HTTP client | `/api/hooks/messaging/apps/v1/…`, `Authorization: Bearer …` |

The key goes in the query string, not the path, because `wrangler.toml` redacts query strings from logs (`redact_query_string`) and logs paths.

**Who a message is from**

| The SDK connects with | Shown in Echo as | Good for |
|---|---|---|
| an app's key | the app: its own name and picture, marked "App" | alerts, events, jobs: nobody is there |
| a person's own sign-in, over Echo's MCP server | that person, with "via Houston" beside the time | something a person did, such as pressing Share |

**Where the key comes from, and what it is**
- Made in Echo: Settings → Apps → Add app (owners and admins), or a private channel's settings → Apps (whoever manages it). Name, picture, channels; then the key is shown once
- It stands for that one app, in one workspace, with its list of channels. It is not a user: no address, role, membership or profile, and it reads nothing
- Name and picture are set in Echo and cannot be changed by the SDK. Another identity is another app, with a key of its own
- Who made it is recorded and shown in the app's details, never as the author. The app goes on working when they leave
- A new key replaces the old, at once or after 24 hours (10 above). Revoking the app stops it, and its old messages keep their name

An app's key can never post as a person, nor name one as the author. That needs the person's own sign-in.

**The Slack-style door: paste the address where a Slack webhook address goes, and it works**
- Takes what Slack's incoming webhooks take: JSON, or a form with `payload=`; `text`, `blocks` and `attachments`; `<url|words>`, `*bold*`, `&amp;`. It answers `200` with the plain text `ok`
- Refuses as Slack does: `no_text` and `invalid_payload` (400), `no_service` (404, for any wrong or revoked address), and 429 with `Retry-After`
- Headings, sections, fields, link buttons, context and attachment colours become a card. What Echo cannot draw is left out, and its text kept where it has some
- As with Slack's current webhooks, `channel`, `username` and icons in the message are ignored: the app's own are used
- Not the same: pictures are links, `@channel` is only words, and `thread_ts` is ignored because Slack's webhooks never give one out
- It cannot help a tool that insists on `hooks.slack.com`, as Houston does today
- It is not Slack's Web API: a bot that calls `chat.postMessage` does not work here

**Echo's own API**
- `GET /me`: the workspace, the app and its channels (the plugin's connection check)
- `POST /messages`: `{ channel?, text?, card?, key?, threadKey? }`. No `channel`: its only one, else 400
  - `key` is the app's own name for a message, such as `deploy-42`. Posting the same `key` again **updates** it, so a retry never posts twice
  - An update is quiet: nothing turns unread and nobody is notified. An app that wants attention posts a new message
  - `threadKey` replies under the message with that key
- `DELETE /messages/:key`: the app's own only
- An app can read no conversation

**A card** (`packages/shared/src/cards/index.ts`, zod): `title`, `url`, `text` (Echo's marks), `icon` (one of ours, by name), `source` (the repository, project or team, shown first), `status` (`label`, and a tone: good, warning, bad, info, done or neutral), up to 10 `fields`
(name, value, optional link), up to 5 link `actions`. Only `text` reads marks; everything else is shown as typed. Links are `https` only. No pictures from other sites in this release: every reader's browser would load them.

## Part 1: Echo (one branch, one PR)

**Data** (`apps/web/src/messaging/db/schema.ts`, one generated migration)
- `via_app` on `messaging_messages`: the name of the connected app a person posted through
- `messaging_apps`: name, picture, who added it, SHA-256 of the secret, last used, revoked at. Never deleted while messages name it
- `messaging_app_channels`: app, channel, who added it
- On `messaging_messages`: `app_id`, `app_key`, `card`. Unique on tenant + channel + app + key. A check that a message has at most one of author, app and Echo

**Server** (new folder `apps/web/src/messaging/server/apps/`)
- `rights.ts`: who may add. Reuse `readableChannel` (`access.ts`) and the `rightsIn` rule in `channels/settings.ts`; a community channel follows its `canEdit`. Guests never
- `service.ts`: create, rename, new secret (shown once), add or remove a channel, revoke
- `post.ts`: one short transaction under the channel's lock, on the model of `community/welcome.ts`. Reuse `takeReply`, `nudgeArrived`, `queuePush`, `queueThread`.
  `lockAndTake` and `addMentions` take a `PersonCtx`, so split out the part that needs no person, and leave `sendMessage` behaving as now
- `slack.ts`: Slack's payload to a card, as described above. Pure, tested on payloads recorded from real tools (Grafana, Sentry, GitHub Actions, Uptime Kuma)
- `public-routes.ts`: its own nested `publicMounts` entry in `messaging/index.ts`, so posts do not share the sign-in pages' limit. A second limit per app, answered 429 with `Retry-After`. On Echo's own API a wrong key and a revoked app get one identical 401

**Rules, each pinned by a test**
- An app's post **never asks Echo**, and `@channel` in it is only words. It may mention a person by address, `<@ann@example.com>`; an address that is not a member of the channel stays plain text
- Facts, Home, noticed decisions and earlier answers read people's words only, so app messages are left out: `facts/stretch.ts`, `facts/read-chat.ts`, `noticing/{shown,stretch,marks}.ts`, `earlier-answers/{threads,job}.ts`
- Search and Echo do read them, under the channel's own rules, named as an app's (`echo/thread.ts`, `echo/search.ts`)
- Where guests or community members read, posting is allowed, and the screen that adds the app says who will see it
- An admin's list has every app. For a private channel they are not in, it gives a contact and never the name (7 above)
- Nothing typed or named reaches houston. Regenerate the log-line list

**What readers see**
- `messageSchema` gains optional `app` and `card`. `author` carries the app's id, name and picture, so installed phones show the right name and not "Someone who left"
- `body` always holds the whole message as text, made from the card when there is one. Phones, search and notifications work with no app release. `extras.ts` and `store.ts` build it
- `MessageRow.tsx`: an "App" label beside the name, no profile, no block; `ui/apps/MessageCard.tsx` draws the card
- Settings → Apps for admins, and an Apps section in `ChannelSettingsView.tsx` that every reader of the channel sees and managers can change. After adding: the Slack-style address, the key, and a `curl` line to copy
- Known gap until the next Android release: "View profile" and "Block" on an app's message fail there with an ordinary error. Record the new shapes (`docs/app/mobile.md`)

**Docs**: `docs/app/apps.md` (the HTTP API with examples), a pointer in `CLAUDE.md`, `CHANGELOG.md`, `03-glossary.md`, `slack-parity.md`; in `04-stages.md` split Slack import from Stage 6 and add the later releases below.

## Part 2: the SDK (`packages/echo-sdk` in Echo's repository, published as `@rocketflare/echo`)

Plain TypeScript over `fetch` with no dependencies, for Workers and Node. It lives beside the contract, and a test in Echo checks its types against the zod schemas.

**As an app**, with its key:

```ts
// The key of the app "Deals", made in Echo. Every message is from "Deals".
const echo = createEcho({ url, key })
await echo.post({
  channel: 'deals', key: `deal-${deal.id}`,
  card: card(deal.name).link(deal.url).status('Won', 'good').field('Value', '£12,000').open('Open deal', deal.url),
})
```

**As a person (later, not in this release)**, it speaks to Echo's MCP server with an access token the calling app already holds for them:

```ts
const mine = echoAs({ url, token: () => accessTokenFor(user) })
await mine.post({ channelId, card })
```

- It calls the existing `messaging_post` tool, so **no new kind of sign-in and no change to what an MCP token opens**: the kit accepts that token at `/mcp` alone, and this keeps it so
- `messaging_post` gains optional `card` and `key` (a retry posts once), and the message gains "via" and the connected app's name. Today nothing marks such a post. The tool does not know
  the connection's name yet, so this is probably a small kit edit
- Today's rules stay: only where they may post, never where a guest reads, never asks Echo, and an admin must have allowed the posting tool
- **Each app needs the person to sign in to Echo once for that app.** It cannot borrow the sign-in that Claude or another app holds. The SDK takes a token and does not run the sign-in itself
- A Rocketflare app needs none of this by hand: where a person has connected Echo's MCP server there, the kit holds their sign-in, and `ctx.integrations.mcp('echo')` posts as them
- Houston's alerts use an app's key, since nobody is there. "Share to Echo" on a chart or issue, as the person, would be a later step there

- `post`, `remove`, `me`, the `card()` builder, and `escape()` for untrusted words going into `text`
- A time limit on each call. It tries again on 429, 5xx and a lost connection only when there is a `key`, so it never posts twice
- Errors carry a code and never the key

**Publishing it** follows Houston's `publish-otel.yml`: a new `.github/workflows/publish-sdk.yml`, npm trusted publishing with no token stored, MIT licence.
- It has its own version and its own tag, `sdk-v0.1.0`, so it is released apart from Echo. **Push the tag only, never make a GitHub Release of it:** any published Release starts Echo's deploy
- It has a GitHub environment of its own, `npm`, which holds none of the live site's credentials
- npm lets a package trust a workflow only once the package exists, so the owner publishes the first version by hand, then turns that on
- The gate builds it and tests the packed file, so a broken package is found before a tag. `docs/app/releasing.md` gains these steps
- The server may be older or newer than the SDK: fields are only ever added, and Echo ignores ones it does not know

## Part 3: the plugin (`~/work/rocketflare-plugins/plugins/echo`, one PR)

Start from the layout of `plugins/web-knowledge`. It depends on `@rocketflare/echo` and adds what a Rocketflare app needs around it.

- **An integration**, `defineIntegration` with `apiKeyAuth` and an admin-entered `baseUrl`: an admin pastes Echo's address and key; `GET /me` checks them and names the workspace
- **Messages on events**, through the kit's `outbound` slot with `target: 'admin'`. It already has retries, a log, Replay and a switch for each message. The app lists its own in the scaffolded file:
  `messages: { deal_won: on('deals.won', 'When a deal is won', event => ({ … })) }`
- **`echoFor(ctx)`** posts as the app from a job or service
- An **`echo_post` tool** for the app's agents, which needs approval unless an admin says otherwise

## Part 4: Houston's alerts (`~/work/houston`, one PR)

Houston sends monitor and issue alerts through one function, `deliver` (`worker/lib/monitors/notify.ts`), to a channel whose kind is `email` or `slack`. **`echo` becomes a third kind.** No plugin and no webhook.

- **Channel**: `{ kind: 'echo', url, key, channel? }` in `channels.ts` and `store.ts`. The key is write-only and shown as a hint, as Slack's address is. Saving calls `me()` first, so a wrong key is refused at once.
  The address must be `https` and a public host, and an error never repeats what the address answered: today only Slack's host is allowed, and Echo can run anywhere
- **Message**: `Message` gains `echo`, made beside `slack` in `formatNotices`, `formatIssueNotices` and `testMessage`
- **Monitor card**: name, project, status (Firing, Resolved, No data), each group with its value, the threshold and window, and buttons to Explorer and the monitor
- **Better than Slack today: one card for each alert, kept up to date**

| What happens | In Echo |
|---|---|
| Starts firing | a new card |
| Another group fires, or a reminder is due | the card is updated, and a short new message says so, because an update is quiet |
| Resolved | the card turns to Resolved, with a reply in its thread |
| Fires again later | a new card |

  The `key` is the monitor and when this alert began, so `monitor_state` gains `alert_since`: set when the first group opens, cleared when none is open
- **Issue card**: one per project and run, up to 10 issues as linked fields, then "and 14 more". Titles come from telemetry, so they go only where marks are not read
- **Migration**: `channels.kind` has a `CHECK`, so the table must be rebuilt. `monitor_channels` and the issue-alert links cascade from it: dropping it could silently delete who is alerted. Test it on a database that has both kinds of link
- **Every way in**, by Houston's own rule: `Channels.tsx`, `houston` CLI (`--echo`), the MCP admin tools and their docs
- `alert_since` touches the state machine, so its spec (`spec/monitor_cron.spock`) and `spec.test.ts` change with it
- **Echo cannot announce its own outage.** Echo's telemetry goes to Houston, so monitors that watch Echo need an email channel too. The channel form says so
- Starts from a clean `main`, with the monitor claims (`0016`) and the MCP server already in it


## Order

1. Echo: tables, rights, service, posting, both doors, with API tests
2. Echo: card, row, settings screens, docs
3. The SDK
4. Houston against a local Echo. It comes before the plugin because it uses the SDK alone, so it shows early whether the cards and keys are right
5. The plugin, then stage changes in RocketCRM
6. The Android app's cards
7. Release Echo, publish the SDK, then Houston, the plugin, RocketCRM and Android. **Each release, and the first npm publish, waits for the owner's word**

In Echo, start with `pnpm map start "<what done looks like>"`, as `KIT.md` asks.

## Later, each its own release

**Forms and buttons that answer.** A card may hold fields (text, choice, date, person) and buttons. Echo sends the press to one address the app registered, signed
(kit's `standardWebhooks`), with who pressed. The app checks that person's rights itself and answers with the card's new state. The plugin turns this into a typed
handler. First uses worth building: approving an app's waiting agent run, and
"Mute for an hour" on a Houston alert.

**Card templates** (the owner, 30 December 2026: "can come later"). For a service that sends its own format, Notion's automations first. An admin places values from what was sent into a card's
parts, says what each status means, what makes "one card per", and when to post. Values and places only, never code. Edited beside a real message from the last day, with the card drawn as they
type. Earlier versions are kept, posted cards stay as they are, and a message a template cannot read is posted plainly and counted, so nothing is lost.

**Previews, in two steps**
1. *Connected apps*: an app registers its own host. When a link to it is posted, Echo asks the app for a card, naming who shared it, and the app decides what may be shown to that channel
2. *Public pages, our own small "embedly"*: yes, as a **separate Worker**, `apps/cards`, reached only by a service binding. It holds no database, secrets or files, so a hostile page finds nothing to
   take. It fetches with the kit's URL guard on every redirect (`publicHttpsUrlProblem`, as `mcp-logo.ts` does), with time and size limits; reads only title, description, site and
   picture; and returns the same card shape as text, never HTML. Pictures are copied through Cloudflare Images, so no reader's browser contacts the site. Kept for a day by address

   To settle then: a switch per workspace, whether direct messages and private channels are included, and links that hold a secret in their address

## Verification

- **API tests** `apps/web/tests/messaging/api/apps.test.ts`: another workspace's app; a private channel's app shown to an outside admin with a contact and without the channel's name; a private channel's manager adding one; revoked and wrong keys; one key posted twice, also at the same moment; threads; `@echo` and `@channel` as words; both rate limits; Slack examples; app messages absent from facts, Home and decisions and present in search
- **As a person** `mcp.test.ts`: the card and "via" show; a retry with one `key` posts once; a guest's channel is refused; an app's key is refused at `/mcp`, and an MCP token at the apps' API
- **Log test**: no key in any log line or span
- **UI tests** for the card, the App label and the settings screens; `phone-contract.test.ts` still passes
- **By hand**, on port 3140: add an app, post with the shown `curl` line, update it by `key`, see it live in a second browser, revoke it and see 401. Check light, dark and phone widths
- **End to end**: install the plugin in a scratch Rocketflare app, connect it to the local Echo, fire an event, see the card, stop Echo, fire another, start it and see the retry arrive once
- **Houston**: `notify.test.ts` for the cards, route tests for the new kind, `npm run spec`. By hand: a monitor with two groups fires, reminds, resolves and fires again; Echo shows two cards, the first Resolved
- `pnpm load` against the last run, since the message read path changes; `pnpm gate` in Echo; `npm test`, `npx tsc -b` and `npm run build` in Houston; the plugin repository's own checks
