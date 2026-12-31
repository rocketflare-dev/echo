/**
 * Fling's API, called as the person asking (`@rocketflare/shared/fling`). Fling decides what they may see;
 * nothing here looks a fling up for anybody else.
 */
import { ApiError, ConflictError, NotFoundError } from '@rocketflare/kit-sdk/errors'
import {
  IntegrationError,
  type IntegrationPerson,
  requestIntegrations,
} from '@rocketflare/kit-sdk/integrations'
import { FLING_ID, FLING_NOT_CONNECTED, FLING_UNAVAILABLE } from '@rocketflare/shared/fling/index'
import type { z } from 'zod'

const NOT_CONNECTED = new Set(['not_connected', 'needs_reconnect', 'credential_missing'])

const unavailable = () =>
  new ApiError(502, 'Fling did not answer. Try again in a moment.', FLING_UNAVAILABLE)

/** What went wrong with Fling, as the contract words it. Never what Fling itself said. */
export function flingFailure(err: unknown): Error {
  if (err instanceof ApiError) return err
  if (err instanceof IntegrationError && NOT_CONNECTED.has(err.code))
    return new ConflictError('Connect your Fling account first', FLING_NOT_CONNECTED)
  return unavailable()
}

/** A response of Fling's: 404 for what they may not open or that is not there, which Fling does not tell apart. */
export async function askFling(
  person: IntegrationPerson,
  path: string,
  init: {
    method?: string
    json?: unknown
    signal?: AbortSignal
    countsForHealth?: boolean
  } = {}
): Promise<Response> {
  let res: Response
  try {
    const client = await requestIntegrations(person).client({ integration: FLING_ID })
    res = await client.fetch(path, {
      method: init.method ?? 'GET',
      ...(init.signal && { signal: init.signal }),
      ...(init.countsForHealth === false && { countsForHealth: false }),
      ...(init.json !== undefined && {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(init.json),
      }),
    })
  } catch (err) {
    throw flingFailure(err)
  }
  if (res.status === 403 || res.status === 404) throw new NotFoundError('You can’t open this fling')
  if (!res.ok) throw unavailable()
  return res
}

/** Its answer, read by the shape Echo relies on. */
export async function readFling<T extends z.ZodType>(
  schema: T,
  ...asked: Parameters<typeof askFling>
): Promise<z.output<T>> {
  const res = await askFling(...asked)
  const read = schema.safeParse(await res.json().catch(() => null))
  if (!read.success) throw unavailable()
  return read.data
}

/** One of Fling's own tools, called by Echo and never by a model. Its structured answer. */
export async function callFling<T extends z.ZodType>(
  schema: T,
  person: IntegrationPerson,
  tool: string,
  args: Record<string, unknown>
): Promise<z.output<T>> {
  let answer: { isError?: boolean; structuredContent?: unknown }
  try {
    answer = await requestIntegrations(person).mcp(FLING_ID).callTool(tool, args)
  } catch (err) {
    throw flingFailure(err)
  }
  if (answer.isError) throw new NotFoundError('You can’t open this fling')
  const read = schema.safeParse(answer.structuredContent)
  if (!read.success) throw unavailable()
  return read.data
}
