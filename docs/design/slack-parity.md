# Slack parity

What people miss from Slack, and small things that would make Echo nicer every day. Started by the owner on
2026-12-26. The stages ([04-stages.md](04-stages.md)) hold the large pieces; this list holds the rest.

**Keeping it:** add an idea as a row under Ideas, in the asker's words. Move it to Next when somebody will build it, and to
Shipped with the release that has it. A "no" moves to Ruled out with the reason, so it is not asked again.

## Shipped

| What | Release |
|---|---|
| Ask Echo about one message, from a button on it | the next one |
| Echo's face among those who replied | the next one |
| Text a phone's browser shows at a readable size | the next one |
| Settings without the prompts and agent models Echo never uses | the next one |
| A better members list | the next one |

## Next

In this order. Each is releasable alone.

| What | Notes |
|---|---|
| Channel settings: a name, a picture, and what Echo should know about the channel | changed on the web; the Android app shows the result |
| Starting channels, which everyone new to the workspace is in | set by owners and admins. People already here are not added |
| A rich message box: bold, italic, strikethrough, code, bullets, quotes, `:emoji:`, @mentions as chips | web and desktop first. Messages stay plain text with Slack's marks |
| Owners can read Ask Echo chats, for a family's workspace | off until an owner turns it on. Members are told, and only what is said from then on is kept for owners |
| The same message box, and all of the above, in the Android app | one new build |

## Ideas

| What | Notes |
|---|---|
| Echo's answers with formatting | after the rich message box |
| Links with words of their own | `[words](address)` or Slack's paste-over-a-selection |
| Previews of links | the server would fetch the page, so it needs care |
| Pin a message to its channel | |
| Save a message for later | |
| Remind me about a message | |
| Send a message later | |
| Forward a message to another channel | what of a private channel's message? |
| A topic under a channel's name | |
| Archive a channel | an admin's right in the design already |
| Sections of one's own in the channel list | |
| Custom emoji | |
| A status, and who is online | profiles hold neither today |
| "Catch me up" on a channel | left out of the first version of Ask Echo |
| Echo asked in private about one message | the button asks in the thread, where others read the answer |

## Ruled out

| What | Why |
|---|---|
| An owner changing a member's name or email | the owner, 2026-12-26. An address is how a person signs in, so whoever changes it could open their account |
| Channels shared between two workspaces | [02-shape.md](02-shape.md), "Organisations" |
