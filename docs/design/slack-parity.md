# Slack parity

What people miss from Slack, and small things that would make Echo nicer every day. Started by the owner on
2026-12-26. The stages ([04-stages.md](04-stages.md)) hold the large pieces; this list holds the rest.

**Keeping it:** add an idea as a row under Ideas, in the asker's words. Move it to Next when somebody will build it, and to
Shipped with the release that has it. A "no" moves to Ruled out with the reason, so it is not asked again.

## Shipped

| What | Release |
|---|---|
| Ask Echo about one message, from a button on it | 0.12.0 |
| Echo's face among those who replied | 0.12.0 |
| Text a phone's browser shows at a readable size | 0.12.0 |
| Settings without the prompts and agent models Echo never uses | 0.12.0 |
| A better members list | 0.12.0 |
| Channel settings: a name, a picture, and what Echo should know about the channel | 0.12.0 |
| Starting channels, which everyone new to the workspace is in | 0.12.0 |
| A rich message box on web and desktop: bold, italic, strikethrough, code, lists, quotes, `:emoji:`, @mentions as chips | 0.12.0 |
| The same message box, and all of the above, in the Android app. Channel settings stay on the web | 0.12.0, app 0.2.0 |
| Owners can read Ask Echo, for a family's workspace: off by default, and members are told | 0.12.0 |
| Echo's answers with formatting | 0.13.0 |
| Echo using connected services, with replies only the asker sees and an Approve button | 0.13.0 |
| What Echo is doing, step by step, and a button to stop it | 0.14.0 |

## Next

| What | Notes |
|---|---|
| Guests: outside people in the private channels they are invited to | Stage 7 |
| Incoming webhooks, and apps that post cards | Stage 6, built 2026-12-30 |
| Echo from other AI apps, over MCP: create and read channels, post, ask Echo | Stage 11, built 2026-12-28 |
| Links with words of their own | Stage 12, built 2026-12-28. `docs/app/formatting.md` |
| A status, and who is online | Stage 12, built 2026-12-28. `docs/app/presence.md`. The Android app is still to say and show it |
| Home, a list of decisions, and an answer that was given before | Stage 13, built 2026-12-28. `docs/app/noticing.md`. Beyond Slack |
| Custom emoji | Stage 12 |
| Previews of links | Stage 12. The server would fetch the page, so it needs care |
| Undo in the Android app's box that keeps the formatting | waits for the editor it uses |

## Ideas

| What | Notes |
|---|---|
| Lists inside lists | a message has one level |
| Pin a message to its channel | |
| Save a message for later | |
| Remind me about a message | |
| Send a message later | |
| Forward a message to another channel | what of a private channel's message? |
| A topic under a channel's name | |
| Archive a channel | an admin's right in the design already |
| Sections of one's own in the channel list | |
| "Catch me up" on a channel | left out of the first version of Ask Echo |
| Echo asked in private about one message | the button asks in the thread, where others read the answer |

## Ruled out

| What | Why |
|---|---|
| An owner changing a member's name or email | the owner, 2026-12-26. An address is how a person signs in, so whoever changes it could open their account |
| Channels shared between two workspaces | [02-shape.md](02-shape.md), "Organisations" |
