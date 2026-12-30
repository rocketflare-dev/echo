/**
 * A stretch of public chat as text: one message a line, with who said it and when, so "I" and
 * "tomorrow" mean something. It is stored as a document that is in no list and no search
 * (`CHAT_FACTS_PREFIX` in kit-core), for the kit to read facts from.
 */
import { documents, tenants, users } from '@rocketflare/kit-sdk/schema-symbols'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { chatFactsSource } from '@rocketflare/shared/pause-reading/index'
import { and, eq, isNull, type SQL, sql } from 'drizzle-orm'
import {
  messagingChatFacts,
  messagingFactStretches,
  messagingMessages,
  type StretchLine,
} from '../../db/schema'
import { plainText } from '../search/text'
import { type Db, inChannel } from '../store'

const m = messagingMessages

/** What may be read: people's own words, still there. Never Echo's or an app's, nor what one person alone may read. */
export const spoken = (tenantId: string, channelId: string) =>
  and(
    inChannel(tenantId, channelId),
    isNull(m.deletedAt),
    isNull(m.echoState),
    isNull(m.appId),
    isNull(m.privateToUserId)
  )

/**
 * Beside `spoken`: what the workspace may learn from, which is its own people's words. Never a guest's, whatever they
 * are now (`docs/app/guests.md`).
 */
export const taught = (tenantId: string, channelId: string) =>
  and(spoken(tenantId, channelId), eq(m.byGuest, false))

export const selectSpoken = (db: Db, where: SQL | undefined) =>
  db
    .select({
      id: m.id,
      rootId: m.rootId,
      seq: m.seq,
      body: m.body,
      at: m.createdAt,
      author: users.name,
    })
    .from(m)
    .leftJoin(users, eq(users.id, m.authorUserId))
    .where(where)
export type Spoken = Awaited<ReturnType<typeof selectSpoken>>[number]

const minute = (at: Date) => at.toISOString().slice(0, 16).replace('T', ' ')

/** `start` and `end` are of the words alone, without the time and name before them. */
export async function writeStretch(
  db: Db,
  tenantId: string,
  said: readonly Spoken[]
): Promise<{ text: string; lines: StretchLine[] }> {
  const asText = await plainText(
    db,
    tenantId,
    said.map(one => one.body)
  )
  const severalDays = new Set(said.map(one => minute(one.at).slice(0, 10))).size > 1
  let text = ''
  const lines: StretchLine[] = []
  for (const { id, author, at, body } of said) {
    const words = asText(body).replace(/\s+/g, ' ').trim()
    if (!words) continue
    const when = severalDays ? minute(at) : minute(at).slice(11)
    text += `${text ? '\n' : ''}[${when}] ${author?.trim() || 'Someone'}: `
    lines.push({ messageId: id, start: text.length, end: text.length + words.length })
    text += words
  }
  return { text, lines }
}

const hashOf = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')

export interface StretchToKeep {
  /** The one it takes the place of. */
  id?: string
  channelId: string
  placeId: string
  firstSeq: number
  lastSeq: number
  askedByUserId?: string
}

/** Stores a stretch and its document, both new or both changed. In a transaction. */
export async function keepStretch(
  tx: Db,
  tenantId: string,
  channelName: string,
  { id: earlier, askedByUserId, ...where }: StretchToKeep,
  said: readonly Spoken[]
) {
  const { text, lines } = await writeStretch(tx, tenantId, said)
  const id = earlier ?? crypto.randomUUID()
  const contentHash = await hashOf(text)
  const row = {
    title: `#${channelName}`,
    content: text,
    contentHash,
    sizeBytes: new TextEncoder().encode(text).length,
    status: 'indexed' as const,
    // The last thing said: what "tomorrow" is counted from, and which of two stretches is newer.
    writtenAt: said.at(-1)?.at ?? new Date(),
  }
  const [document] = await tx
    .insert(documents)
    .values({
      ...row,
      tenantId,
      source: chatFactsSource(where.channelId),
      externalId: id,
      domain: MESSAGING_ID,
      visibility: 'tenant',
      origin: 'integration',
      // Who may correct its facts, beside an admin.
      reviewerUserId: askedByUserId,
    })
    .onConflictDoUpdate({
      target: [documents.tenantId, documents.source, documents.externalId],
      targetWhere: sql`${documents.externalId} is not null`,
      set: row,
    })
    .returning({ id: documents.id })
  if (!document) throw new Error('messaging: a stretch was not stored')
  const kept = { ...where, documentId: document.id, lines, dueRev: null }
  await tx
    .insert(messagingFactStretches)
    .values({ ...kept, id, tenantId, asked: Boolean(askedByUserId), askedByUserId })
    .onConflictDoUpdate({ target: messagingFactStretches.id, set: kept })
  return { id, documentId: document.id, contentHash, text, lines }
}

/** With the facts read from it, put right what they had set aside. In a transaction. */
export async function forgetStretches(tx: Db, tenantId: string, where?: SQL): Promise<void> {
  const s = messagingFactStretches
  const gone = await tx
    .delete(s)
    .where(and(eq(s.tenantId, tenantId), where))
    .returning({ documentId: s.documentId })
  const ids = gone.flatMap(one => one.documentId ?? [])
  if (!ids.length) return
  const { deleteStretchDocuments } = await import('@rocketflare/kit-ai/knowledge/facts/given-facts')
  await deleteStretchDocuments(tx, tenantId, ids)
}

/**
 * Whether the workspace still keeps facts from chat, held until the transaction ends: turning it off
 * waits for whoever is writing, and then deletes what they wrote.
 */
export async function stillOn(tx: Db, tenantId: string): Promise<boolean> {
  await tx
    .insert(messagingChatFacts)
    .values({ tenantId, on: true })
    .onConflictDoNothing({ target: messagingChatFacts.tenantId })
  const [row] = await tx
    .select({ on: messagingChatFacts.on })
    .from(messagingChatFacts)
    .innerJoin(tenants, eq(tenants.id, messagingChatFacts.tenantId))
    .where(eq(messagingChatFacts.tenantId, tenantId))
    .for('share', { of: messagingChatFacts })
  return row?.on ?? false
}
