# Gantry

Answering Gantry where its cards are, and starting its work from a link. Gantry posts its cards as an app of its own (`docs/app/apps.md`); this
is the other direction, as the person looking. The routes and shapes: the header of `packages/shared/src/gantry/index.ts`. The domain is
`apps/web/src/gantry`, and Gantry's side is its own `docs/app/mcp.md`.

## Setting it up

1. In Gantry: the feature `mcp` is on, and an admin turns on Settings → MCP server with **all tools**. With reading only, the cards show and
   every press says that Gantry does not let apps do this
2. In Echo an admin adds Gantry in Settings → Integrations, with its address. One a workspace. *AI tool connections* must be on as well: that
   page says so, and turns it on
3. Each person connects once, from the line under a card that waits or from My connections, and allows changes on Gantry's page

Neither reaches the other on a local machine: each asks the other's public address.

## Who sees what

**Gantry decides, and is asked as the person looking.** One person's connection is never used for another. Nothing read is kept on the server;
the reader's browser keeps it for a minute. No word of a question or an answer is in a log line or an audit row.

| Reader | Sees |
|---|---|
| Connected, and Gantry lets them | the buttons |
| Connected, and Gantry does not | "An admin can answer this" |
| Not connected | "Connect Gantry to answer here" under what waits, until they put it away in that browser |
| A guest, or while Gantry is away | the card or the link alone |

## What is under a message

By the extension `messages.link-cards`, at most three links a message. A component is given the `links` of the words or, for a card an app
posted, the card's own link and the `card`. What goes under which: `underCard` in `packages/shared/src/gantry/words.ts`.

- **All of a task's questions have one address.** So a card that is settled never offers the next question, and a card that does not hold the
  words of the question now open has them written under it
- Buttons are drawn from what Gantry says this person may do, never from a role in Echo
- **Echo's own calls ask for no approval**, so whatever ends, starts or spends asks first here, with about what it costs. An option and a plain
  Approve are one press
- What was pressed once cannot be pressed again until Gantry has answered, from any message about the same thing. A refusal is shown in place, and
  the thing is read again
- It is read again when the card changes, after a press and when the window comes back; never for a message off the screen

**Everything Gantry says is read leniently** (`server/gantry-api.ts`): what is missing or new counts as not said, and a question that was not
understood is answered in Gantry. The sum in "Approve $10.00 more" is read from Gantry's sentence, since it has no field for it.

## For the assistant

`@echo` has the same tools as the asker. Reading runs; all seven that change something ask first, and *Always allow* warns that Echo would then
approve work and spending in Gantry without asking.

Pinned in `apps/web/tests/gantry/{api,ui}`
