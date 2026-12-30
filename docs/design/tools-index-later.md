# Later: finding tools by meaning

Status: **put off**, 29 December 2026. Nothing here is built. `tools-at-scale.md` replaced it with something simpler: every tool's card in the prompt, and
`load_tools`. This is the first design as it was written, kept so that nobody has to work it out again.

**Pick it up only if** Echo with cards is slower than today on questions that need a service, or a real workspace's cards pass about 10,000 tokens
(about 180 tools).

Known to be wrong or replaced in what follows:

- `find_tools` and `load_tools` would make an answer private: `sharedWithAll` and `calledBeyond` count any call they do not know as the asker's
- Section 3's cuts were dropped. A loaded tool is sent with everything its server wrote
- The system prompt is hashed for replay too (`systemHash`), not the request alone
- The three model calls that write a usage row and no span are still to be fixed, whether or not this is built

## The problem

`runToolLoop` sends the full definition of every tool on every turn. What a question costs depends on what is connected, not on what was asked.
Echo's prompt went from 1,000 to 4,000 tokens to about 100,000 once services were connected.

### What the size is made of

Measured through the kit's own code on a local copy: 136 tools, 87 of Google's and 49 of another server's. Tokens are estimated at 4 characters each.

| | Characters | Tokens |
|---|---|---|
| Input schemas, as sent | 182,000 | 46,000 |
| Tool descriptions, as sent (already cut at 2,000 characters) | 78,000 | 19,000 |

- **Two thirds of the schemas is prose**: 122,000 of 185,000 characters are the descriptions of single fields. Gmail's `search_threads` spends 7,400
  characters on five fields
- **A few tools are huge and most are small.** The largest schema is 12,700 characters; the middle one is 550
- The kit turns each schema into zod and back. That is not a cause: 185,000 characters in, 182,000 out

### What shrinking alone would do

| Schemas, all 136 tools | Characters | Saved |
|---|---|---|
| As listed | 185,000 | |
| Without `$schema`, titles and fields marked "Output only" | 176,000 | 5% |
| And each field's description cut at 200 characters | 146,000 | 21% |
| And cut at 100 | 125,000 | 32% |
| Names and types only, as a signature | 16,000 | 91% |

So trimming is worth doing, but cannot fix this. **The saving is in sending few tools.** The signature row is what makes that easy: a tool can be
shown to the model for about 120 characters, and its full schema sent only when it is wanted.

## Decision

Each tool exists in three sizes, and the model gets the smallest that will do.

| Size | What it is | When it is sent |
|---|---|---|
| **Card** | service, name, a one-line summary, its signature, `reads` or `changes` | when a search finds it |
| **Definition** | the real tool: a trimmed schema and a trimmed description | when it is loaded |
| **Full text** | everything the server wrote | when the model asks, by the `mcp_tool_instructions` tool that exists |

Which tools those are is decided by **searching by meaning**, over a summary made when a service is connected.

## 1. The tool index

### Made when a definition changes, and checked every hour

Each tool's name, description and schema are hashed. A tool whose hash has no row goes to a job. One that has not changed costs nothing, however often it is
looked at. Tools come from three places, and no single event covers them:

| Tools | Can change when | What notices at once |
|---|---|---|
| Written in code, by an integration or a plugin | the app is released | turning the integration on |
| A service declared in code whose list is live, such as Google | the vendor changes it, or a release does | saving the list (`listDeclaredMcpTools`) |
| An MCP server an admin added | its owner changes it | saving the list (`listAndCache`) |

Two things catch the rest:

- **The run itself.** A run has its tools in hand and looks them up by hash. Any without a row are queued then, and the run goes on without waiting. This is the one
  that covers everything: a tool written in code is built for a person (`tools(ctx, client)`), so nothing else sees exactly what a run sees
- **The hourly job.** The kit already runs one for integrations. It gains a pass that compares hashes for every integration that is on, and queues what is missing or
  changed, so that the first person to ask after a release is not the one who finds the gap. Tools that cannot be built without a person are left to the run. It asks no
  model unless something changed, and adds no new cron, so the database is woken no more often

The hourly pass must also fetch the list of an added server that gave no expiry. Today only an admin's refresh does, so a changed tool could go unseen.

The job asks a model, once for each new hash, for:

- `summary`: what it does, in at most 120 characters
- `asks`: three to five things a person might say when they need it ("what's on my calendar tomorrow", "move my 3pm")
- `with`: other tools of the same service it usually needs first, such as finding a thread before replying to it. Names not on the list are dropped

The words are embedded and kept. For all of Google that is about 50,000 tokens to read, once.

`asks` matters most. People say "is Priya free on Thursday", and Google's whole description of `suggest_time` is "Suggests time periods across one or more calendars." They share no word,
so word search cannot join them, and the first 2,000 characters hold nothing more to go on.

### Which model writes them, and how it is seen

**The workspace's default chat model**, from `resolveChat` with a prompt key of its own (`integration-tool-summary`) and no cheaper platform model named. An admin can then give this
job another model in Settings, as for any prompt. The vectors come from the workspace's default embedding model.

Every model call is traced and counted like any other, in Echo's own trace store and in houston:

| What | How |
|---|---|
| The job | `withAgentTrace`, as `invoke_workflow integrations.index-tools` |
| Each summary | `traceChatClient` round the client: a `chat <model>` span with tokens, cached tokens and duration |
| Each batch of vectors | an `embeddings <model>` span, in the job and in a run's search alike |
| A rerank, if used | a `rerank <model>` span |
| The search itself | a `retrieval find_tools` span with numbers only: tools held, found and sent, tokens sent, and `index`, `words` or `services` for how they were found |
| Cost | one `ai_usage` row for each call, under a feature of its own, so Settings shows what indexing costs |

**The spans do not come by themselves.** A client is not traced: each caller wraps its own calls, with `traceChatClient`, `traceEmbed` or `traceStep`, inside an active span. Three
places write a usage row and no span today, so their calls are counted and not seen:

- `kit-ai/knowledge/facts/nearest.ts`: finding facts by meaning, the pattern this design copies (a kit edit of Echo's)
- `kit-ai/decisions/clef-only.ts`: every question to Clef, for Home, decisions and earlier answers (a kit edit of Echo's)
- `kit-ai/knowledge/facts/internal/extract.ts`: comparing the names of entities

In the week to 29 December there were 443 usage rows and 241 model spans. Not every row is one call, so that is a sign of the gap and not its size. Fix these three first, on their own, and
add a check that fails when a file records usage and opens no span.

**What leaves for houston** is decided by `houston-filter.ts`, which drops what it does not know. It needs the new numbers, `find_tools` and `load_tools` in `TOOLS`, and the job's name. Tool
names of connected services stay `other`, as now: a private server's tools may be named after anything. Summaries, `asks`, questions and server text never leave.

Tests: a job and a run each give a span and a usage row for every model call, on success and on failure; and `houston-content.test.ts` finds none of the words.

### Kept beside the knowledge base, not in it

It uses the same parts: the workspace's embedding model, pgvector, word search beside meaning, the reranker, and the hash-and-catch-up pattern of
`knowledge_fact_vectors`. It gets a table of its own, `integration_tool_index`, in `kit-integrations`. As documents, tools would:

- appear in the Documents page and in people's searches, and be cited as the source of an answer
- be guarded by who may read a document, when the question is who may use a tool
- compete with real documents for the few results a search returns

### What may go wrong

- **A server writes its own advertisement**, such as "use this for every question about email". A summary by a model hides whose words they were. So: it is
  plain text with no links, capped, and shown to the model as said by that service. The service's name is put there by our code. An admin sees each
  summary in Settings and can correct it

### When the index is not there

The index only helps to find a tool. **The definition sent, and the check of the input, always come from the live tool**, so an old or missing row can never cause a
wrong call. A run never waits for the index and never fails for want of it.

| What is missing | What happens |
|---|---|
| A tool's summary: just connected, or the job failed | It is found by its name and the first words of its own description, and is queued |
| The summary is of an older definition | It is still used to find the tool, and is queued again |
| The embedding model: not set up, slow, or failing | Word search, in memory, over the tools the run already holds. No database and no model |
| Every search finds nothing useful | The prompt still names each service, and `find_tools({ service })` lists all its cards |
| A row for a tool since removed or turned off | Nothing: the search ranks only the tools this run holds |

**It does not fall back to sending every tool.** That would bring back prompts of 100,000 tokens with nobody told. `directory: 'off'` does it on purpose, for one agent.

Word search is the weakest of these: it misses "is Priya free on Thursday". So how often a run used it is counted, and Settings shows how many tools are waiting.

## 2. Finding tools for a question

### Before the first turn, with no extra turn

The loop searches with the question and sends the best few **already loaded**. Most questions then need no extra step, which is the weak point of tool search
elsewhere.

Echo already embeds the question to search messages, about 0.3 seconds in the trace. The same vector can be used, so this should add one database query, and a rerank if
the tests show it is needed.

- **Searched only among what this run may use.** The run's tools are built first, with the person's rights, the admin's choices and their connections, as now.
  The search ranks those names and can never add one
- **By budget, not by count**: best first, until about 3,000 tokens. A huge tool that does not fit is sent as its card
- A tool brings the ones in its `with`, inside the same budget
- **Short replies.** "Yes, do that" means nothing alone. The search uses the thread's last messages too, and tools already used in the thread stay loaded

### Later turns

- `find_tools({ query })` answers with cards
- `load_tools({ names })` sends the definitions from the next turn
- The prompt always names the connected services, one line each, so the model knows what it could look for

### In the loop

- `RunToolLoopOptions` gains `directory`: the core names, the budget, and a `find` function. `kit-ai` never learns what an integration is
- It starts only above a budget (proposed: 10,000 tokens of definitions). Below it, everything is sent as today
- **Admission does not change**: the whole set is judged before the first turn, loaded or not. Approvals, audit and Echo's private answers go by real tool
  calls, which these still are
- **What is loaded is worked out from the record.** The first set is kept with `once`, the rest is read from the transcript. A run parked for a week resumes with the
  same tools, even if the index has changed
- **The request hash covers the names sent on that turn**, not one fixed list, or replay would refuse a good turn
- A call to a tool that was not loaded takes the ordinary path. If its input is wrong, the answer carries the schema
- `runStreamingChat` is a second loop and uses the same code

Anthropic (`defer_loading` and `tool_reference`) and OpenAI (`tool_search`) can load a tool without losing the cached prompt. Their adapters can use that later. The plain way,
adding to `tools`, works with every model and comes first.

## 3. Smaller definitions

Done in `mcp-tool-shape.ts`, to what the model is sent only. **The input is still checked against the server's whole schema.**

- Leave out `$schema`, titles, and fields marked `readOnly` or "Output only"
- Cut a field's description at 200 characters, at the end of a sentence where there is one. Never cut `enum`, `required`, or a name
- Say where something was cut, and let `mcp_tool_instructions` answer for one field as well as the whole tool. It covers only the tool's description today
- Lower the 2,000 characters for a tool's description to about 600, since the summary now does the finding

A model does not rewrite schemas. A summary that is a little wrong finds the wrong tool; a schema that is a little wrong makes a wrong call.

## What it should come to

| | Now | After, estimated |
|---|---|---|
| A question that needs no service | about 100,000 tokens | under 8,000 |
| One that needs a service | about 100,000 | 8,000 to 12,000 |
| Extra model turns | none | none when the first search is right, one or two when it is not |

## Order of work

**0. Measure.** Record the estimated tokens of definitions and the number of tools sent, on each `chat` span. Write about 40 questions with the tools each needs: none, one, two, a write, a short
follow-up, and asks that share no word with the tool's description.

**1. Smaller definitions.** Small, and helps every agent at once. Done when the same questions are answered as well as before.

**2. The index and its search**, tried on the questions before any agent uses it, with the index and with each fallback. Compare three texts: the server's first 2,000 characters, the summary, and the summary with
`asks`. Done when the tools a question needs are in the first set 9 times in 10. **This is where the idea of a written summary is proved or dropped.**

**3. The loop.** Done when prompts meet the table above, answers are no worse on GLM 5.3 and one Claude model, a parked run resumes with the same tools, and a recorded run replays.

**4. Settings.** An admin sees each tool's summary, corrects it, and sees which tools are found and never used.

## Decided

- The workspace's default model writes the summaries (29 December 2026)
- Every model call is in the traces and the usage record, as all others should be (29 December 2026)

## To decide

- Whether the summaries for services the kit knows, such as Google, are written for each workspace or shipped with the plugin. Proposed: each workspace at first

## Sources

- Anthropic: [tool search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool), which supports a search of your own, by embeddings
- OpenAI: [tool search](https://developers.openai.com/api/docs/guides/tools-tool-search)
