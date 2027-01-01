# Home, decisions and earlier answers

What Echo notices by itself. The rules are in the headers of
`packages/shared/src/{signals-reading,home,decisions,answered-before}/index.ts`; why it is so, and what was measured:
`docs/design/signals-from-chat.md`.

| | Reads | Who sees it | Who turns it off |
|---|---|---|---|
| Home | every conversation the person is in | that person alone | owners and admins for the whole workspace, and each person for themselves |
| Suggested decisions | public channels | the channel, not its guests | owners and admins |
| Earlier answers | public channels, and kept facts the whole workspace may read | everyone in the channel, as a reply of Echo's; none is posted where a guest reads | owners and admins, and each person |

All are on until turned off: a person's in their account, under Privacy, and a workspace's in Settings → Ask Echo. A guest has none of them, and the app offers them no list of decisions. What a guest writes in a public channel suggests no decision and answers no question (`docs/app/guests.md`).

## How it reads

- A small model, Clef, answers typed questions with a probability. **It writes nothing**, so nothing a model wrote is stored or shown.
  Looking for words by pattern is not used and should not be added
- `server/noticing/` reads a conversation for Home once it is quiet for 15 minutes, or at 50 messages, with one call for each stretch, as facts are read.
  It has its own marks, so it does not depend on facts being on
- **A recorded decision is marked on its message** (`ui/decisions/DecisionChip.tsx`), for whoever is offered the list, which is no guest. One request for a channel says
  which messages are one (`/decisions/marks`, the newest 1,000, no words); the mark opens the list on that decision (`?decisions=<id>`)
- **Decisions are looked for in each message as it is sent**, in public channels and their threads (`server/decisions/noticed.ts`), so the suggestion comes while its writer is
  there. It is one more question in the call that asks whether the message is a question (`firstLook` in `server/earlier-answers/steps.ts`), with up to three lines said just
  before. An edit is looked at again. A look that fails, or comes after the day's budget is spent, is not tried again: a person can record any message by hand
  - **One for a single occasion has a last day** (`last_day`; `server/decisions/last-day.ts`): the model chooses among the next 60 days, or none. Shown on the suggestion, and
    a person may change or clear it. After it, in every time zone, the decision is over: still in the list, and no answer to anything
- `server/earlier-answers/` looks at each new message of a public channel: code first, then the smallest model, then search, then two questions
  - Once the smallest model says it is a question, Echo's 👀 is on it for everyone, until there is an answer or none. A row of
    `messaging_earlier_answers` with no answer is a look going on; one cut off stops showing after five minutes
  - The answer is a reply of Echo's. The row and the reply keep ids; the words are read for each reader (`quotes.ts`), so a deleted message, a channel
    made private or a blocked author shows "This was answered before." and no more
  - It looks among kept facts and earlier threads at once (`facts.ts`, `threads.ts`) and puts both to the same two questions. Facts are found by meaning
    (`docs/app/knowledge.md`), and only accepted ones open to the whole workspace count. A fact from chat is answered with the message it came from, so
    a deletion, a block or a channel made private hides both; one marked not right is hidden too
  - **Recorded decisions come first** (`decisions.ts` there, over `server/decisions/standing.ts`): the newest ten of the channel, and any the search came upon, read by id, so one
    recorded a moment ago counts. A message whose decision was replaced or is over is never offered as an answer. A suggestion nobody recorded changes nothing
  - A no is an answer: asked "is Ben working at Lovable?", a fact that Ben works at Mosaic settles it, and Echo says that fact
  - **How sure Echo must be** is the workspace's choice, in Settings → Ask Echo (`answer_sureness`: careful, balanced, eager; balanced until changed).
    What each asks for is `LEVELS` in `steps.ts`, and what each gives is in `docs/design/signals-from-chat.md`
  - One person gets at most `answers_a_day` in 24 hours, 20 until changed in the same place. After that nothing is looked for, with no eyes: the first thing to
    check when a question is passed over
  - Where a fact and a message both answer it, the fact is said, unless the message is from a later day. A question with no answer in its thread is never a source,
    so asking again does not hide the answer
  - What the asker once said themselves counts: everyone in the channel reads the reply
  - Its asker alone says Helpful or Not helpful, and the second deletes it. It needs Ask Echo on, as all that Echo says does
  - **The reply begins with the answer in a sentence**, "No, Ben Frost works at Mosaic.", above the source (`words.ts`). The decision model has settled which line
    answers and whether that is a yes or a no; the workspace's own chat model only words it, from that source alone, and the decision model checks the
    result, without its "No," (`SAYS`). A model that takes over 1.5 seconds is asked once more. With no model, no budget, six seconds gone or a failed check, the
    reply states the fact or quotes the message as it is
  - Yes or no is one choice, asked on its own (`VERDICT`): beside other questions, "is Ann *still* at Northwind?" was taken for not answered
  - The sentence is kept (`answer_words`) and shown to whoever may see its source. It goes when the message is deleted, and is hidden once that is edited
  - It asks for the lowest thinking (`light`). Three models of Workers AI only have on and off, and there it is off (kit edits `workersAiThinkingSwitch` in
    kit-contracts and `workersAiChatInputs` in kit-ai). A model not known to take a setting is sent none
  - **Its decision model is the workspace's** (kit edit `packages/kit-ai/src/decisions/workspace.ts`): its own from Settings → Providers, else the server's, else
    Clef on Cloudflare. It looks for decisions too. Never a chat model in its place: every message is asked about. The limits were measured with Clef
- **For Home, only Clef, on Cloudflare**, even where another engine is configured (kit edit `packages/kit-ai/src/decisions/clef-only.ts`). With none there, nothing is
  read. The agreement people are asked for names Cloudflare for this reason (`docs/app/policies.md`)
- Spending is counted as `knowledge.extraction`, under `KNOWLEDGE_TENANT_DAILY_COST_USD`

## Waiting for someone

The one part of Home that is not the person's own: cards that apps marked `waiting` (`docs/app/apps.md`), in the channels they are in.

- No model reads one, nothing is kept of it, and it is there with reading turned off. It is asked of the database at each visit
  (`server/home/waiting.ts`), from an index that holds only such cards
- It goes through `cardMayBeShown` in `noticing/shown.ts`, which is `mayBeShown` for an app's message. `mayBeShown` leaves apps out, as all that learns must
- The oldest 50 are listed, and the page says when there are more. They do not count as "needs you", so they never open Home in place of the last conversation
- Open Homes are told by `server/home/waits.ts` when one is posted, changed, settled or deleted, and when its app comes or goes. The nudge names nothing

## Private conversations

- A private channel or direct message is read for the Home of the people in it, while at least one of them has it on. Someone who turned it off has nothing
  kept for them, but what they write is still read for the others, who can read it anyway
- Rows hold a message's id, a kind and a person. Never its words, in a row, a log or a live event. **Every read of the words goes through
  `server/noticing/shown.ts`**, which asks again who may open the message now. Use it for anything new here
- No owner, admin or platform admin can ask for another person's Home. Echo, search and connected apps do not read it
- Turning it off deletes what was found: a person's own, or everyone's where the workspace does. Where the workspace has it off nobody can turn it on

## Changing the questions

The words and limits were measured. Change them in `apps/evals/scripts/chat-signals/` first, run it, and then here.
