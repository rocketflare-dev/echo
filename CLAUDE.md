@KIT.md

## This app

<!-- The app's own guidance. KIT.md (imported above) is the kit's: kit:upgrade replaces it whole.
This file is the app's: an upgrade never changes it. Write below the import, so it is read after
the kit's text; where the app differs from KIT.md, say so here. -->

**Echo** is a team chat app with many separate workspaces; Rocketflare's is the first. It replaces Slack, and
will run at echo.rocketflare.dev. The design is signed off: `docs/design/` holds the decisions, the stages and the
rules for the screens (`DESIGN.md`). Read it before building.

- Domain: `messaging` (channels, messages, membership, unread state). It arrives in Stage 1
- The kit's "Chat" is the AI assistant, "Ask Echo" on screen. It is not Echo's messaging
- Nobody, platform admins included, may read a private channel or direct message they are not in
  (`docs/design/02-shape.md`, "Private conversations and search")
- The checkout folder is `quack`; the dev server is on port 3140 (`DEV_PORT` in `apps/web/.dev.vars`)
- `packages/kit-ui/src/components/shell/WebSocketProvider.tsx` is edited: when the live connection opens, it
  refetches the queries marked `meta: { refetchOnSocketOpen: true }`, and a burst of events runs one refetch
  at a time instead of cancelling each other's. Pinned in `apps/web/tests/ui/socket-catch-up.test.tsx`

The kit's guidance is `KIT.md`, imported above; an agent that does not follow `@` imports reads
it first. This file is the app's own: what the app is, its domains, its ports, and where it differs
from the kit.
