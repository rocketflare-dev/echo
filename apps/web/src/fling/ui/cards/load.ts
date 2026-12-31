/** Cards for links, asked for together: a page of messages with ten of them makes one request. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { FLING_CARDS_MAX, type FlingCard, flingCardsSchema } from '@rocketflare/shared/fling/index'

interface Waiting {
  url: string
  done: (card: FlingCard | null) => void
  failed: (error: unknown) => void
}

const WAIT_MS = 20
let waiting: Waiting[] = []

async function ask(batch: Waiting[]) {
  try {
    const { cards } = await api.post(
      '/api/fling/cards',
      { urls: batch.map(one => one.url) },
      // The link itself stays in the message, so a failure is nothing to tell anyone of.
      { schema: flingCardsSchema, showErrorToast: false }
    )
    batch.forEach((one, i) => {
      one.done(cards[i] ?? null)
    })
  } catch (error) {
    for (const one of batch) one.failed(error)
  }
}

function send() {
  const all = waiting
  waiting = []
  for (let i = 0; i < all.length; i += FLING_CARDS_MAX) void ask(all.slice(i, i + FLING_CARDS_MAX))
}

export function loadCard(url: string): Promise<FlingCard | null> {
  return new Promise((done, failed) => {
    if (!waiting.length) setTimeout(send, WAIT_MS)
    waiting.push({ url, done, failed })
  })
}
