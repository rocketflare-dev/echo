# houston: logs, traces and metrics

With the secret `HOUSTON_API_KEY` set, the live Worker posts its logs, spans and metrics to houston
(`HOUSTON_OTLP_ENDPOINT` in both tomls) after each response. Without the key nothing is sent. The code
is `apps/web/src/observability/`; the client is `@rocketflare/houston-otel`.

houston is read by people who are not in Echo's private conversations. So every POST to it is rebuilt
from an allowlist in `houston-filter.ts`, the one way out: a field nobody listed is dropped, and a
listed one leaves only in the shape listed with it.

## What is sent

- One span a request, cron tick, queue batch, relayed job and Workflow step: route template, method,
  status, duration, request id, workspace id
- One span a SQL statement: operation, table, row count and the text with placeholders
- One span a model or tool call: model, token counts, agent, and the tool if the run had it. A tool of a connected service
  leaves by its name, which begins with the short name the service was added by. A name the model made up is `other`.
  A call that did not work says why: `unknown_tool`, `invalid_input`, `refused`, `mcp_unavailable`, `credential_refused`…
- On each model call, how many tools the run had and how many it was sent; on `load_tools`, which it loaded. What was loaded
  and never called is a tool chosen wrongly
- One span a request to a connected service: `integration.fetch <service>`, its product, whose connection, as whom and the
  status. Never its address, what it was asked or what it said
- One span a typed question to a decision model: `decide <engine>`, the model, how many questions and the tokens. Never what
  was asked or answered. A private conversation's jobs are traced too, without saying which conversation
- One span a call to a workspace's live hub: `realtime.<operation>`, never who it is for or what is sent. A slow one was asleep
- One trace an answer of Echo's, apart from the request that asked: `invoke_agent <agent>` at its top, then its steps,
  searches and model calls
- Log lines at `LOG_LEVEL` and above, with their ids, counts and states. A request's own line reads
  `GET /api/messaging/channels/:id 200`: the route as the code writes it, never the path. A refused one (4xx)
  is a warning
- Errors: type, code, SQLSTATE and the places in the code from the stack
- Metrics made from the spans: durations, tokens and cost

## What never is

Message text, searches, questions and answers, names of people, channels and files, email addresses,
notification text and push addresses, tokens, cookies, paths and query strings. An error's message is
never sent either, since it can quote any of them: it reads `message withheld`. The full line is in
Cloudflare's own Workers Logs, found by the request id.

## Adding a log line

A log message is sent only if it is written out in the source, so put values in the fields, not in the
message. The list of messages (`log-messages.ts`) is generated: after adding, changing or merging a log
line, or a kit upgrade, run
`pnpm test config tests/config/houston-log-messages.test.ts -u`; the gate fails until then. A new field
is dropped until it is listed in `houston-filter.ts`: list ids, counts and names the code gives, never
anything a person typed. A tool's span needs nothing; a tool named in a log line or a
metric must be in `TOOLS`.

The tests are `tests/config/houston-filter.test.ts` and `tests/api/houston-content.test.ts`, which
uses the app with a mark in every word typed and looks for it in everything posted.

## Turning it off

Set `HOUSTON_ENABLED = "false"` in `[vars]` and release, or delete the secret, which acts at once.
`HOUSTON_DB_QUERY_TEXT = "false"` drops only the SQL text, and `HOUSTON_METRICS = "false"` only the
metrics.
