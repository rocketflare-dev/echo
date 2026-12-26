import {
  BRIDGE_VERSION,
  type BridgeCall,
  type BridgeResult,
  bridgeAnswerSchema,
  bridgeCalls,
  type Capabilities,
  MAX_BRIDGE_MESSAGE,
  SHELL_AGENT,
  SHELL_ANSWER_EVENT,
  SHELL_KEY,
  SHELL_READY_EVENT,
} from '../contracts/bridge'

interface Shell {
  post(text: string): void
}

/** The parts of a browser window this uses. */
export interface PageWindow {
  top: unknown
  navigator: {
    userAgent: string
    share?(what: object): Promise<void>
    setAppBadge?(count: number): Promise<void>
    clearAppBadge?(): Promise<void>
  }
  location: { href: string }
  open(url: string, target: string, features: string): unknown
  addEventListener(name: string, listener: (event: { detail?: unknown }) => void): void
  removeEventListener(name: string, listener: (event: { detail?: unknown }) => void): void
  [SHELL_KEY]?: Shell
}

/** The shell's object arrives with the page, sometimes just after its first scripts. */
const READY_MS = 3000
const ANSWER_MS = 5000
/** A share sheet may stay open while the person decides. */
const SHARE_MS = 120_000

const no = (why: Extract<BridgeResult, { ok: false }>['why']): BridgeResult => ({ ok: false, why })
const YES: BridgeResult = { ok: true }

export function createClient(page: PageWindow | null) {
  const inShell = !!page?.navigator.userAgent.includes(`${SHELL_AGENT}/`)

  async function call(name: BridgeCall, args: unknown): Promise<BridgeResult> {
    if (!page) return no('unavailable')
    const checked = bridgeCalls[name].args.safeParse(args)
    if (!checked.success) return no('invalid')
    if (!inShell) return inBrowser(page, name, checked.data).catch(whyNot)
    // A frame inside a page has no shell of its own, and must not fall back to opening things.
    const shell = page.top === page ? await findShell(page) : null
    return shell ? ask(page, shell, name, checked.data) : no('unavailable')
  }

  return {
    async act(name: Exclude<BridgeCall, 'capabilities'>, args: unknown) {
      const result = await call(name, args)
      return result.ok ? ({ ok: true } as const) : result
    },
    async capabilities(): Promise<Capabilities> {
      const result = await call('capabilities', {})
      const said = bridgeCalls.capabilities.value.safeParse(result.ok ? result.value : null)
      return said.success ? said.data : { shell: null, calls: [] }
    },
  }
}

/** Resolves to `event`'s first match, or null after `ms`. */
function once<T>(page: PageWindow, name: string, ms: number, read: (detail: unknown) => T | null) {
  return new Promise<T | null>(resolve => {
    const end = (value: T | null) => {
      clearTimeout(timer)
      page.removeEventListener(name, listen)
      resolve(value)
    }
    const listen = ({ detail }: { detail?: unknown }) => {
      const value = read(detail)
      if (value !== null) end(value)
    }
    const timer = setTimeout(() => end(null), ms)
    page.addEventListener(name, listen)
  })
}

const findShell = async (page: PageWindow) =>
  page[SHELL_KEY] ?? (await once(page, SHELL_READY_EVENT, READY_MS, () => page[SHELL_KEY] ?? null))

async function ask(page: PageWindow, shell: Shell, call: BridgeCall, args: unknown) {
  // Not `randomUUID`, which a development server on plain HTTP does not have.
  const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(36)).join('-')
  const text = JSON.stringify({ v: BRIDGE_VERSION, id, call, args })
  if (text.length > MAX_BRIDGE_MESSAGE) return no('invalid')
  const wait = call === 'share' ? SHARE_MS : ANSWER_MS
  const answer = once(page, SHELL_ANSWER_EVENT, wait, detail => readAnswer(detail, id))
  shell.post(text)
  // Silence is not a refusal: it may have happened, so nothing else is tried.
  return (await answer) ?? no('failed')
}

function readAnswer(detail: unknown, id: string): BridgeResult | null {
  try {
    const answer = JSON.parse(String(detail))
    if (answer?.id !== id) return null
    const said = bridgeAnswerSchema.safeParse(answer)
    return said.success ? said.data.result : no('failed')
  } catch {
    return null
  }
}

async function inBrowser(page: PageWindow, call: BridgeCall, args: unknown): Promise<BridgeResult> {
  const { navigator } = page
  switch (call) {
    case 'share':
      if (!navigator.share) return no('unavailable')
      await navigator.share(args as object)
      return YES
    case 'openExternal': {
      const { url } = args as { url: string }
      if (/^https?:/i.test(url)) page.open(url, '_blank', 'noopener,noreferrer')
      else page.location.href = url
      return YES
    }
    case 'badge': {
      const { count } = bridgeCalls.badge.args.parse(args)
      if (!navigator.setAppBadge) return no('unavailable')
      await (count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge?.())
      return YES
    }
    case 'capabilities': {
      const calls = ['openExternal']
      if (navigator.share) calls.push('share')
      if (navigator.setAppBadge) calls.push('badge')
      return { ok: true, value: { shell: null, calls } }
    }
  }
}

function whyNot(error: unknown): BridgeResult {
  const name = (error as { name?: string } | null)?.name
  if (name === 'AbortError') return no('cancelled')
  return no(name === 'NotAllowedError' ? 'refused' : 'failed')
}
