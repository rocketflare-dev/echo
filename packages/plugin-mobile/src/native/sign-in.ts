/**
 * Signing in through the browser, from its start to the return link, which may come long after the
 * browser was closed: a person who signs in by email leaves for their mail, may close the tab or lose
 * the app on the way, and the link in the mail opens a browser of its own. So what the app needs to
 * redeem the code is kept on the phone until a link answers it.
 */
import { z } from 'zod'
import { createHandoff, type HandoffCrypto, readReturn } from './pkce'

/** Longer than a link in a mail lasts. */
const KEEP_MS = 60 * 60 * 1000

const pendingSchema = z.object({
  origin: z.string(),
  verifier: z.string(),
  state: z.string(),
  at: z.number(),
})

export interface SignInState {
  busy: boolean
  /** Why the last try failed. */
  problem: unknown
}

export interface SignInOptions {
  origin: string
  crypto: HandoffCrypto
  /** One text, in the phone's secure store. */
  keep: {
    read(): Promise<string | null>
    write(text: string): Promise<void>
    drop(): Promise<void>
  }
  /** Opens the browser. Gives the return link, or null when the person closed it first. */
  open(handoff: { challenge: string; state: string }): Promise<string | null>
  /** Trades the code for a session, and shows who is signed in. */
  redeem(code: string, verifier: string): Promise<void>
  show(state: SignInState): void
  now?(): number
}

export function createSignIn(options: SignInOptions) {
  const { origin, crypto, keep, open, redeem, show, now = Date.now } = options
  /** The link being answered: the browser and the router both hand over the same one. */
  let answering: string | null = null
  /** The browser is open, a code is being redeemed: the two overlap. */
  let running = 0
  let problem: unknown = null

  async function during(work: () => Promise<void>) {
    running++
    problem = null
    show({ busy: true, problem })
    try {
      await work()
    } catch (error) {
      problem = error
    }
    running--
    show({ busy: running > 0, problem })
  }

  async function pending() {
    try {
      const kept = pendingSchema.parse(JSON.parse((await keep.read()) ?? ''))
      const age = now() - kept.at
      return kept.origin === origin && age >= 0 && age < KEEP_MS ? kept : null
    } catch {
      return null
    }
  }

  /** A return link, whoever saw it first and however late. */
  async function returned(link: string) {
    const { search } = new URL(link)
    if (answering === search) return
    answering = search
    await during(async () => {
      const kept = await pending()
      // Checked before it is dropped: a link from somebody else ends nothing that was started here.
      const code = readReturn(link, { state: kept?.state ?? null })
      if (!kept) return
      await keep.drop()
      await redeem(code, kept.verifier)
    })
  }

  return {
    returned,
    start: () =>
      during(async () => {
        const { verifier, challenge, state } = await createHandoff(crypto)
        await keep.write(JSON.stringify({ origin, verifier, state, at: now() }))
        const link = await open({ challenge, state })
        if (link) await returned(link)
      }),
  }
}
