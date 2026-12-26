/** The app's own screens. The engine says which one; the words here are yours to change. */
const { invoke } = window.__TAURI_INTERNALS__

const SCREENS = {
  loading: () => ({ title: '' }),
  'signed-out': ({ name }) => ({
    title: `Sign in to ${name}`,
    body: 'Your browser opens for this. It brings you back here when you are done.',
    buttons: [['Sign in with your browser', 'sign-in']],
  }),
  'signing-in': () => ({
    title: 'Finish in your browser',
    body: 'Sign in there. If you use a link in an email, open it on this computer.',
    buttons: [
      ['Open the browser again', 'sign-in'],
      ['Cancel', 'cancel', true],
    ],
  }),
  offline: ({ name }) => ({
    title: `Could not reach ${name}`,
    body: 'Check your connection, then try again.',
    buttons: [['Try again', 'retry']],
  }),
  'server-error': ({ name }) => ({
    title: `${name} is not answering`,
    body: 'This is a problem on the server. Try again in a moment.',
    buttons: [['Try again', 'retry']],
  }),
  'update-required': ({ name, canUpdate, canDownload }) => ({
    title: `Update ${name}`,
    body: 'This version no longer works with the server.',
    buttons: [
      canUpdate && ['Update now', 'update'],
      !canUpdate && canDownload && ['Get the update', 'download'],
      ['Check again', 'retry', true],
    ].filter(Boolean),
  }),
  'server-behind': ({ name }) => ({
    title: 'The server needs an update',
    body: `This version of ${name} is newer than the server. It works once the server is updated.`,
    buttons: [['Check again', 'retry']],
  }),
}

const PROBLEMS = {
  'sign-in': 'Signing in did not work. Try again.',
  browser: 'Your browser could not be opened.',
  update: 'The update did not work. Try again later.',
}

const dark = matchMedia('(prefers-color-scheme: dark)')
let last

function show(state) {
  last = state
  const { title, body = '', buttons = [] } = SCREENS[state.screen](state)
  const colors = state.colors[dark.matches ? 'dark' : 'light']
  for (const [name, value] of Object.entries(colors)) {
    const property = `--${name.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`
    document.documentElement.style.setProperty(property, value)
  }
  document.title = state.name
  document.querySelector('main').hidden = state.screen === 'loading'
  document.querySelector('h1').textContent = title
  document.querySelector('#body').textContent = body
  document.querySelector('#problem').textContent = PROBLEMS[state.problem] ?? ''
  document.querySelector('#buttons').replaceChildren(
    ...buttons.map(([label, act, quiet]) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.className = quiet ? 'quiet' : ''
      button.onclick = () => invoke('act', { act })
      return button
    })
  )
}

dark.onchange = () => last && show(last)
// Asked again whenever the engine says something changed, so that no change is missed.
const refresh = async () => show(await invoke('screen'))
window.addEventListener('desktop:changed', refresh)
refresh()
