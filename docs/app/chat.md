# Ask Echo

Ask Echo is the kit's AI assistant (`/api/chat`, `/chat`), answering from the messages the person
asking may read. The word on screen is "Ask Echo", never "Chat". It is not Echo's messaging.

`CHAT_ON` in `apps/web/src/chat-switch.ts` is `true`, so `src/kit.ts` composes the chat unit.

## Where answers come from

- `messaging_search_messages` (`apps/web/src/messaging/server/assistant/tools.ts`) is offered to the
  chat alone. It reads as the person asking: public channels, and the private channels and direct
  messages they are in now. No role widens it. Each result carries a link to the message
- The prompt (`apps/web/src/app-prompts.ts`) tells the model to search, answer only from what came
  back, link each message used, and say it found nothing when nothing matches. An organisation's own
  prompt in Settings replaces the introduction, never those rules
- The kit's `search_knowledge` and `get_document` are still offered to chat, for uploaded documents.
  They can also return a conversation's passages, to the people in it and nobody else, without a link
  to the message. The kit has no seam to leave them out, so the prompt steers away from them

## The switch

Settings, Domains turns the `ask-echo` domain off for a workspace (owners and admins). Then:

- `/api/chat/*` and `/api/agui/*` answer 404 `domain_unavailable`, and ⌘K finds no conversations.
  Both read the extension `app.chat-door`, which the `ask-echo` domain declares, and use the kit's
  door for that unit: a domain restricted to groups closes chat to everyone outside them too
- @echo answers nobody
- stored conversations are kept

The deployment switch, `CHAT_ON = false`, leaves the chat unit out altogether.

## Model and limit

- A workspace with no AI settings uses the kit's default Workers AI model. Its own key and model go
  in Settings, AI
- `CHAT_TENANT_DAILY_COST_USD` (both tomls) stops Ask Echo for the rest of the UTC day with a 429
  that says why. @echo has its own limit
