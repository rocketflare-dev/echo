/** Reads started together are one request, and each is answered as if it had asked alone. */
import { expect, it, vi } from 'vitest'
import { joinReads } from '@/ui/joined-reads'

const A = '/api/messaging/blocks'
const B = '/api/messaging/home'
const C = '/api/messaging/presence'

const line = (i: number, status: number, body: unknown) =>
  `${JSON.stringify({ i, status, body: JSON.stringify(body) })}\n`

/** `batch` answers the joined request; a read sent alone answers its own path. */
function server(batch: () => Response | Promise<Response>) {
  const sent: string[] = []
  const send = vi.fn(async (input: RequestInfo | URL) => {
    sent.push(String(input))
    return input === '/api/batch' ? batch() : Response.json({ alone: input })
  })
  return { sent, get: joinReads(send as unknown as typeof fetch) }
}
const body = async (response: Promise<Response>) => (await response).json()

it('joins what starts together, and hands each answer on as it comes', async () => {
  let more: ReadableStreamDefaultController<Uint8Array> | undefined
  const { sent, get } = server(
    () =>
      new Response(
        new ReadableStream({
          start(c) {
            more = c
          },
        }),
        {
          headers: { 'X-App-Build': 'b7' },
        }
      )
  )
  const [a, b] = [get(A), get(B)]
  await vi.waitFor(() => expect(more).toBeDefined())
  const bytes = (text: string) => new TextEncoder().encode(text)
  const first = bytes(line(1, 200, { b: 'é' }))
  // Cut inside the letter, which is two bytes.
  const cut = first.indexOf(0xc3) + 1
  more?.enqueue(first.slice(0, cut))
  more?.enqueue(first.slice(cut))
  expect((await b).headers.get('X-App-Build')).toBe('b7')
  expect(await body(b)).toEqual({ b: 'é' })
  more?.enqueue(bytes(line(0, 403, { error: 'no', statusCode: 403 })))
  more?.close()
  expect((await a).status).toBe(403)
  expect(sent).toEqual(['/api/batch'])
})

it('sends one by itself, and what may not be joined, as they are', async () => {
  const { sent, get } = server(() => new Response(null, { status: 500 }))
  await Promise.all([get(A), get('/api/fling/me'), get(B, { method: 'PUT' })])
  expect(sent.sort()).toEqual(['/api/fling/me', A, B])
})

it('asks alone for what had no answer: cut off, refused, or the network gone', async () => {
  const cut = server(() => new Response(`${line(0, 200, { a: 1 })}{"i":1,"sta`))
  const answers = [cut.get(A), cut.get(B), cut.get(C)].map(body)
  expect(await Promise.all(answers)).toEqual([{ a: 1 }, { alone: B }, { alone: C }])
  expect(cut.sent).toEqual(['/api/batch', B, C])

  for (const failing of [
    () => new Response('{}', { status: 404 }),
    () => Promise.reject(new TypeError('Failed to fetch')),
  ]) {
    const { get } = server(failing)
    expect(await Promise.all([get(A), get(B)].map(body))).toEqual([{ alone: A }, { alone: B }])
  }
})
