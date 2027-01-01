# @rocketflare/echo

Post messages and cards into [Echo](https://github.com/rocketflare-dev/echo) from Cloudflare Workers and
Node (20+). No dependencies.

In Echo, open Settings → Apps → Add app. It gives you the address and, once, the app's key.

**The key belongs on a server, never in a browser** or anything else you ship to people: whoever has it can
post as the app.

```sh
npm i @rocketflare/echo
```

```ts
import { createEcho } from '@rocketflare/echo'

const echo = createEcho({
  url: process.env.ECHO_URL!, // on Workers: env.ECHO_URL
  key: process.env.ECHO_KEY!, // a secret
})

await echo.post({ channel: 'deals', text: 'We won *Acme* :tada:' })
```

`channel` is a channel's id or name; an app with one channel may leave it out.

## A card

```ts
import { card, escape } from '@rocketflare/echo'

await echo.post({
  channel: 'deals',
  text: `Note from the form: ${escape(note)}`,
  card: card(deal.name)
    .link(deal.url) // the whole card opens it
    .icon('money')
    .source('New business') // what it is about, before the title
    .status('Won', 'good') // good, warning, bad, info, done or neutral
    .field('Value', '£12,000')
    .field('Owner', deal.owner, { url: deal.ownerUrl, icon: 'person' })
    .open('Open deal', deal.url),
})
```

A plain object of the same shape works too. A card needs a title, some text or a field, and takes up to 10
fields and 5 buttons. Links are `https` only.
Icons go by name (`CardIcon` lists them); a detail's icon stands in place of its name.

Only `text` (of the post and of a card) reads Echo's marks. Pass words you did not write through
`escape()` before putting them there, so they cannot format, link or mention. Titles, fields and labels are
shown as they are: do not escape them.

## Updating by key

A `key` is your own name for a message. Post it again and the message changes, quietly: nothing turns unread
and nobody is notified.

```ts
await echo.post({ key: 'deploy-42', card: card('Deploy 42').status('Running', 'info') })
await echo.post({ key: 'deploy-42', card: card('Deploy 42').status('Done', 'good') })

await echo.remove('deploy-42') // no error if there is none; { channel } for an app with several
```

## Waiting for someone

`.waiting()` (or `waiting: true` on a plain card) says that the card needs somebody. Everyone in the channel finds it on
their Home in Echo, under "Waiting for someone", however old it is. Post the same `key` without it to settle it for all of
them; `remove` does too.

```ts
await echo.post({ key: 'order-7', card: card('Order 7 needs approval').link(order.url).waiting() })
await echo.post({ key: 'order-7', card: card('Order 7').link(order.url).status('Approved', 'good') })
```

The post needs a `key`: without one nothing could settle it, and Echo refuses it. It notifies nobody by itself; add
`urgent` for that. An Echo from before this leaves the mark out and shows the card as usual.

## Threads

```ts
await echo.post({ threadKey: 'deploy-42', text: 'Smoke tests passed' })
```

It replies under your message with that key. With no such message it fails with `thread_missing`.

## Urgent

`urgent: true` mentions everyone in the channel, if the app is set to "May notify everyone in the channel".
Echo allows a few an hour; after that they arrive as ordinary messages. `notified` in the answer says which
happened. Muting and quiet hours still apply.

## Errors

Every failure is an `EchoError` with `code`, `status` (0 when there was no answer), `retryable` and a
message. It never holds your key.

```ts
import { EchoError } from '@rocketflare/echo'

try {
  await echo.post({ key: 'deploy-42', text: 'Deployed' })
} catch (error) {
  if (error instanceof EchoError) console.error(error.code, error.status, error.message)
}
```

| `code` | Meaning |
|---|---|
| `app_key_refused` | The key is wrong, replaced or revoked |
| `channel_needed` | The app has several channels: say which |
| `channel_refused` | The app may not post there |
| `thread_missing` | Nothing with that `threadKey` |
| `timeout`, `network` | No answer |
| `redirect`, `bad_response` | `url` is not Echo |
| `bad_url`, `bad_key`, `bad_input` | Refused before anything was sent |
| `http_<status>` | Any other refusal without a code |

Each try has a time limit (`timeoutMs`, 10 seconds). On 429, 5xx or a lost connection there are up to 3
tries, waiting as `Retry-After` asks (10 seconds at most). `remove` and `me` always try again; `post` only
with a `key`, so that it never posts twice.

`await echo.me()` returns the workspace, the app and its channels: a quick check of the address and key.

## Licence

MIT
