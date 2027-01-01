# Apps that post into Echo

An app has a name, a picture, one key and the channels it may post to. It is not a person: it has no address, role or profile, and it reads
nothing. Routes and who may do what: the header of `packages/shared/src/apps/index.ts`. The design: `docs/design/apps-that-post.md`.

Add one in Settings → Apps, or in a channel's settings → Apps. The key is shown once. In Settings, "Create a channel for it" makes a channel
with the app, in one transaction: both are there or neither is. It asks for the right to make a channel and the right to add an app to it.
An app's page (`/settings/apps/<id>`, or `/channels/<channel>/apps/<id>`) changes its name, picture, events and channels, makes a new key and
revokes it. Opened from a channel, it offers other channels to owners and admins only.

## Four ways to post

| Way | Address | For |
|---|---|---|
| The SDK, `@rocketflare/echo` | `packages/echo-sdk/README.md` | code of our own, on Workers or Node |
| Echo's own API | `/api/hooks/messaging/apps/v1/…`, `Authorization: Bearer <key>` | anything else that can send HTTP |
| Slack-style | `/api/hooks/messaging/apps/slack?key=<key>` | whatever takes a Slack webhook address |
| Ready-made | `/api/hooks/messaging/apps/github?key=<key>`, `/linear?key=<key>` | that service's own webhooks |

```bash
curl https://echo.example.com/api/hooks/messaging/apps/v1/messages \
  -H "Authorization: Bearer $ECHO_KEY" -H 'Content-Type: application/json' \
  -d '{"channel":"deploys","key":"deploy-42","card":{"title":"Deploy 42","url":"https://ci.example.com/42",
       "status":{"label":"Live","tone":"good"},"fields":[{"name":"Version","value":"1.4.0"}]}}'
```

- **`key` in a post is the app's own name for a message.** Sent again it changes that message, quietly: nothing turns unread and nobody is
  told. So a retry never posts twice. `threadKey` replies under the message of that name, and `DELETE /v1/messages/<key>` takes it away
- The app's key is in the query and never the path, since `wrangler.toml` keeps queries out of the logs and not paths. Only its SHA-256 is stored
- Each app has 60 posts a minute, and each network address 600. Past that: 429 with `Retry-After`

## A card

`packages/shared/src/cards/index.ts`: what it is about (`source`: the repository, project or team, always first), a title, an icon, a link, text, a status, up to ten fields and five links.
Icons are ours, by name (`CARD_ICONS`): a field's stands in place of its name, which is still read out. A card whose status has no icon shows the app's picture there (the web only). Only `text` reads Echo's marks. Links
are `https` alone, and there are no pictures from other sites: every reader's browser would load them.

`body` always holds the whole card as words (`cards/text.ts`), so search, notifications and a phone with an app older than
`api` 2.8 need to know nothing of cards. So a message with a card cannot be edited in Echo: its words would say one thing and its card another.

## A card that waits for someone

`"waiting": true` in a card (`.waiting()` in the SDK, from 0.2.0) says that it needs somebody. Home lists it under "Waiting for someone", oldest
first, for everyone in the channel but guests, and it notifies nobody by itself.

- **It stays until the app settles it**: the same `key` posted without `waiting`. There is no limit of days. So a post with one needs a `key`, and
  is refused without (400)
- It goes too when the message is deleted, and when the app is revoked or taken out of the channel, since then nobody could settle it
- Nobody can put one away for themselves: the list is the channel's, and a stop that each person hid would wait for ever
- A server from before this leaves the mark out and shows the card. A phone shows the card, and has no such list
- How it is read: `docs/app/noticing.md`

## What an app cannot do

- **Interrupt people, unless allowed.** A channel starts on "mentions only", so an ordinary post notifies nobody. With "May notify everyone in the
  channel" on, a post may say `urgent: true`, which counts as a mention of everyone there: six an hour, then as ordinary ones. Muting and quiet hours win
- **Reach anybody by a mark of ours.** `<@channel>`, `<@echo>` and ids are only words. `<@ann@example.com>` mentions her if she is in the channel.
  Every word of an app's goes through `withoutTokens`, and a mention is put in by one pass over what was written (`server/apps/words.ts`)
- **Ask Echo**, or teach it: facts, Home, noticed decisions and earlier answers leave app messages out. Search finds them
- **Be trusted by Echo.** It may pass on what a stranger wrote: `docs/app/at-echo.md`

## Private channels

Whoever manages a private channel may add an app there. Owners and admins see every app, but of a private channel they are not in only that it is
there and whom to ask, never its name. They can revoke the app, and cannot have its key: a key posts to all of its channels.

So adding an app to another channel needs the right to change that app too, or whoever runs one private channel could take it out of its own
people's hands. Its posts are deleted by itself, and by whoever may take it out of that channel.

## Ready-made apps

`packages/shared/src/apps/services.ts` lists them and their events; `server/apps/services/` reads each one's webhook, purely, into a card. One card
for each thing, changed in place. The key in the address proves the sender, so the service's own signing secret is not asked for.

- They answer 200 for whatever is not posted, so that the service never switches the webhook off
- A late delivery changes nothing: the stored card keeps when the service last changed the thing (`asOf`, sent to no reader), and Merged is never taken back
- GitHub tells of a deploy only where one is recorded: a workflow job with an `environment`, or a tool that uses its Deployments API. Its times are
  whole seconds, so a deploy's `asOf` ends with the status's id, which only grows
- A failed workflow run's card is for its workflow and branch, since the run that fixes it is most often another. The newest run by number decides.
  Fixed `ends` it: the message gives up its key, and the next failure is a new message. With `all_checks` each run is a card of its own instead
- They, and the Slack-style address, post to every channel of the app, since neither names one
- GitHub's samples in the tests are its own published ones. Linear publishes none, so its are written from its SDK's types

**Fling** is added from the fling itself, by one of its owners (`apps/web/src/fling/server/updates/`): Echo makes the app and, as that person,
the webhook on the fling that posts to it, and takes both away together. Nothing more is stored: the webhook is known by the key in its address,
so a key replaced in Settings leaves it behind. A thread of comments is one card and each reply another; a suggestion's card keeps what was
suggested when it is closed (`keeps`). What it posts is read by everyone in the channel, whoever may open the site. A workspace with MCP servers
turned off is offered none.

**To add another**: its events in `services.ts`, a reader beside the others, a route in `public-routes.ts`, its steps in
`ui/apps/ServiceSteps.tsx`, and samples from the real service. Not Notion: its webhooks carry only ids.

## Posting as a person

An app a person connected over MCP posts as them, marked "via Claude": `docs/app/mcp.md`. An app's key can never do that.

Pinned in `apps/web/tests/messaging/api/{apps,apps-log,app-services,echo-apps,waiting-cards}.test.ts`, `config/{cards,slack-post,app-services,echo-sdk}.test.ts`
and `ui/apps.test.tsx`.
