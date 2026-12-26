/** The app's half of the bridge: decides who is answered, and with what. */
import { z } from 'zod'
import {
  BRIDGE_VERSION,
  type BridgeArgs,
  type BridgeCall,
  type BridgeRefusal,
  type BridgeResult,
  bridgeCalls,
  bridgeRequestSchema,
  MAX_BRIDGE_MESSAGE,
  SHELL_ANSWER_EVENT,
} from '../contracts/bridge'
import { isOwnPage } from './links'

type Act = Exclude<BridgeCall, 'capabilities'>
/** Null when done, or why not. */
export type BridgeActs = { [C in Act]: (args: BridgeArgs<C>) => Promise<BridgeRefusal | null> }

/** What the page script sends: a tapped link, which is the engine's own business, or a page's call. */
const messageSchema = z.object({
  secret: z.string(),
  link: z.string().optional(),
  call: z.string().max(MAX_BRIDGE_MESSAGE).optional(),
})
/** Room for the wrapper, and for the quotes in a call being escaped once more. */
const MAX_MESSAGE = MAX_BRIDGE_MESSAGE * 2 + 512

/** Calls already taken, so that one delivered twice acts once. */
const REMEMBERED = 100

export interface BridgeOptions {
  origin: string
  /**
   * Known only to the script in this screen's top-level page. The web view does not say which frame
   * a message came from, and gives every frame a way to send one.
   */
  secret: string
  /** Whether the page is the one on screen, with the app unlocked. */
  inFront(): boolean
  acts: BridgeActs
  onLink(url: string): void
  /** Runs a script in the page. */
  run(script: string): void
}

export function createBridge({ origin, secret, inFront, acts, onLink, run }: BridgeOptions) {
  const taken: string[] = []

  async function perform(call: string, args: unknown): Promise<BridgeResult> {
    if (!Object.hasOwn(bridgeCalls, call)) return { ok: false, why: 'unavailable' }
    const name = call as BridgeCall
    const checked = bridgeCalls[name].args.safeParse(args)
    if (!checked.success) return { ok: false, why: 'invalid' }
    if (name === 'capabilities') {
      return { ok: true, value: { shell: 'mobile', calls: Object.keys(acts) } }
    }
    if (name !== 'badge' && !inFront()) return { ok: false, why: 'refused' }
    const act = acts[name] as (args: unknown) => Promise<BridgeRefusal | null>
    const why = await act(checked.data).catch(() => 'failed' as const)
    return why ? { ok: false, why } : { ok: true }
  }

  return async function receive(data: string, pageUrl: string): Promise<void> {
    if (data.length > MAX_MESSAGE || !isOwnPage(pageUrl, origin)) return
    const message = messageSchema.safeParse(parse(data))
    if (!message.success || message.data.secret !== secret) return
    if (message.data.link !== undefined) return onLink(message.data.link)
    const request = bridgeRequestSchema.safeParse(parse(message.data.call ?? ''))
    if (!request.success) return
    const { v, id, call, args } = request.data
    if (taken.includes(id)) return
    taken.push(id)
    if (taken.length > REMEMBERED) taken.shift()
    const result: BridgeResult =
      v === BRIDGE_VERSION ? await perform(call, args) : { ok: false, why: 'unavailable' }
    run(answerScript(origin, { v: BRIDGE_VERSION, id, result }))
  }
}

/** By now the web view may hold another site's page, which must not hear the answer. */
export function answerScript(origin: string, answer: unknown): string {
  // `<` cannot close a script, and the two separators cannot end a line, wherever this is run.
  const text = JSON.stringify(JSON.stringify(answer)).replace(
    /[<\u2028\u2029]/g,
    c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  )
  return `if (location.origin === ${JSON.stringify(new URL(origin).origin)}) window.dispatchEvent(new CustomEvent(${JSON.stringify(SHELL_ANSWER_EVENT)}, { detail: ${text} })); true;`
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
