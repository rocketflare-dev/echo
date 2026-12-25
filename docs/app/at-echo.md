# @echo

The contract is `packages/shared/src/at-echo/`; the server is `apps/web/src/messaging/server/echo/`.

1. Sending a message that asks (a mention, or a follow-up in a thread) saves Echo's reply at once,
   `thinking`, and queues `messaging.ask-echo`. With Ask Echo turned off in Settings, Domains,
   nothing is saved.
2. The job starts the `messaging.echo` run as the asker. A refusal ends the reply and is not retried.
3. The settled run fills the reply in (`settled.ts`), after asking again whether Echo is on and the
   asker may still read the question.

Every ending that is not an answer says why in the message's text (`ECHO_SAYS`). The hourly
`messaging.end-stale-echo` ends a reply still `thinking` after 30 minutes: a job dropped because the
asker left or messaging was turned off, or a run stopped by force, announces nothing. So such a reply
can show as working for up to about 90 minutes.

Echo's messages are never edited, indexed or searched. Its asker may delete one, and so may an owner
or admin in a public channel.

A cap reached while a run is going is told apart from another failure by the run's error sentence
(`SPENT` in `settled.ts`): the kit's settled event carries only a status.
