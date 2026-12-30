# Echo from other apps (MCP)

A person uses Echo from another AI app, such as Claude, through the kit's MCP server. The app signs in as that person, in one
workspace, and can do nothing they cannot. The server itself is the kit's: `packages/kit-mcp/README.md`, `/rf-mcp`.

## Turning it on

1. An owner or admin opens Settings → MCP server, turns it on and chooses who may connect
2. It starts with read-only tools. To let apps create channels, post and ask Echo, choose "Enable all", or tick those tools
3. Each person adds the server URL shown there to their app and signs in. In Claude Code:
   `claude mcp add --transport http echo <url>`, then `/mcp`

## The tools

In `apps/web/src/messaging/server/connected-apps/`. They are for MCP alone: Echo has its own search, and the kit's Chat is off.

| Tool | Does | Writes |
|---|---|---|
| `messaging_list_channels` | their channels and direct messages, and public channels they have not joined | no |
| `messaging_read` | a page of a channel, direct message or thread. Marks nothing as read | no |
| `messaging_create_channel` | a public or private channel, with only them in it | yes |
| `messaging_post` | a message or a reply, in their name, with an optional card and `key` | yes |
| `messaging_ask_echo` | asks in their own Ask Echo conversation | yes |
| `messaging_echo_answer` | the answer, or that Echo is still working or waits for them | no |

The kit's own tools, such as the search of the Knowledge base, are offered beside them.

## Rules

- **Each tool calls the service the page calls**, as the person (`ctx.asPerson()`). So private channels, direct messages, private
  answers and other workspaces are closed to it as on the page. What someone they blocked wrote is left out
- **What an app reads, it has.** A person who connects one lets it read their private channels and direct messages. An admin
  decides whether anyone may, and who
- **A post is theirs, and says which app made it** ("via Claude"; `viaApp`, sent to readers as `via`). Every message
  posted over MCP has it, replies and questions to Echo included; one from the pages never does, and a page cannot set
  it. The name is the one the connection's app registered, never an argument of a call. A stranger wrote it, so a name
  that is not one short line of ordinary characters (`appNameSchema`) is shown as "a connected app"
- **A card** (`packages/shared/src/cards`) may go with the text, or instead of it. `body` holds the same words
  (`cardBody`), for phones, search and notifications. Only the text and `card.text` mention anybody; in a title, a field
  or a label a mention is only words. A message with a card cannot be edited
- **A `key` makes a retry post once.** The same key from the same person, connection and channel answers with the first
  message, unchanged. A new connection of the same app is a new one
- **What another system posted is marked** in `messaging_read` (`app: true`, under the app's name), so the reader
  knows its words may be outsiders'
- **No post where a guest reads.** It would leave the workspace with nobody in Echo asked. `sendMessage` refuses it under the
  channel's lock (`fromApp`), so a guest who joins at that moment is not missed
- **A post never asks Echo**: not by `<@echo>`, nor as a follow-up in a thread. Only `messaging_ask_echo` does
- **Echo still asks its person** before a tool that needs approval. The answer then says so, with a link: only they can approve,
  in Echo. What they set to Always allow runs without asking, as when they ask in Echo
- **A web address in a question counts as nobody's own**, so Echo opens it only after its person approves, unless a search found it
- **Guests** connect no app: the kit refuses confined roles

## Limits

- An answer can take minutes. `messaging_echo_answer` waits at most 20 seconds and is then called again
- It cannot join a channel, add people, send files or start a direct message
- The kit limits calls per minute, by connection, person and workspace, and keeps a log of them without their contents

The name reaches the tool by a kit edit, marked `App edit (Echo)`: `ToolCallInfo.appName` (kit-ai's
`tool-loop/agent-loop.ts`), filled by kit-mcp's `server.ts` for a tool with `sideEffects`.

Tests: `apps/web/tests/messaging/api/mcp.test.ts`.
