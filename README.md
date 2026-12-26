<p align="center">
  <img src="apps/web/src/ui/public/logo.svg" alt="" width="120" />
</p>

<h1 align="center">Echo</h1>

<p align="center"><strong>Everything your team said, and where to find it.</strong></p>

Echo is a team chat app with many separate workspaces. Rocketflare's own workspace is the first, and is meant to replace
its Slack. It runs as one Cloudflare Worker over Postgres, and is built on [Rocketflare](https://rocketflare.dev).

## What works today

- **Channels**, public or private, and **direct messages** with up to nine people
- **Threads** in a side panel, **reactions**, and **mentions** of a person or `@channel`, with a Mentions list
- **Live updates**: new messages, edits, reactions and unread marks appear without a reload
- **Failed messages are kept**, with a retry that never posts twice
- **Workspaces by company**: a platform admin approves the first person from a company, and colleagues with a proven
  address at the same domain then join without waiting ([how it decides](docs/app/joining.md))

Nobody can read a private channel or direct message they are not in, through the app or its API: not a workspace's owner,
and not the platform's admins. Whoever runs the database can, as with any app that does not encrypt messages end to end.

## What comes next

Files and search, notifications away from the app, an assistant that answers from past conversations, incoming webhooks
with Slack import, and guests. The stages, and what "done" means for each, are in
[`docs/design/04-stages.md`](docs/design/04-stages.md).

## Run it locally

You need git, Node 26, pnpm 10 and Docker.

```bash
git clone https://github.com/rocketflare-dev/echo.git && cd echo
pnpm run bootstrap     # installs, starts Postgres, adds demo data and opens the app signed in
```

After that, `pnpm dev` starts it. The sign-in page offers the demo accounts; open a second one in a private window to
talk to yourself. No keys are needed: sign-in links are printed in the terminal. [`SETUP.md`](SETUP.md) has every option.

## Work on it

```bash
pnpm test api tests/messaging    # one part's tests
pnpm gate --changed              # lint, types and the tests your change reaches
pnpm gate                        # everything; it must pass before a push
```

| Where | What |
|---|---|
| `apps/web/src/messaging/` | channels, messages, threads, reactions and mentions |
| `apps/web/src/joining/` | which company's people join which workspace |
| `packages/shared/src/` | the contracts the API and the screens share |
| `packages/kit-*/` | Rocketflare's code; [`CLAUDE.md`](CLAUDE.md) lists the files Echo has changed |
| [`docs/design/`](docs/design) | what Echo is, the decisions behind it, and the rules for its screens |
| [`docs/app/releasing.md`](docs/app/releasing.md) | how a release reaches production |

Working with a coding agent? It starts at [`CLAUDE.md`](CLAUDE.md).

## Security

Please report a vulnerability privately, as [`SECURITY.md`](SECURITY.md) describes.

## Licence

Copyright © 2026 Clifton Cunningham. Echo is source-available under the [Elastic License 2.0](LICENSE). You may use,
modify and self-host it, including inside your company for commercial work. You may not offer it to others as a hosted or
managed service.

[Rocketflare](https://rocketflare.dev), which Echo is built on, is [MIT](LICENSES/kit-MIT.txt).

The phone app's plugin, `packages/plugin-mobile`, and the desktop app's, `packages/plugin-desktop`, are under the Elastic
License 2.0 with one more limit: you may use them only as part of Echo, your own changed copies of Echo included. Their
licences ([phone](packages/plugin-mobile/LICENSE), [desktop](packages/plugin-desktop/LICENSE)) say so in full.
