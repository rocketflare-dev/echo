# Release for Windows

An unsigned installer shows "Windows protected your PC", and where Smart App Control is on it does not run at all. A
signature puts the organisation's name there and **lets trust build up**. It does not remove the warning on the first
day, whatever the certificate costs: since 2024 an EV certificate gets no head start. Microsoft gives no
threshold, and speaks of several weeks and hundreds of installs. Sign every release as the same publisher.

Here the installer was signed on Linux with a certificate made for the test. Neither service below has been tried,
and the app has not been started on Windows.

## 1. Choose how to sign

| | For whom | What it takes |
|---|---|---|
| **Azure Artifact Signing** (was Trusted Signing) | Organisations in the US, Canada, EU, UK and [some other countries](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart); individuals in the US and Canada | An Azure subscription, about $10 a month, an identity check. No device, and it works in CI |
| **A certificate from an authority** (OV) | Anyone else | A few hundred dollars a year, an identity check. The key is on a USB token or in the authority's cloud |

Take the first if you can. New certificates last at most 460 days: note the date. Since June 2023 no authority sells a
plain `.pfx` file for this, so ignore guides that start from one.

## 2a. Azure Artifact Signing

The person does this in the Azure portal, by [Microsoft's quickstart](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart):

1. Register the `Microsoft.CodeSigning` provider in the subscription and create an Artifact Signing account. Note its region's **endpoint**.
2. Give themselves the role **Artifact Signing Identity Verifier**, and ask for a **Public** identity validation. Allow days. A
   mistake in the legal name means a new request.
3. Create a certificate profile of type **Public Trust**.
4. Create an app registration with a client secret, and give it the role **Artifact Signing Certificate Profile Signer**.

On the Windows machine: the Windows SDK (for `signtool`), the .NET 8 runtime, the Azure CLI, and
`cargo install artifact-signing-cli`, a community tool that Tauri's guide uses. In `apps/desktop/src-tauri/tauri.conf.json`:

```json
"bundle": {
  "windows": {
    "signCommand": "artifact-signing-cli -e https://<region>.codesigning.azure.net -a <account> -c <profile> -d <app name> %1"
  }
}
```

`%1` is the file. Nothing in that line is secret. In the shell: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`.

## 2b. A certificate from an authority

Buy a "code signing" certificate, not one for a website. With a USB token, install its driver, plug it in, and read the
thumbprint in PowerShell:

```powershell
Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Format-List Subject, Thumbprint, NotAfter
```

```json
"bundle": {
  "windows": {
    "certificateThumbprint": "<thumbprint>",
    "digestAlgorithm": "sha256",
    "timestampUrl": "<the authority's timestamp address>"
  }
}
```

**Never leave out `timestampUrl`**: without a timestamp, every installer stops being valid the day the certificate expires. A
token asks for its PIN, so a person has to be there. With a key in the authority's cloud, use its own tool as `signCommand`.

## 3. Build

On Windows, with Microsoft's C++ Build Tools and Rust's `msvc` toolchain:

```powershell
pnpm --dir apps/desktop app
```

Tauri signs the app, the libraries beside it, the installer's own parts and the installer. It makes `nsis\*-setup.exe` and
`msi\*.msi`: hand out one kind and stay with it. The first installs for one person and needs no administrator; the second is
for companies that install centrally.

For ARM machines: `rustup target add aarch64-pc-windows-msvc`, then `--target aarch64-pc-windows-msvc`.

## 4. Check

```powershell
Get-AuthenticodeSignature .\*-setup.exe | Format-List Status, SignerCertificate, TimeStamperCertificate
signtool verify /pa /all /v .\*-setup.exe
```

`Status` is `Valid` and there is a `TimeStamperCertificate`. Check the installed `.exe` as well. Then download the installer with
Edge on a clean Windows 11 and note what it shows.

## When it fails

| What you see | Why, and what to do |
|---|---|
| `403`, or `SignerSign() failed` | The endpoint is not the account's region, or the app registration lacks the Signer role |
| `signtool` is not found | Install the Windows SDK, or name the file in `TAURI_WINDOWS_SIGNTOOL_PATH` |
| "New identity" is greyed out | The Identity Verifier role is missing |
| "Skipping signing" or no "Signing" lines | `bundle.windows` is not in `tauri.conf.json`, or `--no-sign` was given |
| "Windows protected your PC", with your name | Expected at first. Tell early users to check the name, then "More info", "Run anyway" |
| The same, "Unknown publisher" | That file is not signed, or was changed after signing |
| Virus scanner's false alarm | Send the file to [Microsoft](https://www.microsoft.com/en-us/wdsi/filesubmission) as a software developer |

Sources: [Tauri](https://v2.tauri.app/distribute/sign/windows/),
[Microsoft's comparison of the options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options),
[SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation),
[the 460-day limit](https://cabforum.org/2025/11/17/ballot-csc-31-maximum-validity-reduction).
