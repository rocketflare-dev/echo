/**
 * The page the window opens to finish signing in. The app runs the request in it, so the session
 * cookie lands in the window's own store; the page holds no script and never sees the code.
 */
export const signedInPage = (): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<title>Signing in</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 1.0625rem/1.5 system-ui, sans-serif; margin: 40vh auto 0; text-align: center; }
</style>
</head>
<body><p>Signing in…</p></body>
</html>
`
