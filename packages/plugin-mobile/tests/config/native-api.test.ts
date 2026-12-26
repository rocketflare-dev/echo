/** Requests: where the session goes, and what an answer that is no file, never ends or is a refusal comes to. */
import { type AnyRouteContract, defineRoute } from '@rocketflare/kit-contracts/routes/contract'
import { beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { ApiError, OfflineError } from '../../src/native/errors'

const fetched = vi.hoisted(() => vi.fn())
vi.mock('expo/fetch', () => ({ fetch: fetched }))

/** By address: a name here would bring the phone's libraries into the web app's type check (`native-pins.test.ts`). */
const { createApi } = (await import(
  /* @vite-ignore */ new URL('../../src/native/api.ts', import.meta.url).href
)) as {
  createApi(
    origin: string,
    watch: () => object
  ): {
    download(
      path: string,
      how: { signal?: AbortSignal; onBytes(bytes: Uint8Array): void }
    ): Promise<void>
    ask(route: AnyRouteContract, options: { params: Record<string, string> }): Promise<unknown>
  }
}

const watch = { offline: vi.fn(), refused: vi.fn(), answered: vi.fn() }
const api = createApi('https://app.example.com', () => watch)
const body = (...parts: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(new TextEncoder().encode(part))
      controller.close()
    },
  })
const load = async (signal?: AbortSignal) => {
  let text = ''
  await api.download('/api/files/1', {
    signal,
    onBytes: bytes => {
      text += new TextDecoder().decode(bytes)
    },
  })
  return text
}

beforeEach(() => {
  vi.clearAllMocks()
})

it('hands the bytes over as they come, and leaves none in the phone’s own cache', async () => {
  fetched.mockResolvedValue(new Response(body('one ', 'two')))
  expect(await load()).toBe('one two')
  const [url, options] = fetched.mock.calls[0] as [string, RequestInit]
  expect(url).toBe('https://app.example.com/api/files/1')
  expect(options.headers).toMatchObject({ 'Cache-Control': 'no-store' })
})

it('follows no redirect: the session, and the file, are this server’s', async () => {
  fetched.mockResolvedValue(
    new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } })
  )
  await expect(load()).rejects.toBeInstanceOf(ApiError)
  expect(fetched).toHaveBeenCalledTimes(1)
  expect(fetched.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual' })
})

it('says a refusal by its status, and no answer as no connection', async () => {
  fetched.mockResolvedValueOnce(
    Response.json({ error: 'Not found', statusCode: 404 }, { status: 404 })
  )
  await expect(load()).rejects.toMatchObject({ status: 404 })
  fetched.mockRejectedValueOnce(new Error('no route'))
  await expect(load()).rejects.toBeInstanceOf(OfflineError)
  fetched.mockResolvedValueOnce(
    new Response(
      new ReadableStream({
        start: controller => controller.error(new Error('cut')),
      })
    )
  )
  await expect(load()).rejects.toBeInstanceOf(OfflineError)
})

it('stopped by the person is not a lost connection', async () => {
  const stop = new AbortController()
  fetched.mockImplementation(
    (_url: string, { signal }: RequestInit) =>
      new Promise((_, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
  )
  const failed = expect(load(stop.signal)).rejects.not.toBeInstanceOf(OfflineError)
  stop.abort()
  await failed
  expect(watch.offline).not.toHaveBeenCalled()
})

it('tells an address this server does not have from a thing that is not there', async () => {
  const route = defineRoute({
    id: 'polls.get',
    method: 'GET',
    path: '/api/polls/:id',
    response: z.object({}),
  })
  const answer = async (body: string) => {
    fetched.mockResolvedValueOnce(new Response(body, { status: 404 }))
    return api.ask(route, { params: { id: '7' } }).catch((error: ApiError) => error)
  }
  const said = (error: string) => JSON.stringify({ error, statusCode: 404, code: 'not_found' })
  expect(await answer(said('Poll not found'))).toMatchObject({
    unknownRoute: false,
    message: 'Poll not found',
  })
  // The kit's own words, and a proxy's page.
  for (const body of [said('Not found: /api/polls/7'), '<h1>404</h1>'])
    expect(await answer(body)).toMatchObject({
      status: 404,
      unknownRoute: true,
      message: 'The server does not have this yet. It may be older than this app.',
    })
})
