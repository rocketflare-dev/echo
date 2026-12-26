# Ask Echo and @echo

The contract is `packages/shared/src/at-echo/`; the server is `apps/web/src/messaging/server/echo/`.

1. Sending a message that asks saves Echo's reply at once, `thinking`, in the thread. With Ask Echo
   turned off in Settings, Domains, nothing is saved.
2. Once it has answered the request, the send starts the `messaging.echo` run as the asker
   (`startEcho`). If that fails for a reason that may pass, `messaging.ask-echo` is queued and tries
   again. A limit reached or Echo switched off ends the reply at once.
3. The run searches with the question's own words (and, for a follow-up, the thread's first message)
   before it asks the model, so a simple question takes one model call. There are never more than two:
   the first answers or searches again (up to three searches at once), the second must answer.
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

## Ask Echo, a person's own conversation

A direct message with one member, made on first use (`POST /api/messaging/direct-messages/echo`,
`dm_key` `echo:<user id>`). Nobody can be added to it.

- Every message in it asks. A top-level message starts a thread and a reply asks again; the thread is
  all the context the model is given. A message of files alone is told Echo reads text only.
- Echo searches everything the asker may read (`askedReach` in `conversation.ts`, read from the
  database in the query). Elsewhere it searches public channels and that conversation. An answer that
  drew on a channel the asker has since left is not posted.
- Nothing said in it is indexed, searched, listed under Mentions, or counted as unread.
- Clear (`POST …/echo/clear`) deletes its messages, replies, reactions and files for good and keeps
  the conversation. There is no column for it: `lastRev` jumps to the next multiple of 10⁹, and
  `/changes` answers `reset` to a tab that last read before it (`clear.ts`). The agent runs, which
  only their requester can see, keep their input and output.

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
