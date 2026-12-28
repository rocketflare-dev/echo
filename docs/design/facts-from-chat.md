# Facts from chat

**Status: built for public channels on 2026-12-28, where the `knowledge-facts` flag is on** (`docs/app/knowledge.md`, "Facts from
chat"). Private channels and direct messages keep none, not even when asked, until their facts can be kept apart (below).

**Goal**: what is said in Echo is remembered as well as what is uploaded.

## The choice

| | Good | Bad |
|---|---|---|
| 1. Every sentence | immediate | "Yes, let's do that" means nothing alone; the most model calls and the most noise |
| 2. When a conversation pauses | has the context; catches what nobody thinks to save | some delay, and some wrong facts |
| 3. When asked: "@echo remember this" | the most reliable, with clear consent | people forget, so little is kept |

**Recommended: 2 and 3 together, on one fact store with one set of rules.** Message search stays as it is. Facts sit on top of it
and link back to the message.

Cost: about $0.0006 for one stretch of chat with DeepSeek V4.1 Flash, as the trial measured, so about $0.12 a day for 200 stretches.
Every sentence costs over three times more, since each call needs the messages around it. The workspace's daily cap
(`KNOWLEDGE_TENANT_DAILY_COST_USD`) applies.

## How it works

1. **Choose the stretch.** Read after 15 quiet minutes (the owner's choice, 2026-12-28), or at 50 unread messages, so a busy channel is
   read too. One delayed job a stretch, which waits again if somebody has spoken since, and the hourly sweep for a lost one. A thread is one
   stretch. Messages outside threads are grouped by time
2. **Names and times.** Without them "I'll own it" cannot be understood. The reading needs who
   said each line and when. "Tomorrow" is worked out from the message's own date
3. **No filter first.** Clef, the decision model, could answer "is there anything lasting here?". In the trial it saved nothing
4. **Save with the source.** Each fact cites its message. Editing the message reads the stretch again; deleting it removes the
   fact, unless something else also says it
5. **Trust chat less than documents.** Chat needs a trust level of its own in the kit's `SOURCE_TRUST`. It never silently replaces
   a document's fact: the two are shown as a disagreement. A later chat may update an earlier one, and the old value is kept as
   what was true before
6. **When asked**, Echo keeps it at once and lists what it kept, with a link to correct it. Approving every fact would be tedious
   (the owner's decision, 2026-12-28). What is worth keeping is up to whoever asks: the types limit only what Echo reads by itself

**Never read**: Echo's own answers, or it would learn from itself; Ask Echo; an answer private to one person
(`private_to_user_id`).

**A new type, Decision** (tried, and left out: see the trial): what was decided, by whom, when, and about which customer or project. The five types in
`apps/web/src/ask-echo/server/facts.ts` have no place for one. Each key holds one value, so the trial must show whether two
stretches about one decision are matched as the same.

## Private conversations

A fact is already read through its document's access. That is not enough for a private channel or direct message:

- Owners and admins bypass document access in the kit's fact lists, names and reviews
- A name first seen in a private channel is one shared record, and could appear elsewhere
- A fact's status is decided against every fact the workspace holds, so a private one could change a public one's

**Recommended: a separate set of facts for each private conversation.**

- It may point at the workspace's facts and names, and never changes them, not even their status
- Its facts, names, disagreements and reviews are for the people in the conversation now. No owner, admin or platform admin gets
  in, as for its messages
- Echo uses them in that conversation, and in Ask Echo for its members. Never in a public channel
- Files added from a private conversation, which give no facts today, follow the same rule

## Order of work

Kit 1.25.0 brought facts that change over time and reading documents again. The private separation, the trust level and
reading with speakers belong in the kit, so ask for them there first.

1. **Trial** (done, above): the three options on the same sample chats, scored for facts right, wrong and missed, and for cost. The samples need
   jokes, plans that change, "I" and "we", two topics at once, and nothing worth keeping
2. **Public channels** (done): "@echo remember this", then reading at pauses, with a notice members can see
3. **Private channels**: only when the separation is built, and tested as every role, platform admin included, through the
   Knowledge pages, reviews, search, Echo and MCP

## Decisions

Taken by the owner on 2026-12-28.

| Question | Decided |
|---|---|
| May "no facts from messages" be reversed? | Yes, and tell members clearly |
| What is on by default? | Public channels on. A private channel off until one of its members turns it on. Direct messages only when asked |
| What may the trial read? | Invented chats only, for now |

## The trial

Run on 2026-12-28: 14 invented chats, 67 messages, 19 facts to find, with DeepSeek V4.1 Flash and the kit's own prompt and checks. Each
chat was read three times (every message: once). Run it again with `apps/evals/scripts/chat-facts/run.ts`; the chats and the
answers are in `samples.ts` beside it.

| Way | Found | Wrong, a reading of all 14 | Cost a chat |
|---|---|---|---|
| At a pause, message text alone (as indexed today, the kit's prompt) | 51% | 3.3 | $0.0006 |
| **At a pause, with names, times and rules for chat** | 89% | 0 | $0.0006 |
| The same, filtered by Clef first | 89% | 0 | $0.0006 |
| Every message, with the six before it | 89% | 1 | $0.0021 |
| Only when asked | 75% | 0 | $0.0004 |

- **Read at a pause, with names, times and rules for chat.** Without them the reading kept a joke as a job title and could not tell who "I" was. The
  two were changed together, so how much each gives is not known
- **Every message is out**: no better, over three times the cost, and it hit Cloudflare's limit on calls a minute
- **Clef chose well and saved nothing here.** It skipped the four chats with nothing to keep, and one whose only fact was missed anyway. It pays only where
  more chats are idle than the 5 in 14 here, so measure that before adding it
- "When asked" misses what nobody asks for. That three of the chats had no request was our guess at how often people forget
- What it still misses: "we stopped that one last week", and that a company nobody has shown a demo to is only a prospect
- **A decision does not fit as a fact.** One decision, spoken of in two chats, got many different names, even from one reading of a chat to the next, so
  the later one would not replace the earlier. One chat was also misread: "when do the public prices go up", meaning published,
  became a price increase. Keep the five types first, and design decisions apart, as a dated list with links to the messages

What it does not show: these chats are short, tidy and in English, written by the one who wrote the answers. Real chat will score lower.
It measured the reading alone, not a pause's length, nor what happens when chat and a document disagree.

## What others do

Read on 2026-12-28. None of these chat products describes a shared graph of typed facts.

| Product | Keeps | When |
|---|---|---|
| [Slackbot](https://slack.com/help/articles/52916888307091-Build-your-Slackbot-memory) | one person's preferences and topics | automatically, checked weekly |
| [Claude in Slack](https://claude.com/docs/claude-tag/users/memory.md) | notes for each channel, and workspace notes from public ones. A private channel reads both and saves only to its own | when asked, and as it works |
| [Tettra](https://tettra.com/article/tettra-slack-integration/) | wiki pages | finds useful chats and prompts a person to save |
| [Mattermost](https://docs.mattermost.com/agents/docs/embedding_search) | no facts found: a search by meaning, limited to the reader's channels | as messages are posted |
| [Zulip](https://zulip.readthedocs.io/en/12.1/production/ai-integrations.html), [Google Chat](https://support.google.com/chat/answer/12918975) | summaries; no lasting memory found | Zulip on request, Google Chat also automatically |

Research:

- [SeCom](https://arxiv.org/abs/2502.05589): single turns are too fragmented and whole sessions too mixed. Pieces split by topic
  worked best. Mostly two-person chats
- [GroupMemBench](https://arxiv.org/abs/2605.14498), on group chats: plain keyword search beat most memory systems, about 43%
  against 26% for Mem0. The authors blame losing the threads and who was speaking. The scores are from a summary of the paper: check
  its Table 2 before relying on them
