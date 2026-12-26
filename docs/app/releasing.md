# Releasing

Echo runs in production only, at echo.rocketflare.dev. There is no staging copy.

**Publishing a GitHub Release deploys it.** A merge to `main` runs the checks and deploys nothing; neither does
pushing a tag, or saving a release as a draft. A release marked as a pre-release does deploy.

1. Set `version` in the root `package.json`, move the notes under "Unreleased" in `CHANGELOG.md` to that version,
   and merge that to `main` by pull request.
2. When the checks pass, publish a release whose tag is that version:
   `gh release create 0.2.0 --target main --title 0.2.0 --notes "…"`

The Deploy workflow (`.github/workflows/deploy.yml`) then confirms that this exact commit has passed the checks, and
runs them if it has not. It applies the database migrations and deploys. If the checks fail, nothing is deployed.

Copy the desktop app's files (the `.dmg`, the `.app.tar.gz` and `latest.json`) from the release before, unless this one brings
new ones: installed apps look for updates in the newest release (`desktop.md`).

To go back, run the workflow by hand on an older tag: `gh workflow run deploy.yml --ref 0.1.0 -f
environment=production`. Migrations are not undone, so a migration must keep working with the release before it.

## What GitHub enforces

- `main` takes pull requests only, once their `Gate` check has passed on top of the latest `main`. Nobody can push to it
  directly, force-push it or delete it, admins included. No approving review is asked for
- The live site's credentials belong to the `production` environment, which only `main` and version tags (`*.*.*`) may
  use. No workflow run for a pull request can reach them
- A pull request from outside the organisation runs nothing until someone with write access approves the run. Keep it
  that way: no workflow uses `pull_request_target`, and none that a pull request starts names a secret

A new Worker secret is set with `pnpm provision secrets production`, never by a release. Everything else about
deploying is in [`docs/DEPLOY.md`](../DEPLOY.md), whose staging steps do not apply here.
