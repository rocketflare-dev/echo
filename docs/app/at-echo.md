# Ask Echo and @echo

The contract is `packages/shared/src/at-echo/`; the server is `apps/web/src/messaging/server/echo/`.

1. Sending a message that asks saves Echo's reply at once, `thinking`, in the thread. With Ask Echo
   turned off in Settings, Domains, nothing is saved.
2. Once it has answered the request, the send starts the `messaging.echo` run as the asker
   (`startEcho`). If that fails for a reason that may pass, `messaging.ask-echo` is queued and tries
   again. A limit reached or Echo switched off ends the reply at once.
3. The run searches with the question's own words (and, for a follow-up, the thread's first message)
   before it asks the model, so a simple question takes one model call. A harder one takes as many
   steps as it needs, up to the app's `AGENT_MAX_TURNS`. After 8 minutes it answers from what it has, because one attempt
   of a run may take 10. One answer may cost $2 at most, inside the workspace's daily limit.
4. The run's last step writes the answer into the reply, after asking again whether Echo is on and the
   asker may still read the question and its sources. The `kit.agent-run.settled` event does the same
   for a run that failed or could not post, and queues the notification.

Posting from the run uses `ctx.platform.realtime`, which the kit's runtime hands a run but its type
does not name. Without it the run leaves the answer to the event, so no tab is left stale.

Every ending that is not an answer says why in the message's text (`ECHO_SAYS`). The hourly
`messaging.end-stale-echo` ends a reply still `thinking` after 30 minutes: a job dropped because the
asker left or messaging was turned off, or a run stopped by force, announces nothing. So such a reply
can show as working for up to about 90 minutes.

Echo's messages are never edited, indexed or searched. Its asker may delete one, and so may an owner
or admin in a public channel. A cap reached while a run is going is told apart from another failure
by the run's error sentence (`SPENT` in `settled.ts`): the kit's settled event carries only a status.
There is one cap, `ECHO_DAILY_COST_USD` a day for a workspace.

## While it works

- **Steps** (`packages/shared/src/echo-steps/`, `echo/steps.ts`): as each tool starts and ends, the last three are sent to the
  asker's own devices and to nobody else, because a search's words or a service's name may be private. They are stored
  nowhere, so a page opened halfway shows them from the next one on. Everyone else sees only that Echo is at work
- **Stop** (`echo/stop.ts`): on the reply, for the asker alone (`mayStop`). It ends the reply first, then cancels the run. What
  a connected service was already doing may still finish there

## Guests

A guest is somebody from outside the workspace, in the channels they were invited to, public ones too (`docs/app/guests.md`). The rule: where
a guest reads the answer, it holds nothing they could not read. Code decides it, never the prompt. Pinned in
`apps/web/tests/messaging/api/echo-guests.test.ts`.

- **A guest never asks.** Their "@echo", and their reply in a thread Echo is in, are ordinary messages (`asksEcho`). The send,
  `readQuestion` and `readableQuestion` refuse a guest's question too, the last two by the role in the database
- **A member asking where a guest is** gets that conversation alone: no public channel (`askedReach`), no document, no fact,
  nothing to remember, and `find_people` finds only the people in it. What the channel tells Echo is its own, so it stays
- **Anything else it used makes the answer the asker's**: any connected service, one the whole workspace shares and web search
  included, and `find_people`, whose addresses a guest does not see. They may still choose Show to channel
- **A guest who joins while Echo works**: the run records at its start whether a guest was there (`withGuest` in its output).
  As the answer is posted, under the channel's lock, one made without a guest where there is one now is the asker's alone.
  Searches made after they joined are already narrowed
- **A community channel** always counts as read by a guest, and there every change asks first (`docs/app/community.md`)
- An answer Echo gave before the guest came is history, like any message. In a public channel it may have drawn on others: whoever
  invites is told so
- **A guest's words in a public channel** reach every member's Echo. They are marked and counted as an app's are ("What apps post"):
  once a run has read any, a tool that changes something asks first

## What a channel tells Echo

A channel's settings hold up to 2,000 characters for Echo (`echo_context`, `packages/shared/src/channel-settings/`). A
question asked in that channel carries them, as data; one asked anywhere else, Ask Echo included, does not. Everyone in the
channel can read them. They widen nothing Echo may read.

## Asked about one message

"Ask Echo about this" on a message sends an ordinary question in its thread, with `aboutId`
(`packages/shared/src/ask-about/`). It must be the thread's original or one of its replies, or the send is a 409.

- The run always reads that message, which a long thread would otherwise leave out, searches with its words beside the
  question's, and tells the model that "this" means it. What Echo may read does not change
- A follow-up that does not mention Echo is about the same message; a new `@echo` is about none (`echo/about.ts`)
- Editing or deleting the message gives the questions about it a new `rev`, so open tabs stop showing its old words

## What apps post

An app (`server/apps/`) may pass on text written by people outside the workspace, so what Echo reads of one is marked,
by code, for the model and for the code. Pinned in `apps/web/tests/messaging/api/echo-apps.test.ts`; the marking is
`echo/from-apps.ts`, the asking `echo/always.ts`.

- **What the model is given**: in the thread, the message "ask about" names, both searches and the decisions, the author is
  "Houston (an app)" and the words stand between two lines holding a code made for the run, so nothing written in them can
  end the passage. An app's name is plain words there, never marks
- **Echo's earlier answers**: an answer keeps the names of the apps its run had read (`echo_apps`, sent to no reader), since it may
  repeat their words. A later question in the thread is given it as an app's, and so on down the thread
- **What counts is the transcript**, so a run that waited for an approval or was tried again still knows
- **From then on every tool that changes something asks first**, "@echo remember this" included, whatever the person or an
  admin set. A tool that only reads never asks for this, and Off stays off. Approving covers that one call. The card says
  why (`appWhy`), naming at most two apps, and does not offer Always allow; sent anyway, it is a 409. A tool that would
  have asked anyway keeps its usual card
- **In the same step as the first read**: the kit asks about a step's calls before any of them runs, when nothing has yet
  been read. So, in a workspace with apps, a change that would ask nobody and was made beside a search of messages or
  `list_decisions` does not run (`holdBack`): Echo is told to make it again once it has read the result, and it then asks
  or runs by what was read. Such a call does not make the answer the asker's

Facts, Home, noticed decisions and earlier answers read people's words only, so none of them holds an app's.

## Ask Echo, a person's own conversation

A direct message with one member, made on first use (`POST /api/messaging/direct-messages/echo`,
`dm_key` `echo:<user id>`). Nobody can be added to it.

- Every message in it asks. A top-level message starts a thread and a reply asks again; the thread is
  all the context the model is given. A message of files alone is told Echo reads text only.
- **Decisions**: `list_decisions` gives those people recorded and that still hold, within the same reach as the search. The search marks a message that is one
  (`holds`, `no longer holds`, `is over`) and adds what replaced it (`echo/search.ts`)
- Echo searches everything the asker may read (`askedReach` in `conversation.ts`, read from the
  database in the query). Elsewhere it searches public channels and that conversation. An answer that
  drew on a channel the asker has since left is not posted.
- Nothing said in it is indexed, searched, listed under Mentions, or counted as unread.
- Clear (`POST …/echo/clear`) deletes its messages, replies, reactions and files for good and keeps
  the conversation. There is no column for it: `lastRev` jumps to the next multiple of 10⁹, and
  `/changes` answers `reset` to a tab that last read before it (`clear.ts`). The agent runs, which
  only their requester can see, keep their input and output.

## "@echo remember this"

In a public channel, while facts are kept from chat (`docs/app/knowledge.md`). `messaging/server/facts/remember.ts`, pinned in
`apps/web/tests/messaging/api/chat-facts.test.ts`.

- **What it reads**: in a thread, the whole of it, or for a long one the first message and the latest 50. Outside one, back to the last gap
  of 15 minutes, 50 messages at most. Asked with its own words, it saves those words, and uses the rest to see who or what is meant
- **It saves at once and does not ask.** The reply lists what was kept, written by code from what was saved (`keptWords`), and links each
  thing it is about to its page of facts. Everyone in the channel sees the list
- **Correcting one**: whoever asked, an owner or an admin can change a fact there or say it is not right. The link goes once none of the
  reply's facts about that thing is kept
- **Whoever asks chooses what is kept**, a birthday or where the mugs are too. With no key for it, it gets one of its own, and what is no
  customer, partner, project, person or competitor is kept as `ask-echo.other`, a type only this uses (`askedOnly`, kit edit)
- Before saving, code checks each value against its key, and that its quote is in one of the messages read.
  What a document contradicts is saved beside it as a disagreement, and the reply says so. It keeps only the messages the facts cite
- A workspace set to have every tool ask first still gets the card, with each fact and the words it came from
- `apps/evals/scripts/chat-facts/remember.ts` asks the real model about invented chats. Run it after changing the prompt
- In a private channel, a direct message or Ask Echo, Echo says it cannot. Private facts cannot be kept apart yet
- An answer from a fact kept from chat links to the message that said it

## Connected services, and private replies

The contract is `packages/shared/src/echo-tools/`; the server is `echo/services.ts` and `echo/ask-person.ts`.

- A run is offered the tools the kit hands every agent run (`ctx.tools`): AI tool connections, integrations, and any a plugin
  brings, built for the asker, with their rights and their own connection where they have one. The kit's document and fact
  tools are taken out of it and built again for where Echo was asked (`docs/app/knowledge.md`)
- With such tools it is also told who asks, their time (`timeZone`, sent with the
  message) and may look up people by name (`find_people`)
- **Who sees the answer is decided by code** (`sharedWithAll` in `echo/services.ts`; with a guest, see Guests above), from the calls the run made. It is open to
  the conversation when each was `search_messages`, `list_decisions`, a document tool, web search, `find_people`, or a service through the connection an admin
  made for the whole workspace. Whose connection acted is read from the kit's record of each call (`audit_events`,
  `connectionOwner`), so a tool that may use either is judged by the one it used. A person's own connection, a call with no
  record, any other tool, or being given an earlier private answer makes it the asker's alone (`private_to_user_id`). Nothing
  the model writes changes it. In Ask Echo nobody else reads, so nothing is marked
- **Show to channel** (`echo/show.ts`): the asker alone may open their private answer to everyone who can read the conversation.
  It asks them first, and is not taken back. The phone app does not have it yet
- **`toMessages` is the one place that hides it** (`echoOf` in `server/extras.ts`). Whatever else reads a message's body must
  leave such rows out or check the person: `echo/about.ts`, `echo/thread.ts` and the two notification queries do. Echo's
  messages are in no search or index. `private_to_user_id` has no foreign key on purpose: one that cleared it would show the text
- **Approval**: the loop stops before the tool runs, `showAsk` writes what it would do into the reply (`asking`), and the asker's
  answer (`POST …/messages/:id/answer`) resumes the run. Anyone else gets a 404, owners included. Declining does not end the run:
  Echo is told, and says so. An ask nobody answers ends the reply when the kit expires it
- **Always allow** (`echo/always.ts`): the asker may let one tool run for them without asking. It takes the place of their Approve
  only: a service's own question still comes. For a service they connected it is saved as their choice under My connections
  (`Tool.ownChoice`, `alwaysAllowOwnTool`), so the two always agree. For the web, or a connection of the workspace's, it is in
  `messaging_echo_always`: one person's, by the tool's name and the server an admin added, so another server given that name is not
  let through. It is not offered, and does not count, while the workspace has every
  tool ask first or limits Echo's autonomy. They take those back on their account page
  (`ui/echo/AlwaysAllowed.tsx`)
- **An address Echo chose itself** is asked about every time, whatever is set: a page it read could otherwise have it send what it
  knows out in a link. The card says so (`why`), and does not offer Always allow
- **The notification** that a run waits opens the thread: the agent's `askLink` (`AgentMeta`)
- **A service's own question** (Google: "Send invitations?") is shown on the same card with the service's choices, to the asker
  alone. A change in Google starts on Needs approval, so Echo's Approve comes first, then Google's question where it has one.
  An admin choosing Always allow for the tool leaves only Google's, and a change Google does not question happens at once. A phone app that knows no choices
  gets a 409 `choose_one` where there are several, and nothing is done. Pinned in `apps/web/tests/messaging/api/echo-google.test.ts`
- A run that has read what an app wrote asks before every change, Always allow or not (What apps post, above)
- An admin chooses for each tool. Off is final. Needs approval and Always allow are where it starts: each person may choose any of the
  three for their own connection. One on Always allow runs without asking, changes included. `trusted_only` still makes every tool ask
- Many connected tools are sent as a line each, and the model loads the ones it needs with the kit's `load_tools` (`toolCards` in
  `echo/agent.ts`). Web search is always sent in full. Loading reads nobody's data, so it never makes an answer private
  (`aboutTools` in `echo/services.ts`), pinned in `echo-tool-cards.test.ts`. To compare it with sending every tool, with the live
  model: `apps/evals/scripts/tool-cards/run.ts`

- **What an answer cost** is at the right of Echo's name, with its tokens. The asker sees it grow: after each of the model's turns the total so far
  is sent with the steps. `echo_spent` is written once, when the run has ended (`echo/spent.ts`). Everyone who may read the answer sees it but a guest. An answer with no run behind it (an earlier answer) has
  none, and a model with no known price shows its tokens alone. Pinned in `echo-spent.test.ts`
- **Runs, for owners and admins** (`/agents/runs`): everyone's are listed, with who asked. Somebody else's opens as an outline: when, how
  it ended, the model, tokens, cost, which tools it called, which failed and which it loaded and never used. The server leaves out what was asked,
  read and answered, and the conversation. Every other door to the run stays the asker's. Pinned in `run-outlines.test.ts`

### Owners reading it ("family mode")

An owner may turn on reading Ask Echo, in Settings, Ask Echo. It is off until then. The contract is
`packages/shared/src/echo-oversight/`; the server is `echo/oversight.ts`.

- **It is a record beside the conversation, and no way into it.** While it is on, each question, each edit of one and each
  answer is also written to `messaging_echo_records`, in the transaction that saves it. Owners read only that table.
  `access.ts`, search and the runs have no exception
- Owners only. The service asks the database for the caller's role, so an admin, and a platform admin who is no owner here, get a 403
- An edit or an answer is kept only when its question is, so nothing asked before it was turned on is ever in it
- Deleting a message or Clear leaves the record. It goes when the person leaves the workspace
- Every record refers to the setting's own row (`messaging_echo_oversight`), so turning it off deletes them all. A send at that
  moment holds that row, so none is left behind
- Members are told twice: an email to each when it is turned on, and a line over the message box for as long as it is on
  (`channelSchema.ownersRead`). An owner may hide the line (`notice`): someone who joins after that is told by nothing
- An owner opens a person from Settings, Ask Echo and reads it on the screen Ask Echo has (`/ask-echo/of/:userId`), with nothing
  to write in or press. An edited question shows what it said before
- It holds words only. An answer can quote a private channel or direct message the asker is in, which the page says
