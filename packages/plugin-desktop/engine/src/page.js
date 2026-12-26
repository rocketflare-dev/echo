// Runs in every page before its own scripts. ORIGIN and SECRET are filled in by the engine.
;(() => {
  // Windows runs this in frames too, which get nothing.
  if (window.top !== window || location.origin !== ORIGIN) return
  const agent = `${navigator.userAgent} RocketflareShell/1`
  Object.defineProperty(navigator, 'userAgent', { get: () => agent })

  const post = text => {
    window.__TAURI_INTERNALS__.invoke('bridge', { message: String(text), secret: SECRET }).then(
      answer => window.dispatchEvent(new CustomEvent('rocketflare:answer', { detail: answer })),
      () => {}
    )
  }
  Object.defineProperty(window, '__rocketflareShell', {
    value: Object.freeze({ kind: 'desktop', post: text => post(text) }),
  })
  window.dispatchEvent(new CustomEvent('rocketflare:shell'))

  // The web app moves to its sign-in page without loading one, which the engine does not see: load it,
  // and the engine shows its own.
  const signIn = () => {
    if (location.pathname !== '/login' || new URLSearchParams(location.search).has('desktop'))
      return
    location.replace(
      `${location.pathname}${location.search}${location.search ? '&' : '?'}desktop=1`
    )
  }
  for (const name of ['pushState', 'replaceState']) {
    const original = history[name]
    history[name] = function (...args) {
      original.apply(this, args)
      signIn()
    }
  }
  window.addEventListener('popstate', signIn)
})()
