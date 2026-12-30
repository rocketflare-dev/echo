# Guests

People from outside the workspace, in the channels they were invited to, public or private, and nowhere else. The routes and
who may do what: the header of `packages/shared/src/guests/index.ts`. Why it is so: `docs/design/02-shape.md`, "Guests".

## How it works

- **Inviting.** Any member in a channel, public or private, from its member list, warned first of what the guest will read. In a
  public channel that includes what Echo answered there before, from other channels. The kit sends the email, under its usual
  sending limits. `messaging_guest_invitations` keeps which channels an invitation is for, so an address waiting for
  one channel gets a second by the same email. If the sender leaves the workspace first, the link stops working
- **Arriving.** They sign in by email link or Google and accept. Their first request for their channels puts them
  in those of the invitation (`placeNewcomer`), never in the starting channels
- **What they reach.** The role `guest` is a *confined* one: the kit answers 403 to every address not in its
  `confinedTo` list (`packages/shared/src/units.ts`), so a route added later is shut to guests. Within
  `/api/messaging` the services decide, with the rules in `apps/web/src/messaging/server/guests/rules.ts`
- **Public channels**: a colleague reads every one, a guest only those they are **in**. The rule is `mayRead` in
  `server/community/open.ts`. Write any new check of a public channel through it, and take the role from the database
- **Taking one out.** Any member in a public channel. In a private one, whoever may remove people. Nobody removes a colleague from a public one
- **Live updates.** A public channel's go to the whole workspace, which a guest's connection never hears: tell its guests by name too
  (`tellReaders` in `nudges.ts`). They are never sent a message's words with it, since those may name people they do not know of
- **Said in the head.** A channel with guests has a label beside its name, "2 guests", for everyone who reads it, joined or not
- **People.** A guest knows only the people they share a conversation with, without their email addresses
- **Not offered to them:** a conversation's Members and Decisions, and Settings. The server still answers for who is in a conversation, which
  naming someone with @ needs

- **Community channels** are the other way in: outsiders join one themselves, as guests, with less allowed (`docs/app/community.md`)

## Echo beside a guest

A guest cannot ask Echo. Asked by a member where a guest reads the answer, Echo is given that conversation alone: no
public channels, no Knowledge base, no facts. An answer that used any connected service is private to its asker until they
show it. If a guest joins while Echo is thinking, the answer is checked again before it is posted.
It is not told the asker's email address.
Code decides all of it, never the prompt (`docs/app/at-echo.md`). Echo posts no earlier answer by itself where a guest reads.

## Nothing is learned from a guest

A public channel with guests goes on teaching the workspace, from its own people's words alone: facts, noticed decisions and
earlier answers leave out what a guest wrote. A message says so itself (`by_guest`, set as it is sent), because a role is gone once
somebody leaves or is made a member. What learns goes through `taught` in `server/facts/stretch.ts`. A member may still record a
guest's message as a decision, by hand.

Every member's Echo finds a guest's words in a public channel, as they do. They are marked as an app's are
(`server/echo/from-apps.ts`): once a run has read any, a tool that changes something asks first, and says why.

## Limits

- Guests use the browser. The kit refuses confined roles in the phone's and the desktop app's sign-in
- They have to open the link in the email. Signed in without it, they see "Request access", as anyone invited does
- An invitation stands if its sender leaves the channel, and falls if they leave the workspace
- A guest made a member is put in no starting channel: they browse and join
- No search, and no end date on their access. They browse and join no public channel
- A guest taken out of their last channel keeps an account, which opens only their old direct messages, until an admin
  removes them in Settings → People. They can write in one only while they share a channel, not a community one, with everyone in it
- An owner or admin can make a guest a member there, or invite their address as one. Nobody can make a member a guest: they are removed, then invited
- A guest has no profile picture of their own: the kit takes an upload only into a message
- Every member sees waiting guest invitations, addresses included, among the kit's own (`GET /api/invitations`), without the channel

## Kit edits, marked `App edit (Echo)`

| What | Where |
|---|---|
| Live updates for a confined role: named events only, never a workspace-wide one | kit-core `realtime/ws-router.ts`, `http/middleware/auth.ts`, `platform/types.ts`; kit-platform-cloudflare `realtime.ts`, `notifications-hub.ts`, `internal/hub-headers.ts`. kit-core `org/members.ts` ends the connection when a role becomes or stops being confined |
| Uploads and files, for its own units' targets | kit-core `files/{confined,files,uploads}.ts`; `CONFINABLE_KIT_PREFIXES` in kit-contracts `registry/roles.ts` |
| A role any member may invite to (`membersInvite`) | kit-contracts `registry/roles.ts`; kit-core `org/{invitations,member-invitations,invitation-admin}.ts` |
| A unit sends such an invitation (`memberInvitations`) | kit-sdk `identity.ts`, `schema-symbols.ts` |
