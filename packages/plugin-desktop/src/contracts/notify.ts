/**
 * The desktop's own bridge call, beside the ones every shell has (`./bridge`, the same file as the
 * mobile plugin's). Another shell answers it `unavailable`.
 */
import { z } from 'zod'

export const NOTIFY_CALL = 'notify'
export const notifyArgs = z.object({
  id: z.string().min(1).max(64),
  title: z.string().min(1).max(200),
  body: z.string().max(500).optional(),
  /** The page a click opens. */
  path: z.string().max(2000),
})
export type NotifyArgs = z.infer<typeof notifyArgs>

/** Window event: open `detail` in the page. A page that does so calls `preventDefault()`. */
export const OPEN_EVENT = 'rocketflare:open'
