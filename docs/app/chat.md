# The kit's Chat (Ask Echo): off until Stage 5

The kit's AI assistant is switched off. `CHAT_ON` in `apps/web/src/chat-switch.ts` is `false`, so
`src/kit.ts` leaves the chat unit out of the app:

- `/api/chat/*` and `/api/agui/*` are a 404 for everyone, platform admins included
- `/chat` and `/chat/<id>` show the not-found page
- there is no "New chat" command, and ⌘K finds no conversations
- the chat prompts are not listed in Settings, and a `chat.compact` job still on the queue is
  acknowledged without running
- the kit's chat conformance suite is skipped, as for any app that does not compose the unit

The code, the tables and every stored conversation are kept. Do not run
`pnpm examples remove feature-chat`.

## Turning it back on

1. Set `CHAT_ON` to `true`.
2. In `apps/web/src/plugins/global-search/`, stop filtering out `global-search:chats` (`server.ts`)
   and `global-search:new-chat` (`ui.ts`).
3. Give it a way in: the navigation panel has no Chat row. Home's "Ask anything" box went with the
   kit's Home; `/chat` works without it.
4. Delete or turn round the tests that say it is off (`tests/api/chat-off.test.ts`,
   `tests/ui/chat-off.test.tsx`).

The AI evaluation suites for chat (`apps/evals/suites/chat/`) need it on.
