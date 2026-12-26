import { SHELL_AGENT, SHELL_KEY } from '../contracts/bridge'

export interface Shell {
  post(text: string): void
}

/** The desktop app around this page, or null: a browser, a phone app. */
export function desktopShell(page: Window = window): Shell | null {
  const shell = (page as unknown as Record<string, Shell & { kind?: string }>)[SHELL_KEY]
  return page.navigator.userAgent.includes(`${SHELL_AGENT}/`) && shell?.kind === 'desktop'
    ? shell
    : null
}

export const send = (shell: Shell, call: string, args: unknown) =>
  shell.post(JSON.stringify({ v: 1, id: crypto.randomUUID(), call, args }))
