# Joining a workspace by company email domain

The rules are in the header of `packages/shared/src/joining/index.ts`. The server is
`apps/web/src/joining/`, which decides; kit-core's `identity/address-joining.ts` writes and refuses.

## Production settings

Both tomls set `TENANCY_MODE = "multi"`, `SIGNUP_MODE = "approval"` and `TENANT_CREATION = "admin_only"`.
`BOOTSTRAP_ADMIN_EMAILS` is a Worker secret, never in a toml. The first workspace appears when a listed
address signs in with a magic link, or with a Google account of that Workspace.

## What counts as proof

| Sign-in | Proves the address |
|---|---|
| magic link | yes |
| Google, with `hd` equal to the address's domain | yes |
| Google without that `hd`, Microsoft, OIDC, a plugin's provider, dev login, an API key | no |

The address proved must be the account's own.

## Joining by a community channel's page

A sign-in link asked for on such a page brings a new person in as a guest, after the domain has been asked: a colleague on the company's
domain arrives as a member (`docs/app/community.md`).

## Worth knowing

- Someone removed from a workspace, or who left it, is never added back by signing in
- A platform admin's rejection of a request does not stop a later join by domain. Block the account for that
- Turning the Joining domain off for a workspace (Settings → Domains) stops people joining it this way
- Removing the tie (`DELETE /api/joining/domain`) changes nobody's membership
- An approval into a new workspace ties the domain only if the account's address was ever verified
- If a join or a tie fails, the sign-in or the approval still succeeds and the error is logged
  (`joining by address …`)
