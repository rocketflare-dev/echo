/** What `messaging_post` and `messaging_ask_echo` keep of a connected app's call (docs/app/mcp.md). */
import type { Tool } from '@rocketflare/kit-sdk/ai'
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { appNameSchema } from '@rocketflare/shared/apps/index'
import type { MessageCard, newCardSchema } from '@rocketflare/shared/cards/index'
import { cardBody, keptCard } from '@rocketflare/shared/cards/text'
import type { z } from 'zod'

type Call = Parameters<NonNullable<Tool['handler']>>[1]

/**
 * The name the connection's app registered, never one a call gave. A stranger wrote it, so it is one short line
 * of ordinary characters or it is not used.
 */
export function connectedAppName(call: Call): string {
  const parsed = appNameSchema.safeParse(call?.appName?.replace(/\s+/g, ' '))
  return parsed.success ? parsed.data : 'a connected app'
}

/**
 * The `clientId` of a post with a `key`: the same person, connection, channel and key make the same one, so a
 * retry is answered with the first message, as a page's retry is (`../messages/service.ts`).
 */
export async function keyedClientId(
  { tenantId, userId }: PersonCtx,
  { connection = '', channelId, key }: { connection?: string; channelId: string; key: string }
): Promise<string> {
  const from = JSON.stringify([tenantId, userId, connection, channelId.toLowerCase(), key])
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(from))
  const bytes = new Uint8Array(hash, 0, 16)
  // The version and variant of a UUID made from a hash.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x80
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
}

/** A person's card as it is kept: a mention in `text` and `card.text` counts as in any message of theirs. */
export function postedCard(
  text: string | undefined,
  card: z.output<typeof newCardSchema>
): { body: string; card: MessageCard } {
  const kept = keptCard(card, { above: text, text: card.text })
  return { body: cardBody(kept), card: kept }
}
