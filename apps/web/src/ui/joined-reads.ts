/**
 * Joins the reads a screen starts at the same moment into one request (`@rocketflare/shared/batch`), in
 * front of the API client's `fetch`: a query is written, cached and fails as if it had asked alone.
 *
 * A read nothing came back for asks alone, as does everything when the server will not take a batch
 * (an older one, during a deploy).
 */
import { APP_BUILD_HEADER } from '@rocketflare/kit-contracts/app-build'
import { BATCH_MAX, BATCH_PATH, batchAnswerSchema, mayJoin } from '@rocketflare/shared/batch/index'

interface Waiting {
  path: string
  init: RequestInit | undefined
  resolve: (response: Response) => void
  reject: (error: unknown) => void
}

export function joinReads(send: typeof fetch): typeof fetch {
  let waiting: Waiting[] = []

  const alone = ({ path, init, resolve, reject }: Waiting) => {
    send(path, init).then(resolve, reject)
  }

  async function together(reads: Waiting[]) {
    const open = new Map(reads.entries())
    try {
      const response = await send(BATCH_PATH, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
        body: JSON.stringify({ paths: reads.map(read => read.path) }),
      })
      if (!response.ok || !response.body) return
      const build = response.headers.get(APP_BUILD_HEADER)
      const answer = (line: string) => {
        const { i, status, body } = batchAnswerSchema.parse(JSON.parse(line))
        const headers = {
          'Content-Type': 'application/json',
          ...(build && { [APP_BUILD_HEADER]: build }),
        }
        open.get(i)?.resolve(new Response(body || null, { status, headers }))
        open.delete(i)
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let rest = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const lines = (rest + decoder.decode(value, { stream: true })).split('\n')
        rest = lines.pop() ?? ''
        for (const line of lines) answer(line)
      }
    } catch {
      // Cut off, or not a batch's answer.
    } finally {
      for (const read of open.values()) alone(read)
    }
  }

  function flush() {
    const reads = waiting
    waiting = []
    for (let at = 0; at < reads.length; at += BATCH_MAX) {
      const some = reads.slice(at, at + BATCH_MAX)
      if (some.length === 1) some.forEach(alone)
      else void together(some)
    }
  }

  return (input, init) => {
    const plain = (init?.method ?? 'GET') === 'GET' && !init?.signal
    if (typeof input !== 'string' || !plain || !mayJoin(input)) return send(input, init)
    return new Promise((resolve, reject) => {
      // After the effects of the render that is running, which start the other queries.
      if (waiting.length === 0) setTimeout(flush)
      waiting.push({ path: input, init, resolve, reject })
    })
  }
}
