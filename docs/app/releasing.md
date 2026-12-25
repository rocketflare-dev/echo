# Releasing

Echo runs in production only, at echo.rocketflare.dev. There is no staging copy.

**Publishing a GitHub Release deploys it.** A push to `main` runs the checks and deploys nothing; neither does
pushing a tag, or saving a release as a draft. A release marked as a pre-release does deploy.

1. Set `version` in the root `package.json`, move the notes under "Unreleased" in `CHANGELOG.md` to that version,
   and push to `main`.
2. When the checks pass, publish a release whose tag is that version:
   `gh release create 0.2.0 --target main --title 0.2.0 --notes "…"`

The Deploy workflow (`.github/workflows/deploy.yml`) then confirms that this exact commit has passed the checks, and
runs them if it has not. It applies the database migrations and deploys. If the checks fail, nothing is deployed.

To go back, run the workflow by hand on an older tag: `gh workflow run deploy.yml --ref 0.1.0 -f
environment=production`. Migrations are not undone, so a migration must keep working with the release before it.

A new Worker secret is set with `pnpm provision secrets production`, never by a release. Everything else about
deploying is in [`docs/DEPLOY.md`](../DEPLOY.md), whose staging steps do not apply here.
