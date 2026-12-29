# Home, decisions and earlier answers

What Echo notices by itself. The rules are in the headers of
`packages/shared/src/{signals-reading,home,decisions,answered-before}/index.ts`; why it is so, and what was measured:
`docs/design/signals-from-chat.md`.

| | Reads | Who sees it | Who turns it off |
|---|---|---|---|
| Home | every conversation the person is in | that person alone | each person |
| Suggested decisions | public channels | the channel, not its guests | owners and admins |
| Earlier answers | public channels | the person who asked | owners and admins, and each person |

All are on until turned off: a person's in their account, under Privacy, and a workspace's in Settings → Ask Echo. A guest has none of them, but may read the decisions of a channel they are in.

## How it reads

- A small model, Clef, answers typed questions with a probability. **It writes nothing**, so nothing a model wrote is stored or shown.
  Looking for words by pattern is not used and should not be added
- `server/noticing/` reads a conversation once it is quiet for 15 minutes, or at 50 messages, with one call for each stretch, as facts are read.
  It has its own marks, so it does not depend on facts being on
- `server/earlier-answers/` looks at each new message of a public channel: code first, then the smallest model, then search, then two questions
- **Only Clef, on Cloudflare**, even where another engine is configured (kit edit `packages/kit-ai/src/decisions/clef-only.ts`). With none there, nothing is
  read. The agreement people are asked for names Cloudflare for this reason (`docs/app/policies.md`)
- Spending is counted as `knowledge.extraction`, under `KNOWLEDGE_TENANT_DAILY_COST_USD`

## Private conversations

- A private channel or direct message is read for the Home of the people in it, while at least one of them has it on. Someone who turned it off has nothing
  kept for them, but what they write is still read for the others, who can read it anyway
- Rows hold a message's id, a kind and a person. Never its words, in a row, a log or a live event. **Every read of the words goes through
  `server/noticing/shown.ts`**, which asks again who may open the message now. Use it for anything new here
- No owner, admin or platform admin can ask for another person's Home. Echo, search and connected apps do not read it
- Turning it off deletes what was found

## Changing the questions

The words and limits were measured. Change them in `apps/evals/scripts/chat-signals/` first, run it, and then here.
