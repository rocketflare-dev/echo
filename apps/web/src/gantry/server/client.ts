/**
 * Gantry's tools, called by Echo and never by a model, as the person asking (`@rocketflare/shared/gantry`). Gantry
 * decides what they may see and do. **A call asks nobody**: whoever draws a button for one asks first.
 */
import { ApiError, ConflictError, ForbiddenError } from '@rocketflare/kit-sdk/errors'
import {
  IntegrationError,
  type IntegrationPerson,
  requestIntegrations,
} from '@rocketflare/kit-sdk/integrations'
import {
  GANTRY_ID,
  GANTRY_NOT_CONNECTED,
  GANTRY_READ_ONLY,
  GANTRY_REFUSED,
  GANTRY_UNAVAILABLE,
} from '@rocketflare/shared/gantry/index'
import type { z } from 'zod'
import { refusalSchema } from './gantry-api'

const NOT_CONNECTED = new Set(['not_connected', 'needs_reconnect', 'credential_missing'])

export const notConnected = () =>
  new ConflictError('Connect your Gantry account first', GANTRY_NOT_CONNECTED)
export const unavailable = () =>
  new ApiError(
    502,
    'Gantry did not answer. See whether it happened before you try again.',
    GANTRY_UNAVAILABLE
  )
const readOnly = () =>
  new ForbiddenError(
    'Your connection to Gantry may only read. Connect it again, and allow it to make changes.',
    GANTRY_READ_ONLY
  )

/** Gantry refused: its own code, and what the person is told. */
export class Refused extends ConflictError {
  constructor(
    readonly gantryCode: string,
    message: string
  ) {
    super(message, GANTRY_REFUSED)
  }
}

/** Gantry's own refusals are sentences for a person, with a code in capitals. The others are for a model. */
const ITS_OWN = /^[A-Z][A-Z_]+$/
const OURS: Record<string, string> = {
  forbidden: 'You may not do this in Gantry. An admin there can.',
  not_found: 'Gantry does not have this any more',
  rate_limited: 'That was a lot at once for Gantry. Try again in a minute.',
  tool_failed: 'Gantry could not do this. Try again in a moment.',
}

function refusal(content: readonly unknown[]): Error {
  const [first] = content as { text?: unknown }[]
  const read = refusalSchema.safeParse(parsed(first?.text))
  if (!read.success) return unavailable()
  const { error, message } = read.data
  const words = ITS_OWN.test(error) ? message.slice(0, 300) : OURS[error]
  return new Refused(error, words || 'Gantry did not take this')
}
function parsed(text: unknown): unknown {
  try {
    return typeof text === 'string' ? JSON.parse(text) : null
  } catch {
    return null
  }
}

/** What went wrong on the way, as the contract words it: never what was sent or what came back. */
function failure(err: unknown, changes: boolean): Error {
  if (err instanceof ApiError) return err
  if (err instanceof IntegrationError) {
    if (NOT_CONNECTED.has(err.code)) return notConnected()
    if (err.code === 'mcp_tool_not_found')
      return new Refused(
        err.code,
        'Gantry does not let apps do this. An admin there allows it, in Settings → MCP server.'
      )
  }
  // The MCP client's own error, which the SDK does not export. 403 is how a server asks for a wider sign-in.
  const { code, extra } = (err ?? {}) as { code?: string; extra?: { status?: number } }
  if (code === 'unauthorized') return changes && extra?.status === 403 ? readOnly() : notConnected()
  return unavailable()
}

async function call(
  person: IntegrationPerson,
  tool: string,
  args: Record<string, unknown>,
  changes: boolean
): Promise<unknown> {
  let answer: { isError?: boolean; content: readonly unknown[]; structuredContent?: unknown }
  try {
    answer = await requestIntegrations(person).mcp(GANTRY_ID).callTool(tool, args)
  } catch (err) {
    throw failure(err, changes)
  }
  if (answer.isError) throw refusal(answer.content)
  return answer.structuredContent
}

/** A reading tool's answer, read by the shape Echo relies on. */
export async function readGantry<T extends z.ZodType>(
  schema: T,
  person: IntegrationPerson,
  tool: string,
  args: Record<string, unknown>
): Promise<z.output<T>> {
  const read = schema.safeParse(await call(person, tool, args, false))
  if (!read.success) throw unavailable()
  return read.data
}

/** A changing tool's answer, as it came: what was done stays done, whether or not Echo can read of it. */
export const changeGantry = (
  person: IntegrationPerson,
  tool: string,
  args: Record<string, unknown>
) => call(person, tool, args, true)
