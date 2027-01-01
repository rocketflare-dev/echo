/** What is behind links, asked for together: a page of messages with ten of them makes one request. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  GANTRY_LINKS_MAX,
  type GantryThing,
  gantryLinksSchema,
} from '@rocketflare/shared/gantry/index'

interface Waiting {
  url: string
  done: (thing: GantryThing | null) => void
  failed: (error: unknown) => void
}

const WAIT_MS = 20
let waiting: Waiting[] = []

async function ask(batch: Waiting[]) {
  try {
    const { things } = await api.post(
      '/api/gantry/links',
      { urls: batch.map(one => one.url) },
      // The link itself stays in the message, so a failure is nothing to tell anyone of.
      { schema: gantryLinksSchema, showErrorToast: false }
    )
    batch.forEach((one, i) => {
      one.done(things[i] ?? null)
    })
  } catch (error) {
    for (const one of batch) one.failed(error)
  }
}

function send() {
  const all = waiting
  waiting = []
  for (let i = 0; i < all.length; i += GANTRY_LINKS_MAX)
    void ask(all.slice(i, i + GANTRY_LINKS_MAX))
}

export function loadThing(url: string): Promise<GantryThing | null> {
  return new Promise((done, failed) => {
    if (!waiting.length) setTimeout(send, WAIT_MS)
    waiting.push({ url, done, failed })
  })
}
