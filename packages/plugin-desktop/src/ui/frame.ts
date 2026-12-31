import { bridgeAnswerSchema, SHELL_ANSWER_EVENT } from '../contracts/bridge'
import { FRAME_CALL, type FrameArgs } from '../contracts/frame'
import { desktopShell, type Shell } from './shell'

const ANSWER_MS = 3000

/**
 * App edit (Echo). Before a page draws a frame of another site: how to end it, or null where the app
 * around the page is too old to keep one. Such a frame must be sandboxed without
 * `allow-top-navigation`. In a browser there is nothing to ask.
 */
export async function holdFrame(page: Window = window): Promise<(() => void) | null> {
  const shell = desktopShell(page)
  if (!shell) return () => {}
  return (await tell(page, shell, true)) ? () => void tell(page, shell, false) : null
}

function tell(page: Window, shell: Shell, on: boolean): Promise<boolean> {
  const id = crypto.randomUUID()
  return new Promise(resolve => {
    const end = (kept: boolean) => {
      clearTimeout(timer)
      page.removeEventListener(SHELL_ANSWER_EVENT, listen)
      resolve(kept)
    }
    const listen = (event: Event) => {
      try {
        const answer = bridgeAnswerSchema.safeParse(JSON.parse((event as CustomEvent).detail))
        if (answer.success && answer.data.id === id) end(answer.data.result.ok)
      } catch {
        // Somebody else's event.
      }
    }
    const timer = setTimeout(() => end(false), ANSWER_MS)
    page.addEventListener(SHELL_ANSWER_EVENT, listen)
    shell.post(JSON.stringify({ v: 1, id, call: FRAME_CALL, args: { on } satisfies FrameArgs }))
  })
}
