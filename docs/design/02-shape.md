# Shape

"Default" marks a choice the designer made without asking the owner. Sign-off confirms those too.

## Domains

**Decision:** one domain, `messaging`: channels, messages, membership, unread state, webhooks and import.
See [boundaries.md](boundaries.md).

## Organisations

**Decision:** shape `saas`, `TENANCY_MODE=multi`: many workspaces, kept fully apart. Rocketflare's is the
first and the default for its staff. A person can belong to several and switch between them.

| Option | Cost | Outcome |
|---|---|---|
| Several workspaces | joining is per workspace, so staff auto-join is built here | chosen by the owner |
| One company | least | chosen first, then replaced by the owner |

**Ruled out:** channels shared between two workspaces, as in Slack Connect. The kit has no sharing between
organisations, and reading another workspace's rows directly is never allowed.

**Kept ready for guests:** access to every channel, public ones included, goes through one membership check
in one place.

## Private conversations and search

**Decision:** one search index holds every thread. Private channels and direct messages can be found only by
the people in them, in search and in AI answers. **Owners, admins and platform admins get no
exception.**

| Option | Cost | Outcome |
|---|---|---|
| One index, only the people in a conversation | a few small edits to kit files, carried through upgrades | chosen by the owner |
| One index, admins can see | staff privacy | rejected. Chosen first, when the owner had been told wrongly that the kit allows nothing else |
| One index, owners can see | the same, for fewer people | rejected |
| Private kept out, own search checked by membership | a second search path | rejected: not needed |
| Public channels only | nobody can search their direct messages | rejected |

What it needs:

- One rule in the kit's document visibility check (`packages/kit-ai/src/knowledge/documents/document-visibility.ts`):
  nobody bypasses groups for `messaging` documents. Turning off `seesAllRows` for owner and admin was
  considered; it leaves platform admins with full sight, and hides unrelated documents from admins.
- Threads are indexed with `domain: 'messaging'`, or the rule does not apply to them.
- The same rule for @echo's runs (`canSeeRun` and `visibleRunsSql` in `packages/kit-agents/src/runs/internal/visibility.ts`):
  a run holds the passages it read, and admins can open every run by default. Owners and admins see an outline of others' runs
  (owner, 2026-12-29): who asked, when, the tools, tokens and cost, and never the words or the conversation.
- Nobody can change who sees an indexed thread on the Documents page, or a member could publish a private one.
- **Home reads private conversations** (owner, 2026-12-28), each for its own members, and only the member sees what was found: no admin does, and it is
  in no index. On until the person turns it off ([signals-from-chat.md](signals-from-chat.md))
- No facts are kept from a private conversation, whatever the knowledge facts flag says. Public channels give them
  ([facts-from-chat.md](facts-from-chat.md)). And `OBSERVABILITY_CAPTURE_CONTENT` stays off: both would show private content to admins.
- A test that asks as every role, platform admin included, through search, the Documents page, Ask Echo, MCP and
  @echo's runs.
- One kit group behind each private channel and direct message. **The channel's member list is the truth** and
  the group follows it; someone removed loses search access at once.
- Echo's groups cannot be edited, or listed with their members, on the kit's own Groups and People screens
  or API. Otherwise an admin could add themselves, or see who is in a direct message.
- Groups have meaningless names, and `listMembers` (`packages/kit-core/src/org/members.ts`) leaves them out for everyone. The role
  settings cannot do it: an owner always reads every field. Both ship with the first group.
- Each indexed thread has no owner, because a document's owner can always read it, even after leaving.
- Each indexed thread carries its channel in its `source`, so @echo can be limited to a channel.
- Files get their own upload target, which asks the channel's membership check: the kit gives files no
  visibility of their own.

**Changed on 2026-12-26, for a family's workspace:** owners may read what members ask in **Ask Echo**, and its answers, once an
owner turns that on. It is off by default, members are told, only what is asked from then on is kept, and turning it off deletes
it. It is a separate record, so the rule above stands for every channel, every other direct message, search and AI answers. An answer
may quote a private conversation the asker is in: accepted by the owner. Admins and platform admins get nothing
(`docs/app/at-echo.md`).

**Changed on 2026-12-28, for the app stores:** someone who can read a message may report it, and the workspace's owners and admins, and
platform admins, then read a copy of that one message. The person reporting chooses to send it, as they could by forwarding it. It opens
nothing else, and they may delete that message by the report alone (`docs/app/policies.md`).

Whoever runs the database or the Cloudflare account can still read everything. Messages are not end-to-end
encrypted.

## People and joining

**Decision:** by request, `SIGNUP_MODE=approval`. Someone new signs in, which files a request, and a platform admin
approves it, choosing a new workspace for them or an existing one. `TENANT_CREATION=admin_only`, so approval is the only way
to get one. Invited people join the workspace that invited them, with no approval.

| Option | Cost | Outcome |
|---|---|---|
| By request | someone must answer the requests | chosen by the owner |
| Only the platform admin creates workspaces | least | rejected |
| Any Rocketflare staff | a per-person right the kit lacks | rejected |
| Open sign-up | abuse limits, billing | rejected for now |

**One approval per company** (owner, 2026-12-25): approving the first person from a company ties their workspace to
their email domain. Colleagues with a verified address on that domain then join it as members, without waiting.
Public domains such as gmail.com never count. Someone removed from the workspace is not added back.

**Rocketflare staff** skip the request: a verified `@rocketflare.dev` sign-in joins the Rocketflare workspace
as a member. The kit does this only for a single workspace, so Echo adds the step. Someone removed from the
workspace is not added back.

- It is an edit to the kit's sign-in (`packages/kit-core/src/identity/admission.ts`), before a request is
  filed, and again for returning people before their session starts. It checks `barredFromRejoining` first.
- A setup step creates the Rocketflare workspace, because nothing in the kit does in this mode. Echo
  remembers it by id: its short name can change.

**Sign-in:** Google for everyone, with email links for people without a Google account. Rejected: email links
alone. `ALLOWED_EMAIL_DOMAINS` stays empty, because it would shut out every other workspace.

Echo reuses the Google client that Houston and rocketcrm use, with Echo's return addresses added. Decided by the
owner on 2026-12-25, replacing "Echo gets its own". The three apps share one secret and one consent screen, which
must be open to outside accounts.

| On screen | Kit role | Differs |
|---|---|---|
| Platform admin | global admin | approves requests. When they enter a workspace they are not a member of, they read no messages there, public channels included (default) |
| Owner | owner | no access to private conversations they are not in |
| Admin | admin | as Owner. Manages webhooks and import; can archive any public channel, change its settings and make it a starting channel |
| Member | member | creates channels, invites people to channels they are in |
| Guest | new, Stage 7 | sees only the channels they were invited to, and direct messages with people in them. See "Guests" |

Default: any member may create public and private channels. Alternative: admins only, which slows people
down in a small company.

A channel's settings (its name, its picture, what Echo should know): in a public channel its creator, owners and admins
change them; in a private one, whoever may remove people from it, and an owner who is in it may change its picture. Everyone new to a workspace joins its starting
channels, once (owner, 2026-12-26).

## Guests

**Decision** (owner, 2026-12-28): an outside person is invited to a channel, public or private, by any member in it. They may send files and direct
messages, and may not ask @echo. They sign in by email link or Google.

| Option | Cost | Outcome |
|---|---|---|
| Private channels only | a channel made for the client | chosen first (2026-12-28) |
| Public channels too | every rule that reads "public" as "any member" needs a second case | chosen by the owner on 2026-12-30: any member in one invites, its head says guests are there, and Echo learns from members' words alone |
| Only owners and admins invite | somebody must be asked | rejected by the owner |

**The role is a confined one** (designer): the kit refuses it every address it does not name, so a page or route added later is shut to
guests without anyone remembering to. The first design said an ordinary role, because a confined one gets no live updates. Echo edits the
kit so that it does, and hears only what is sent to it by name.

**Community channels** (added after 0.20.0) let outsiders join one channel themselves, from a public page, as guests. Stored as private
channels so nothing learns from strangers' words, and shown to members as public ones: `docs/app/community.md`.

## AI

**Decision:** on. Two features, both in Stage 5:

- **Ask Echo**: the kit's chat, answering from conversations the person asking may see, with links.
- **@echo in a channel**: replies in the thread. It may use only public channels and that channel's own
  messages, whoever asked, so it cannot repeat one private channel in another. Where a guest reads the answer it
  uses that conversation only.

Each workspace has its own daily AI cost limit, which the kit already offers.

Not in the first version: "Catch me up" summaries, and agents that act.

## Money and numbering

None. Workspaces are free while access is by request.

## What must also be true

All defaults:

- **Speed:** a sent message shows at once for its sender, and within a second for others online. Opening a
  channel takes under a second with a year of messages.
- **Never twice:** a retried send creates one message.
- **Never lost:** after a dropped connection the app fetches what it missed.
- **Accessibility:** everything works by keyboard; new messages are announced to screen readers.
- **Devices:** desktop browsers first, usable on a phone browser.
- **Time:** stored in UTC, shown in the reader's time zone.
- **File size:** up to 100 MB. See the fog.
- **Retention:** messages are kept until deleted. See [05-fog.md](05-fog.md).

## Where it runs

**Decision:** Cloudflare, in the same account as rocketcrm, with a Neon database in London
(`aws-eu-west-2`) like rocketcrm's. Email goes through
Cloudflare Email Sending from rocketflare.dev, as rocketcrm's does. Production only: no staging copy.

**How live updates work:** the kit's hub sends a nudge to named people and the app then reads from the
database. A new message is sent with its nudge, private ones too, to those who were in the conversation when it was written. The alternative, one live object per channel holding its messages, scales further but is a second
source of truth to build. There is one hub per
workspace, so workspaces do not slow each other down.

## Ownership

**Decision:** the Elastic License 2.0, as for Launch, with Clifton Cunningham as the copyright holder. The repository
is public. Decided by the owner on 2026-12-25, replacing "all rights reserved".

## Connections

| Need | How | Stage |
|---|---|---|
| One search box | built into the kit since 1.25.0. It was the `global-search` plugin until 2026-12-28 | 3 |
| Google sign-in | built into the kit | 2 |
| Email | Resend, as the kit does | 2 |
| Browser push | built here: the kit has none. Alternative: email for missed mentions, which the kit can send now but is slower and noisier | 4 |
| Large files | direct uploads to R2, which need a key pair made in the Cloudflare dashboard. Without it a file stops at 10 MB | 3 |
| People in ⌘K | Echo's own results: the kit shows people only to admins | 3 |
| Incoming webhooks | built here, accepting Slack's simple text format | 6 |
| Slack import | built here, from a Slack export file. Public channels only (default). The file is readable only by the import and deleted afterwards | 6 |

Not in the first version: GitHub and rocketcrm integrations. Either can post through a webhook from Stage 6.
