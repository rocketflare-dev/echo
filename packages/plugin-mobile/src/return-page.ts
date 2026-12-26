/**
 * What a browser shows at the verified return link when the phone did not open the app: it is not
 * installed, or the phone has not checked the link. Static, so the one-time code in the address is
 * neither read nor shown; without the app's own secret it is worth nothing.
 */
const escaped = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

export function returnPage(name: string): string {
  const app = escaped(name)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Open ${app}</title>
<style>
  body { font: 1.0625rem/1.5 system-ui, sans-serif; max-width: 32rem; margin: 20vh auto 0; padding: 0 1.5rem; }
  h1 { font-size: 1.5rem; line-height: 1.25; }
</style>
</head>
<body>
<main>
<h1>${app} did not open</h1>
<p>Close this page, open ${app} on your phone, and sign in again.</p>
</main>
</body>
</html>
`
}
