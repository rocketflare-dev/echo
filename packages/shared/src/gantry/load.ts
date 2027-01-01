/** What is behind links, asked for together: a page of messages with ten of them makes one request. Pure. */
import { GANTRY_LINKS_MAX, type GantryThing } from './index'

interface Waiting {
  url: string
  done: (thing: GantryThing | null) => void
  failed: (error: unknown) => void
}

const WAIT_MS = 20

/** `ask`: one for each address, in order. */
export function thingLoader(ask: (urls: string[]) => Promise<readonly (GantryThing | null)[]>) {
  let waiting: Waiting[] = []

  async function send(batch: Waiting[]) {
    try {
      const things = await ask(batch.map(one => one.url))
      batch.forEach((one, i) => {
        one.done(things[i] ?? null)
      })
    } catch (error) {
      for (const one of batch) one.failed(error)
    }
  }

  function sendAll() {
    const all = waiting
    waiting = []
    for (let i = 0; i < all.length; i += GANTRY_LINKS_MAX)
      void send(all.slice(i, i + GANTRY_LINKS_MAX))
  }

  return (url: string): Promise<GantryThing | null> =>
    new Promise((done, failed) => {
      if (!waiting.length) setTimeout(sendAll, WAIT_MS)
      waiting.push({ url, done, failed })
    })
}
