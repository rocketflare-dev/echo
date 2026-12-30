# Later: letting an agent write code that calls tools

Status: **put off**, 29 December 2026. Nothing here is built, and `tools-at-scale.md` does not need it. This keeps what was found, so that nobody
has to find it again.

The idea: the model writes a short script that calls read-only tools and returns only what it needs. It runs in a Cloudflare Dynamic Worker with
no network. A script never changes anything and never asks a person. It would help with large results and with many small reads that each take a turn.
It does not help with the size of tool definitions.

## Why code does not call everything

Cloudflare's Code Mode can pause a script for an approval, then run it again from the start and replay recorded results.
We should not build on that now:

- Its pausing runtime needs a Durable Object. Our runs are Workflows, with their own checkpoint, journal, approvals and
  audit. There would be two records of what a person approved
- Replay needs the script to make the same calls in the same order. Cloudflare says to avoid `Promise.all` where a pause is
  possible, and that clocks and random numbers can break it. A model will not keep to that
- `createCodeTool`, which needs no Durable Object, leaves out every tool that needs approval
- Cloudflare labels the package experimental

With reads only there is nothing to pause or replay: a script that dies is run again.

## How it would work

One more tool of the loop's own, `run_code({ code, tools })`, offered only where the platform can run it.

```
Workflow step ─ runToolLoop ─ run_code
                    │            │ load(): one new isolate, no network, no secrets
                    │            ▼
                    │      the model's script
                    │            │ tools.gmail.search_threads({…})
                    ▼            ▼
              the host's bridge: named in `tools`? may code call it? input valid? under the limits?
                    ▼
              the same audited handler a direct call runs
```

**The seam.** `Platform` gains `codeRunner: CodeRunner | null`, beside `ai`. The Cloudflare one uses the Worker Loader binding
directly, which is little code, and not `@cloudflare/codemode`. A platform with none answers null and the tool is not offered.
Tests use a fake.

**Which tools code may call.** All of these, decided by the host from the tool as admission returned it:

- `sideEffects: false`, and a handler
- no `requiresApproval`, `requiresApprovalWhen` or `asksInRuns`, after the organisation's limits are applied
- no `egressGuard`: that rule judges a URL against the transcript, and a script's calls are not in it
- of a service whose server says the tool only reads, or that our own code declares as reading

33 of Google's 87 tools say they only read.

## What keeps it safe

| Risk | What stops it |
|---|---|
| The script reaches the internet | `globalOutbound: null`. In the trial `fetch` and `connect` both threw |
| It reads secrets | Nothing is put in `env`. Tokens stay in the host's integration client |
| It calls something it may not | The bridge holds an allowlist for this one run. An unknown name throws |
| It hides that something was refused | The host keeps its own record. In the trial a script could catch a host error, so an error passed through the sandbox is never a control |
| It changes something | Tools that write are not on the bridge |
| It loops or floods a service | CPU, subrequest and wall-clock limits; each call counts towards the run's `maxToolCalls`; at most 4 at a time |
| A planted instruction sends one service's data to another | The script names its tools up front. A script may use our own reads and **one** outside service. More than one is a later, admin-only choice |
| Its result carries an instruction | The result is capped and marked as untrusted, as an MCP result is |
| One workspace's script meets another's | A new isolate for each run (`load()`), never one shared by id |
| Private words leave in telemetry | The script, its result and its logs are never logged. houston gets counts and durations |

Not claimed: that the isolate cannot be escaped. That is Cloudflare's to hold. The bridge is designed so that an escaped
script would still hold no token.

### Echo's private answers

`sharedWithAll`, `calledBeyond` and `servicesOf` decide who may read an answer **from the tool calls in the transcript**. A call made
inside a script is not there.

As they are written, `run_code` is a name they do not know, so an answer that used it would be private to the asker. That is safe but
too strict. The kit should give agents `callsMade(messages, runId)`, which includes calls made by scripts, from audit rows that name their
parent call. Echo then uses that in all three places, and in finding sources. **This must ship with it, with tests for a guest, a shared
connection and a person's own.**

## What the trial showed

A throwaway Worker under local `wrangler dev`: a Workflow step started a Dynamic Worker and gave it a bridge.

| | |
|---|---|
| Started from inside a Workflow step | works; Cloudflare's docs do not say so either way |
| Three 200 ms calls at once | 205 ms in all |
| One call returning 500 rows, three kept | 2 ms |
| `fetch`, `connect` | both refused |
| `process`, environment | not there |
| A name off the allowlist | refused |
| A syntax error | returned as an error the model can read |

Not tested: a deployed Worker, CPU limits, memory, many at once.

## Cost

Cloudflare's pricing page: 1,000 new Dynamic Workers a month are included, then $0.002 each a day, plus ordinary requests and CPU. A new isolate
for each script means 10,000 scripts a month cost about $18. The launch post says that charge is waived during the beta; the pricing page
says billing began on 26 May 2026. Plan on paying it.

Dynamic Workers were announced as an open beta for paid plans in March 2026. No notice of general availability was found.

## Before picking this up

- `listedTool` in `mcp-transport.ts` drops a tool's `outputSchema`, so a script could not know what a call returns. Keep it first
- Show, on questions with large results, that it beats finding and loading tools. If it does not, do not build it
- Decide whether a script may use two outside services, and whether a beta product is acceptable behind a flag

## Sources

- [Code Mode](https://developers.cloudflare.com/agents/tools/codemode/),
  [how it works](https://developers.cloudflare.com/agents/tools/codemode/how-it-works/),
  [Dynamic Workers pricing](https://developers.cloudflare.com/dynamic-workers/pricing/),
  [open beta](https://blog.cloudflare.com/dynamic-workers/)
- [Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)
