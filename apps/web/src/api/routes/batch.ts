/**
 * `POST /api/batch`: several reads in one request (`@rocketflare/shared/batch`). Each runs through the
 * whole app as a request of its own, so its route's checks, limits, log line and span are what they
 * are alone. What they share is this request's database handle and, with it, the session's one query.
 *
 * It judges nobody itself: with no session every line is that route's own 401. Answers one JSON line
 * for each, as soon as it is ready. The browser asks again, alone, for one that has no line.
 */
import { type DatabaseHandle, ownerDatabase } from '@rocketflare/kit-core/db/client'
import { createRouter } from '@rocketflare/kit-core/http/router'
import type { AppContext } from '@rocketflare/kit-core/http/types'
import { validate } from '@rocketflare/kit-core/http/validate'
import { type BatchAnswer, batchRequestSchema } from '@rocketflare/shared/batch/index'
import { traceparentFor } from '../../observability/houston'

type Dispatch = (request: Request, env: AppContext['env'], ctx: ExecutionContext) => unknown

/** The handle a joined read uses, by the very request the route below made: nothing sent can name one. */
const shared = new WeakMap<Request, DatabaseHandle>()
export const sharedDatabase = (c: AppContext) => shared.get(c.req.raw)

/** Of the batch's own request, and wrong on a read without a body. */
const NOT_PASSED_ON = ['content-length', 'content-type', 'transfer-encoding', 'x-request-id']

export function batchRouter(dispatch: Dispatch) {
  const router = createRouter()
  router.post('/', validate('json', batchRequestSchema), c => {
    const { paths } = c.req.valid('json')
    // The owner's handle, as any request begins with: each read scopes its own to the organisation.
    const handle: DatabaseHandle = { db: ownerDatabase(c.get('db')), close: async () => {} }
    const deferred = c.get('deferred')
    const ctx = {
      waitUntil: (work: Promise<unknown>) => deferred?.waitUntil(work),
      passThroughOnException: () => {},
      props: {},
    } as unknown as ExecutionContext
    const headers = new Headers(c.req.raw.headers)
    for (const name of NOT_PASSED_ON) headers.delete(name)
    const traceparent = traceparentFor(c.get('config'))
    if (traceparent) headers.set('traceparent', traceparent)

    const read = async (path: string, i: number): Promise<BatchAnswer> => {
      const request = new Request(new URL(path, c.req.url), { headers })
      shared.set(request, handle)
      const response = (await dispatch(request, c.env, ctx)) as Response
      return { i, status: response.status, body: await response.text() }
    }

    const encoder = new TextEncoder()
    let left = false
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const answered = Promise.allSettled(
          paths.map(async (path, i) => {
            const answer = await read(path, i)
            if (!left) controller.enqueue(encoder.encode(`${JSON.stringify(answer)}\n`))
          })
        ).then(() => {
          if (!left) controller.close()
        })
        // The request's handle closes only after this.
        deferred?.waitUntil(answered)
      },
      cancel() {
        left = true
      },
    })
    return c.body(body, 200, {
      // A JSON line each. Cloudflare compresses this type, and not `application/x-ndjson`.
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    })
  })
  return router
}
