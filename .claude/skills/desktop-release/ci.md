# Build releases on GitHub

One job per system, then one that brings the folders together. It leaves the result as an artifact and publishes nothing. This
workflow has not been run. Do one release by hand first.

The person adds the secrets under Settings, Environments, in one named `desktop-release` with required reviewers and only the
release tags allowed: whoever can run this can sign as the organisation.

| Secret | What it is |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY`, `…_PASSWORD` | the text of the update key's file, and its password |
| `APPLE_CERTIFICATE`, `…_PASSWORD` | the `.p12` as one line (`openssl base64 -A -in cert.p12`), and its password |
| `APPLE_SIGNING_IDENTITY` | the identity's whole name |
| `APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_P8` | the notary's key, the last one the text of the `.p8` |
| `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` | with Azure Artifact Signing |

Tauri puts the certificate in a keychain of its own for the build. A certificate on a USB token cannot be used here.

```yaml
name: Desktop release
on:
  push:
    tags: ['desktop-v*']
permissions:
  contents: read
jobs:
  build:
    environment: desktop-release
    strategy:
      matrix:
        include:
          - { os: macos-latest, args: --target universal-apple-darwin, rust: 'aarch64-apple-darwin,x86_64-apple-darwin' }
          - { os: windows-latest, args: '', rust: '' }
          - { os: ubuntu-22.04, args: '', rust: '' }
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with: { node-version: 26, cache: pnpm }
      - uses: dtolnay/rust-toolchain@stable
        with: { targets: '${{ matrix.rust }}' }
      - if: runner.os == 'Linux'
        run: |
          sudo apt-get update
          sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf xdg-utils
      - if: runner.os == 'Windows'
        run: cargo install artifact-signing-cli --locked
      - run: pnpm install --frozen-lockfile
      - if: runner.os == 'macOS'
        env:
          APPLE_API_KEY_P8: ${{ secrets.APPLE_API_KEY_P8 }}
        run: |
          printf '%s' "$APPLE_API_KEY_P8" > "$RUNNER_TEMP/notary.p8"
          echo "APPLE_API_KEY_PATH=$RUNNER_TEMP/notary.p8" >> "$GITHUB_ENV"
      - name: Build and sign for macOS
        if: runner.os == 'macOS'
        env:
          APPLE_CERTIFICATE: ${{ secrets.APPLE_CERTIFICATE }}
          APPLE_CERTIFICATE_PASSWORD: ${{ secrets.APPLE_CERTIFICATE_PASSWORD }}
          APPLE_SIGNING_IDENTITY: ${{ secrets.APPLE_SIGNING_IDENTITY }}
          APPLE_API_ISSUER: ${{ secrets.APPLE_API_ISSUER }}
          APPLE_API_KEY: ${{ secrets.APPLE_API_KEY }}
          TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
          TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}
        run: pnpm --dir apps/desktop app ${{ matrix.args }}
      - name: Build and sign for Windows and Linux
        if: runner.os != 'macOS'
        env:
          AZURE_TENANT_ID: ${{ secrets.AZURE_TENANT_ID }}
          AZURE_CLIENT_ID: ${{ secrets.AZURE_CLIENT_ID }}
          AZURE_CLIENT_SECRET: ${{ secrets.AZURE_CLIENT_SECRET }}
          TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
          TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}
        run: pnpm --dir apps/desktop app ${{ matrix.args }}
      - run: pnpm --dir apps/desktop release out
      - uses: actions/upload-artifact@v7
        with:
          name: desktop-${{ runner.os }}
          path: |
            apps/desktop/out
            apps/desktop/src-tauri/target/**/bundle/dmg/*.dmg
          if-no-files-found: error
```

Before you commit it, pin each action to the full commit of its release, as the app's other workflows do. Remove the systems
you do not ship.

To finish: download the artifacts, then
`pnpm --dir apps/desktop release <folder> --from <macOS folder>/out <Windows folder>/out <Linux folder>/out`, and go on at step 5
of `SKILL.md`.

Source: [Tauri](https://v2.tauri.app/distribute/pipelines/github/).
