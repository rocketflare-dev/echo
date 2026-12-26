/**
 * What a page of the app and the installed app around it (the "shell") say to each other. Nothing
 * here is about phones, so another shell can answer the same calls. App pages use `../web`.
 *
 * It is part of the client API version. The page comes from the server and is usually the newer
 * side: a call the shell does not know is answered `unavailable`, never an error.
 */
import { z } from 'zod'

/** Goes up only when an older shell could no longer read the envelope. */
export const BRIDGE_VERSION = 1
/** In the shell's user agent, so a page knows where it is before anything has loaded. */
export const SHELL_AGENT = 'RocketflareShell'
/** The shell's object on `window`: `{ post(text) }`. Only a top-level page has it. */
export const SHELL_KEY = '__rocketflareShell'
/** Window events: the object is there, and an answer (its text in `detail`). */
export const SHELL_READY_EVENT = 'rocketflare:shell'
export const SHELL_ANSWER_EVENT = 'rocketflare:answer'
/** Longest message, in characters. */
export const MAX_BRIDGE_MESSAGE = 16_384

const external = /^(https?|mailto|tel|sms):/i

export const bridgeCalls = {
  /** Open the share sheet. `ok` means it opened, not that anything was sent. */
  share: {
    args: z
      .object({
        title: z.string().max(200).optional(),
        text: z.string().max(5000).optional(),
        url: z
          .url({ protocol: /^https?$/ })
          .max(2000)
          .optional(),
      })
      .refine(({ text, url }) => text || url, 'Nothing to share'),
    value: null,
  },
  /** Open an address outside the app. */
  openExternal: {
    args: z.object({ url: z.string().max(2000).regex(external) }),
    value: null,
  },
  /**
   * The person's unread notifications are now `count`. Where the app already shows that number from
   * the server, it asks the server again and `count` itself is not shown.
   */
  badge: { args: z.object({ count: z.int().min(0) }), value: null },
  capabilities: {
    args: z.object({}),
    /** Open strings: a newer shell may have calls and kinds this page has never heard of. */
    value: z.object({ shell: z.string().nullable(), calls: z.array(z.string()) }),
  },
} as const

export type BridgeCall = keyof typeof bridgeCalls
export type BridgeArgs<C extends BridgeCall> = z.infer<(typeof bridgeCalls)[C]['args']>
export type Capabilities = z.infer<typeof bridgeCalls.capabilities.value>

/**
 * - `unavailable`: nothing here can do it
 * - `invalid`: the arguments do not fit
 * - `refused`: not from here, or not now (the page is not the one on screen)
 * - `cancelled`: the person closed it
 * - `failed`: it was tried, or may have been. Never try again without the person asking
 */
export const bridgeRefusalSchema = z.enum([
  'unavailable',
  'invalid',
  'refused',
  'cancelled',
  'failed',
])
export type BridgeRefusal = z.infer<typeof bridgeRefusalSchema>

/** `call` and `args` stay open here: each is checked once the call is known. */
export const bridgeRequestSchema = z.object({
  v: z.int(),
  id: z.string().min(1).max(64),
  call: z.string().max(64),
  args: z.unknown(),
})

export const bridgeAnswerSchema = z.object({
  v: z.int(),
  id: z.string(),
  result: z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(true), value: z.unknown().optional() }),
    z.object({ ok: z.literal(false), why: bridgeRefusalSchema }),
  ]),
})
export type BridgeAnswer = z.infer<typeof bridgeAnswerSchema>
export type BridgeResult = BridgeAnswer['result']
