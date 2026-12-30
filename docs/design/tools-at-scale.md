# Many tools for one agent

Status: agreed, 29 December 2026. Nothing here is built. **It is built in the kit, not as edits in Echo's copy of it**, and Echo takes it by
upgrading. What stays Echo's is listed under "Where each part goes". Put off: finding tools by meaning (`tools-index-later.md`) and letting the model write code (`tools-code-mode-later.md`).

## The problem

`runToolLoop` sends the full definition of every tool on every turn. What a question costs depends on what is connected, not on what was asked.
Echo's prompt went from 1,000 to 4,000 tokens to about 100,000 once services were connected.

Measured through the kit's own code on a local copy: 136 tools, 87 of Google's and 49 of another server's. Tokens are estimated at 4 characters each.

| | Characters | Tokens |
|---|---|---|
| Input schemas, as sent | 182,000 | 46,000 |
| Tool descriptions, as sent (cut at 2,000 characters) | 78,000 | 19,000 |
| The same 136 tools as signatures: names and types only | 16,000 | 4,000 |

The last row is the design: the model can be shown every tool for little, and sent the whole of the few it wants.

## Where each part goes

| Part | Where |
|---|---|
| Asking for the lists less often, credentials in memory, the hourly job, the MCP tool cache setting and its column | the kit: `kit-integrations`, with the setting's screen and contract |
| Cards, `load_tools`, `directory`, the numbers on each `chat` span | the kit: `kit-ai`, for the agent loop and for chat |
| A failed tool ends its span as an error; `integration.fetch` names the service and product; the job's spans; a warning when a connection changes state | the kit: `kit-ai` and `kit-integrations` |
| Turning cards on for Echo's agent, and which of its tools are always loaded | Echo |
| Who sees the answer (`sharedWithAll`, `calledBeyond`) | Echo: `messaging/server/echo/` |
| What may leave for houston (`houston-filter.ts`), its tests, `docs/app/houston.md` and `CLAUDE.md` | Echo |
| The 40 questions and their results | Echo |

The kit's parts are tested in the kit. Echo's tests pin only what Echo relies on: a kept list never holds up an answer, a disconnected account is refused at the
next call, and `load_tools` does not make an answer private.

## Decision

Each tool has two sizes.

- **Card**: always in the prompt, for every tool that is not already loaded
- **Everything**: the real tool, with all its server wrote, once the model asks for it with `load_tools`

There is no search, no index, no embedding and no summary written by a model. The model reads the cards and chooses. It can see that
`suggest_time(attendees, start, end)` answers "is Priya free on Thursday", though they share no word.

### Cards

- The tool's name, its fields with their types and which are required, `reads` or `changes`, and the first sentence of the server's description, cut at about 100
  characters. All of it by code
- Grouped by service, in a fixed order, so the text is the same from one question to the next and the prompt can be cached
- Only the tools this run holds, built first with the person's rights, the admin's choices and their connections, as now. A card can never add one
- They are the server's words, and the prompt says so

### `load_tools({ names })`

- Takes several names at once. The real tools are added to `tools` from the next turn, and stay for the rest of the run
- **Nothing the server wrote is left out**: every field's description, and the whole of the tool's own. A schema loses only `$schema`, titles and fields marked
  "Output only"
- What a description holds past 2,000 characters comes in the answer to `load_tools`, marked as untrusted data as `mcp_tool_instructions` marks it now. That tool
  is not offered where there are cards. 9 of the 136 tools are that long; the longest, Google's `update_doc`, is 35,400 characters
- A ceiling of 40,000 characters for one tool, so that no server can fill the prompt. What is cut there is said to be cut
- A name this run does not hold is answered with an error, and nothing is loaded for it

We do not use one `call_tool(name, input)` in place of this. It would keep the prompt's cache, but approvals, audit and private answers all go by a call's real name.

### Always loaded

- Echo's own: message search, the document tools, `find_people`, remember and `submit_answer`
- Web search, when it is on

Everything else is a card, Calendar and Gmail included. **Cards start only above 10,000 tokens of definitions**; below it everything is sent, as today.

### Not carried from one question to the next

Each question to Echo is a new run, so a follow-up in a thread loads its tools again, at the cost of a turn. If follow-ups prove slow, this is the first thing to
add, before any index: only tools that were called, only from the same person's earlier questions, only ones this run holds, up to about 3,000 tokens.

## In the loop

- `RunToolLoopOptions` gains `directory`, off by default, so every other agent works as now. `kit-ai` never learns what an integration is
- The logic is in a file of its own in `kit-ai`, with small hooks in `agent-loop.ts`, so that the chat loop can use the same one
- **Admission does not change**: the whole set is judged before the first turn, loaded or not
- **What is loaded is read from the transcript**, so a run parked for a week resumes with the same tools
- **For replay**, the request hash covers the names sent on that turn. The system prompt is hashed too, so the cards and the tools' hints are worked out once, from the
  whole set, and never change during a run
- A call to a tool that was not loaded takes the ordinary path: the same checks and the same approval. If its input is wrong, the answer carries the schema

## Asking for the lists less often

A second cost of having services connected, seen in houston on 29 December 2026. The kit's own code is the cause, kit 1.26 has not changed it, and it is fixed in the kit. It is
separate from the cards, and is fixed first, because it slows the answers we are about to time.

### What was seen

| | |
|---|---|
| The hourly job, trace `9fe89564…`, 0.17.0 | 404 of its 468 spans are queries on the integrations' tables, in 9.8 seconds |
| Echo, the 5 answers of 38 in three days that did it most | 61 to 110 such queries before the first model call, over 0.5 to 2.2 seconds. One of them then called no tool |

### Why

1. **Google says its lists are fresh for no time at all** (`ttlMs: 0`, for 7 of its 8 servers on the local copy; the eighth gives none). We raise that to one minute
   (`DECLARED_MCP_TOOLS_MIN_FRESH_MS`). So an answer more than a minute after the last asks all of them again, and the model waits
2. **Each HTTP request does its own bookkeeping.** `credentialFor` reads the credentials, then `accessTokenFor` reads them again. `touch` then sends an `UPDATE` that changes
   nothing when the connection was used in the last minute. The job made about 65 requests: 130 reads and 65 updates
3. **All of a service's servers are asked at once with an expired token.** Each finds it expired and tries to claim the refresh. One wins; the rest read the
   credentials again every 150 ms. That is about 30 more reads and 40 failed claims
4. **The job asks for the same lists once for every person connected**, though a workspace keeps one copy. It also reads each connection's counters in a query of its own

### The change

- **An answer never waits for a list it already has.** It uses the kept one, whatever its age. One older than the **MCP tool cache** setting (below) is queued to be fetched again, once for the
  workspace. Only a service never listed is waited for. The same goes for servers an admin added. This is safe: the server checks every call itself, and a failed fetch already falls
  back to the kept list
- **Credentials are held in memory for one piece of work** (below), so they are read once for it and not twice for each request
- **The token is made fresh once, before the servers are asked together.** The claim row stays as it is, for callers in different places
- **`touch` writes only when the row in hand is more than a minute old**, and once for each client
- **The hourly job fetches a service's lists once for a workspace**, and only when they are older than the setting. Each other person's connection is checked by refreshing its sign-in and opening one server. The counters are
  read in one query

### The setting: MCP tool cache

- In Settings → Integrations, beside which MCP servers are allowed, for owners and admins: "How long to keep each service's list of tools before asking for it again".
  15 minutes, **1 hour (the default)**, 6 hours or 24 hours
- One for the workspace, for Google and for servers an admin added alike. It takes the place of what the server says (`ttlMs`), which is what went wrong here
- Kept as a column on `integration_org_settings`, 60 minutes where a workspace has no row. The kit changes the table file only: each app
  generates its own migration when it upgrades
- It sets when a list is asked for again, never how long an answer waits. Connecting a service and an admin's Refresh still fetch at once

### Credentials in memory

- **Held by the client object** (`createIntegrationClient`), which lives for one tool call, one check of a connection, or one fetch of the lists. Every request made
  through it uses the credential it read first
- **Let go** after 60 seconds, a minute before the token expires, or at once when the vendor answers 401. It is then read again, with `stillPlaced` after it as now
- Requests that start together share the one read, and the one refresh. The claim row still guards against two Workers refreshing at once
- **Not a cache for the whole Worker.** Cloudflare runs many copies, and one cannot tell the others that somebody disconnected: a withdrawn sign-in would keep working in
  them until it expired, and opened tokens of many workspaces would sit in memory together. Held for one piece of work, a disconnection counts from the next
  call. What a shared one would save beyond this is about one query for each tool call

### What is given up

At the default, a tool Google changes may be described as it was for up to about two hours, and the hourly check no longer notices that one product alone fails for one
person. They find out when they use it, and so do we ("Seeing a failure in houston"). A sign-in that Google has withdrawn is found at the call, or by the hourly check, and no longer as the answer starts: the
call must then offer Connect as it does now.

### Done when

- An answer with lists already kept makes no request for a list, and fewer than 10 integration queries before the first model call
- The hourly job, with the same connections, makes fewer than 100 integration queries (an estimate, to be corrected once measured)
- Each failure in the table below is seen in houston as an error or a warning, by service and product, in a test with a fake server
- Tests count the queries and the requests: a kept list of any age, each choice of the setting, eight servers with one expired token (one read, one refresh), a connection removed
  between two tool calls (the second is refused), and a sign-in withdrawn between the list and the call. The
  kit's own tests of claims, places and health still pass (`pnpm test --kit kit-integrations`)

### Seeing a failure in houston

This has to ship with the change, since the hourly check will no longer find a single product failing. Today most such failures cannot be seen there:

| What fails | What houston gets today |
|---|---|
| Google cannot be reached, or times out | an error span, named only `POST` |
| It answers 403 or 500 | a `POST` span with the status, not marked as an error, and naming neither the service nor the product |
| It answers 200 and says the tool failed | nothing. The answer is ordinary text to the loop, so `execute_tool` ends well: `runHandler` does not ask `Tool.isFailure` |
| The job finds a connection broken | one info line of counts for the workspace, not which service or why |
| Any request made by the job | no span |

In the week to 29 December houston had 52 tool spans and 131 of these requests, none marked as an error. That may be true, but it could not have told us otherwise.

- **A tool that answers with a failure ends its `execute_tool` span as an error**, by `Tool.isFailure`, with a type from our own list: `mcp_refused`, `mcp_unavailable`,
  `mcp_not_supported`, `credential_refused`. Somebody who has not connected an account is not a failure
- **A request's span is called `integration.fetch`** and carries the service and product (`google`, `drive`), or the short name (`slug`) of a server an admin added. 4xx
  and 5xx are errors, except the 401 that a refresh then mends
- **A connection that changes state writes a warning of its own**: service, product where known, from, to, and the code
- **The job's requests get spans too**, so its trace says what the queries were for
- **An added server's name and its tools' names may leave**, and so may those of Google's tools (decided 29 December 2026: only admins read houston). It is an exception to "nothing a person typed or named may leave", so
  `docs/app/houston.md` and `CLAUDE.md` say so in the same change. Only the slug and the tool's name as the
  model calls it, which have a fixed shape: never a title or an address
- **Only the name of a tool the run holds.** A model may call one that does not exist, by any name it likes, and that could be somebody's words: it stays `other`. The
  runner knows which it is, so it marks the span, and `houston-filter.ts` lets the name out only with that mark
- Never the vendor's words, an address, or what was asked. `houston-filter.ts` gains these fields, and `houston-content.test.ts` checks them

Then one monitor on the share of failed calls for each service and product. One person's failure is a count there and not an alert: it is often their own access.

## Who sees the answer

`sharedWithAll` and `calledBeyond` treat a call they do not know as the asker's alone. `load_tools` returns definitions and nobody's data, so both must leave it out, or
every answer that used it in a channel would be private. The tools it loads count as they do now when they are called.

Tests: a guest in the conversation, a connection the workspace shares, and a person's own. Check also whether `mcp_tool_instructions` makes answers private
today. From the code it seems to; nobody has run it.

## Telemetry

Each `chat` span gains numbers only: tools held, tools sent, estimated tokens of definitions and of cards. `load_tools` joins `TOOLS` in `houston-filter.ts`. The names of
connected services' tools are sent too ("Seeing a failure in houston"), so houston also shows which are used.

## How we will know

40 questions, run on today's build and on this one: needing no service, one, or two; a write; asks that share no word with the tool's description; and about 8
follow-ups, timed apart.

- **Real**: the model, the loop, and the 136 definitions, saved once to a file. The other server's 49 are read through first, and kept out of git if they are private
- **Invented**: what the services answer. One small fixed world of a calendar, mail and files. The server is a small one of ours on `@modelcontextprotocol/server`,
  already a dependency, unless the one in the kit's tests will do (`packages/kit-integrations/tests/api/integrations-mcp-fake.ts`). Google is faked by replacing `fetch`, as `echo-google.test.ts` does
- **Scored by code where it can be**: the tools needed were called with the right main inputs, and none that should not have been. A write is right when it reaches the
  approval with the right input
- Each question three times, taking the median. GLM 5.3 first, then one Claude model
- Before release, about five questions that only read, on a real account

| Measure | Bar |
|---|---|
| Right answers | at least as many as today. If the model picks wrong tools, mend the cards |
| Median time, questions that need a service | no slower than today |
| Prompt, no service needed | about 9,000 to 12,000 tokens, from about 100,000 (estimated) |
| Cost | reported, and decides nothing |

The index is built only if the time fails after carrying tools over was tried, or a real workspace's cards pass about 10,000 tokens.

## Order of work

1. **Ask for the lists less often**, in the kit, in a release of its own. Upgrade Echo, change its houston filter in the same release, then look at the same job and
   answers in houston
2. **Measure.** The fake server, the questions, the numbers on each span, and today's results
3. **Cards and `load_tools`** on a kit branch, for the agent loop, off by default. On a branch of Echo that uses it, turn them on and change who sees the answer
4. **Compare** against the table above. Only then is it released in the kit, still off by default, and turned on in Echo
5. **The chat loop** (`runStreamingChat`), in the kit, in the release after. Echo has the kit's Chat off, so it does not wait for this

## Sources

- Anthropic: [tool search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool)
- OpenAI: [tool search](https://developers.openai.com/api/docs/guides/tools-tool-search)

Both can load a tool without losing the cached prompt. Their adapters may use that later; adding to `tools` works with every model and comes first.
