# Facts from chat

**Status: proposed on 2026-12-28, not built, and the three decisions at the end are open.** Until the owner takes them, the rule
in [02-shape.md](02-shape.md) stands: no facts are kept from messages.

**Goal**: what is said in Echo is remembered as well as what is uploaded. Today messages are only searched. Facts come from
documents alone (`docs/app/knowledge.md`).

## The choice

| | Good | Bad |
|---|---|---|
| 1. Every sentence | immediate | "Yes, let's do that" means nothing alone; the most model calls and the most noise |
| 2. When a conversation pauses | has the context; catches what nobody thinks to save | some delay, and some wrong facts |
| 3. When asked: "@echo remember this" | the most reliable, with clear consent | people forget, so little is kept |

**Recommended: 2 and 3 together, on one fact store with one set of rules.** Message search stays as it is. Facts sit on top of it
and link back to the message.

Cost, a rough guess and not measured: about $0.002 for one stretch of chat with DeepSeek V4.1 Flash, so about $0.40 a day for
200. Every sentence would cost several times more, since each call needs the messages around it. The workspace's daily cap
(`KNOWLEDGE_TENANT_DAILY_COST_USD`) applies.

## How it would work

1. **Choose the stretch.** Read after 20 quiet minutes, or 50 messages: starting numbers, for the trial to settle. A thread is one
   stretch. Messages outside threads are grouped by time, because each is indexed as a document of its own today
   (`apps/web/src/messaging/server/search/index-thread.ts`)
2. **Give it names and times.** `threadText` joins the bodies alone, so "I'll own it" cannot be understood. The reading needs who
   said each line and when. "Tomorrow" is worked out from the message's own date
3. **Filter cheaply.** Clef, the decision model, answers "is there anything lasting here?". Only a yes goes to DeepSeek
4. **Save with the source.** Each fact cites its message. Editing the message reads the stretch again; deleting it removes the
   fact, unless something else also says it
5. **Trust chat less than documents.** Chat needs a trust level of its own in the kit's `SOURCE_TRUST`. It never silently replaces
   a document's fact: the two are shown as a disagreement. A later chat may update an earlier one, and the old value is kept as
   what was true before
6. **When asked**, Echo shows what it understood in the thread, and the person confirms it before it is kept

**Never read**: Echo's own answers, or it would learn from itself; Ask Echo; an answer private to one person
(`private_to_user_id`).

**A new type, Decision**: what was decided, by whom, when, and about which customer or project. The five types in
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

Wait for the kit release with facts that change over time and reading documents again. The private separation, the trust level and
reading with speakers belong in the kit, so ask for them there first.

1. **Trial**: the three options on the same sample chats, scored for facts right, wrong and missed, and for cost. The samples need
   jokes, plans that change, "I" and "we", two topics at once, and nothing worth keeping
2. **Public channels**: "@echo remember this", then reading at pauses, with a notice members can see
3. **Private channels**: only when the separation is built, and tested as every role, platform admin included, through the
   Knowledge pages, reviews, search, Echo and MCP

## Open decisions

| Question | Recommended |
|---|---|
| May "no facts from messages" be reversed? | Yes, and tell members clearly |
| What is on by default? | Public channels on. A private channel off until one of its members turns it on. Direct messages only when asked |
| What may the trial read? | Invented chats first. Real public channels test it better, and only with the owner's yes |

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
