# Community channels

Channels of ours that anyone on the internet may join, from a permanent public page. The routes and who may do what: the header of
`packages/shared/src/community/index.ts`; the page's, `packages/shared/src/joining-page/index.ts`.

## How it is stored, and why

A community channel is a **private** channel with `is_community`, and the people from outside hold the confined role `guest`
(`docs/app/guests.md`). So whatever learns from public channels (facts, earlier answers, noticed decisions, Echo's search, Home) asks for
`kind = 'public'` and leaves it alone, and a route added later is shut to outsiders.

Members are sent `kind: 'public'` with `community: true`: they find, read and search it without joining, and join to write. One place
says so: `messaging/server/community/open.ts`. Never compare `kind` for "may a member read it"; use `mayRead` or `openToMembers`.

A channel is made a community one when it is created and never changes, so a private channel's history can never be opened. Its page's
address is unique across every workspace and never changes: it is on other people's websites.

## The page, `/community/<slug>`

It is for signing up and for signing in again, by an emailed link alone. Nobody is sent a link to it.

- The form's answer is the same for every address. Closed or full, a link goes only to someone already in the workspace
- The link keeps the path it was asked for on. When it is used, kit-core asks the unit's `linkJoining` which workspace that is, and
  writes the `guest` membership itself (`identity/address-joining.ts`). A path changed in the form does nothing, and Google places nobody
- Only the Join button puts them in the channel (`community/enter.ts`), where a removal, the channel being closed and its limit are asked
  under the channel's lock. A new person says what to be called first, so nobody sees a name made from their address
- Echo then says in the channel that they joined (`community/welcome.ts`): once for each person, so joining again and again says nothing
  more. It is an ordinary message, unread to members, and notifies nobody. A reply to it does not ask Echo
- A member stays a member, and a colleague on the company's domain arrives as one. Someone removed from the workspace is not put back
- The browser keeps the page's path for a guest, so signing out leads back to it and not to `/login`

## What an outsider may not do

| | |
|---|---|
| Files | until a member in the channel allows that person, there. Asked at the upload, its confirmation and the send |
| Echo | never. `@channel` neither |
| Direct messages | sharing a community channel does not count |
| Profiles | name and picture only: no address, role, status or activity (`toldAboutTo` in `guests/rules.ts`) |
| Speed | 20 messages a minute, and as many edits and reactions (`RATE_LIMIT_20_PER_MINUTE` in both tomls) |

Any member in the channel removes one for good (`messaging_channel_bars`), and lets them back. Nobody removes a colleague. An owner or
admin may delete any message there. A channel holds 500 people.

An owner or admin makes one a member in Settings → People, or by inviting their address. They keep their channels and messages, and
none of the above holds them.

## Who is who

The workspace's own people are marked Team there, and guests Guest. A message says what its author is (`authorIs`), so what
somebody wrote stays marked when they leave; the members list goes by `teamIds` beside `guestIds`. Never work out Team as "not a
guest": someone removed would look like one of ours. It says nothing of who is an owner or admin.

## Echo there

A member asks as in a private channel with guests (`docs/app/at-echo.md`): Echo knows that conversation alone and may use their
connected services and the web, and an answer that did is theirs until they show it. Strangers' words are in front of it, so:

- a tool that may change something asks every time, whatever is set to Always allow, and offers none (`echo/always.ts`). One that does
  not say whether it does is taken to
- a person's own Ask Echo reads no community channel (`askedReach`), since what they always allow runs unasked there
- Echo is not told the asker's email address, here or wherever a guest reads

## Turnstile

Cloudflare's check for people, on the login page and the channel's page. `TURNSTILE_SITE_KEY` is in both tomls and
`TURNSTILE_SECRET_KEY` is a Worker secret. It is on only with both. With one alone it is off and an error is logged, so a forgotten
secret never stops sign-in. Locally it is off.

`POST /auth/magic-link/request` checks the token (`api/turnstile.ts`), its action and its hostname, which must be `APP_URL`'s, before it
looks at the address: 400 `turnstile_failed`, 503 `turnstile_unavailable`. A wrong secret or hostname stops every emailed link, and not
Google: after changing either, ask for a link on the live site. Phones sign in through the web login page.

## Limits

- Someone removed can come back with another email address
- Outsiders use the browser: the phone and desktop apps refuse guests
- Members see outsiders' addresses, in Settings → People and on their profiles
- A colleague who has not joined finds its messages by their words, not by meaning
- Somebody let back in is asked for their name again if they are in no other channel

## Kit edits, marked `App edit (Echo)`

| What | Where |
|---|---|
| A unit's page brings people in (`linkJoining`) | kit-core `units/units.ts`, `identity/address-joining.ts`, `identity/sign-in/magic-link-sign-in.ts`; kit-sdk `plugin-types.ts` |
| A guest's address may be invited as a member | kit-core `org/invitations.ts` |
| A unit saves the signed-in person's name (`updateMyProfile`) | kit-sdk `identity.ts` |
| The Turnstile token and site key | kit-contracts `identity/auth.ts` |
| `/community` is public, and a guest's way back in | kit-ui `hooks/useAuth.tsx`, `hooks/useSignIn.ts`, `navigation/navigation.ts` |

Pinned in `apps/web/tests/messaging/api/{community,community-echo,joining-page,turnstile,guest-to-member}.test.ts`,
`tests/messaging/ui/community.test.tsx` and `tests/ui/{joining-page,turnstile}.test.tsx`.
