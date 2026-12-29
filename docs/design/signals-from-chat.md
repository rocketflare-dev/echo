# Signals from chat

**Status: tried on invented chats on 2026-12-28, and now being built.**

**Goal**: three things Echo could notice without a large model reading everything, and without lists of patterns:

1. A question that was answered before, answered by Echo in its thread (at first shown to the person asking alone; changed on 2026-12-29)
2. Decisions, suggested for a channel's dated list, which a person confirms
3. Home: what you said you would do, and questions still waiting for an answer

**The approach**: Clef, Cloudflare's small decision model, answers typed questions with a probability, and code decides what follows. It writes no
text, so what is shown is always a colleague's own message. There is no pattern matching on words, so other languages work the same way in principle; only
a few German, Norwegian and Spanish lines were tried.

## 1. Answered before

| Step | By | Goes on when |
|---|---|---|
| A new message in a public channel, not a reply, not to Echo, by a person | code | always |
| Does the writer need something a colleague could know? | Clef (`clef-flash` in the trial) | 0.4 or more |
| The 12 nearest earlier threads | search by meaning (`bge-m3`) | always |
| Which line answers it, or none? Newer counts over older | Clef | some line at 0.5 or more |
| Would that thread settle it, and does it still hold? | Clef | 0.5 or 0.7, below |

A question mark is no use as the first step: over half of the messages with an answer had none.

Two sets were tried. The **easy** one has 36 threads and 76 messages, all by the same author. In the **hard** one another model wrote 142 messages
and 140 more threads that look like the right ones but are about something else.

| Set | Shown at | Right answer shown | Shown wrongly |
|---|---|---|---|
| Easy | 0.7 | 31 of 40 | 1 of 76 messages |
| Hard, without the last step | – | 36 of 71 | 55 of 142 |
| Hard | 0.5 | 33 of 71 | 9 of 142 |
| Hard | 0.7 | 23 of 71 | 4 of 142 |

- **The last step makes it usable.** Three of the four wrong ones at 0.7 look right on reading: a made-up thread happened to answer the
  question too. The set's labels were not corrected for this
- **Search loses the most**: the right thread was in the first 12 for 47 of 71. Echo's real search also matches words and re-ranks, which was not tried here
- **Clef and not `clef-flash` for the choice**: in a two-part version of this, flash showed about twice as many wrong answers
- **Cost**: $0.0003 (easy) to $0.00045 (hard) a message, where most messages were questions. In real chat few are, and the rest stop at the first
  small check. A call takes about 0.15 s

**As built**, with Echo's own search, on the same hard set: the right thread was in the first 12 for 35 of 71, and at 0.7 it showed 21 of 71 right and 3 of 142
wrongly. So it says less than it could, and is as seldom wrong. Matching words as well as meaning did not help here: any shared word counts, and only 20
passages are compared. Searching by meaning alone is the next thing to try, and needs a kit edit.

**Kept facts** go through the same steps, found by meaning. The right fact is about 0.43 to 0.76 near and the nearest where none answers 0.37 to 0.66, so nearness alone
cannot decide; it only leaves out what is far off (0.45 for Echo's tool, 0.5 in the search box).

**Yes or no** has a question of its own in the second look, in its own call: yes, no, left open, or not that kind of question. The choice of a line takes "works at Tessel" for
no answer to "working at Lovable?" (0.39), so a no does not wait for it. At first yes and no were a question each, beside the first one. Then "is she *still* at
Lovable?" got no answer (0.2 to 0.6, where a no needed 0.8). As one choice, right noes are at 0.6 or more and the near misses tried under 0.5. The three likeliest threads are looked
at, not one, and the two likeliest facts whatever the choice says: the nearest is at times about the other name in the question.

**Three levels**, chosen in Settings. Shown right, of the messages that have an answer; shown wrongly, of all messages:

| Level | Everyday questions | Kept facts | Hard, as people write | Shown wrongly |
|---|---|---|---|---|
| Careful | 16 of 40 | 34 of 44 | 8 of 71 | 2 of 295 |
| Balanced | 33 of 40 | 41 of 44 | 25 of 71 | 7 of 295 |
| Eager | 38 of 40 | 42 of 44 | 35 of 71 | 16 of 295 |

Every step asks the workspace's decision model, here Clef. The first small check used to go to `clef-flash`, a sixth of the price (now about $0.00009 a message):
that showed a few more right and a few more wrong.

The limits were set after looking at these samples, so a real workspace will do somewhat worse. Of the 7 wrong ones at Balanced, 2 came from a no.
A no at 0.5 in place of 0.6 there would add two wrong answers and no right one.

**In a sentence.** The default model of Workers AI (`glm-4.7-flash`) worded 84 right answers: 81 passed the check, and the other 3 were wrong and would be stated as
they were kept. Without thinking it takes 0.5 s and 27 tokens; with it, 3.8 s and 380. One in ten took 3 to 17 s, so a second is asked after 1.5: now nine in ten are under 1.9 s.
Left to itself it muddled yes and no ("Yes, Ned Marsh works at Tessel", asked about Lovable), so the decision model settles that first. The check is a choice (the same, more,
or something else) on what comes after the "No,": none of 16 bad sentences got by, where a yes-or-no question on the whole let 2 of 12 by.

## 2 and 3. Decisions, promises, open questions

One Clef call for each quiet stretch the facts reader already takes, with three yes-or-no questions for each line. 14 invented stretches, 61 lines, yes at 0.7:

| | Found | Wrong |
|---|---|---|
| Decision | 6 of 7 | 0 |
| Promise ("I'll move the campaign") | 5 of 5 | 1 ("will do") |
| Question nobody answered, or a request nobody has done | 4 of 4 | 0 |

Measured apart, on short invented chats and the live model: whether something is still asked of somebody, requests included, 18 of 18; whether an
earlier find is settled by what was said later, 16 of 16. A question that has replies is judged with its thread, never in the channel alone.
Both sets are small and were written with the wording.

- **Decisions left this reading on 2026-12-29** and are asked of each message as it is sent. "We will go to the pub on Friday at 5pm" was 0.96 alone and 0.53 in a real
  reading, beside an old open question and the other questions. `run.ts decided` measures the app's own call: 29 of 29 decisions at 0.6, and 1 wrong of 78 other lines ("we go with
  the new queue", reversed later), with or without chatter before it; questions stay at 40 of 40. Three things mattered: saying what a yes and a no are, the writer's name before the
  message (without it 24 of 29), and asking both questions even where only a decision is wanted (alone, 4 wrong). The set is small, and written by who wrote the question
- **The other Clef models, on the same set**, each at the limit that suits it best. `clef` at 0.6: 29 of 29 decisions, 1 wrong. `clef-2`, at the same price: 28 of 29 and 1 wrong at 0.8
  after chatter, 27 as said. `clef-flash`, at a sixth of the price: 27 of 29 and 5 or 6 wrong at 0.8. The words and the limit were tuned with `clef`, which favours it. At the app's
  0.6, `clef-2` is wrong 5 or 6 times and `clef-flash` 8, so a change of model needs its own limit
- **Until when a decision holds** (`run.ts over`, 24 decisions, 11 of them for one occasion): with a choice among 60 real days and at 0.3, no wrong day. What it is not sure of ("this week")
  gets none, and stands until somebody changes it
- **These numbers flatter it.** The wording for decisions was changed after the first run took "the office is closed on the 24th" for one, and tried on the same chats
- **Cost**: $0.0004 a stretch for all three, so about $0.08 a day for 200 stretches, on top of about $0.12 for facts
- **Replacing an earlier decision**: search finds the five nearest, Clef picks one or none. Right for 11 of 12. This is what failed when a decision was tried as a
  fact, because every reading gave it another name. Here it needs no name
- A decision is kept as its message, its date and who said it. If a tidier sentence is wanted, write one when a person presses Record it

**Most of Home needs no model**: mentions, unanswered direct messages, replies in your threads and Echo's questions to you are queries on
what is already stored. Only promises and open questions come from the reading above.

## Decided by the owner, 2026-12-28

- Home reads all of a person's channels and direct messages, is private to them, and is on until they turn it off
- No silent test on real channels first: build all three, and make each possible to turn off

## Rules for building it

- **Answered before** and **decisions** are for public channels. In a private channel a person records a decision by hand
- **Home** reads every conversation its person is in, private channels and direct messages too. What it finds is that person's alone: no other member, owner
  or admin sees it, and it goes when they leave the conversation
- An earlier answer is a reply everyone in the channel reads (the owner's choice, 2026-12-29). It quotes a message of a public channel: not deleted, not by
  someone the reader blocked, not an answer private to someone else, and never for a guest's question. Eyes show that Echo is looking
- A limit for each person a day, a "Not helpful" button that deletes the answer, and silence whenever a call fails
- All of it counts against the workspace's daily cap

## Not known yet

- How it does on real chat. Everything here is invented, and the limits were chosen after seeing both halves of each set
- How many real messages pass the first check, which decides the cost

## Run it again

From `apps/web`, for a few cents, each in one to two minutes:

```bash
pnpm exec tsx ../evals/scripts/chat-signals/run.ts funnel --hard --verbose
pnpm exec tsx ../evals/scripts/chat-signals/run.ts lines --verbose
pnpm exec tsx ../evals/scripts/chat-signals/run.ts replaces
```
