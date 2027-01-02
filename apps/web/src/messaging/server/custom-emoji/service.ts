/**
 * The workspace's own emoji (`@rocketflare/shared/custom-emoji`, docs/app/custom-emoji.md). Any member
 * adds them; a guest only sees them. A person removes their own, owners and admins any.
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  type AddEmoji,
  type AddedEmoji,
  CUSTOM_EMOJI_ENTITY,
  CUSTOM_EMOJI_MAX,
  type CustomEmojiList,
  EMOJI_MAX_BYTES,
  EMOJI_MEMBERS_ONLY,
  EMOJI_NOT_YOURS,
  type EmojiRefusal,
  emojiNameSchema,
  type SlackEmojiList,
  type SlackImport,
  type SlackList,
} from '@rocketflare/shared/custom-emoji/index'
import { isGuestRole } from '@rocketflare/shared/guests/index'
import { MESSAGING_CHANNEL_SUBJECT, MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { loadEmoji } from '@rocketflare/shared/reactions/names'
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm'
import { messagingEmoji } from '../../db/schema'
import { requireMemberOfRequest, requireWorkspaceMember } from '../access'
import { pictureType } from '../files/sniff'
import { slackEmoji, slackPicture } from './slack'

/** Pictures asked of Slack at once. */
const FETCHES = 4

const isAdmin = (role: string) => role === 'owner' || role === 'admin'

const keyOf = (tenantId: string, id: string) => `tenants/${tenantId}/${MESSAGING_ID}/emoji/${id}`

/** The caller's role, when they may add and remove: 403 for a guest. */
async function requireAdder(ctx: RequestCtx): Promise<string> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const { role } = await requireWorkspaceMember(ctx)
  if (isGuestRole(role))
    ctx.forbidden('Only members of this workspace can add or remove emoji', EMOJI_MEMBERS_ONLY)
  return role
}

export async function listEmoji(ctx: RequestCtx): Promise<CustomEmojiList> {
  const { role } = requireMemberOfRequest(ctx)
  const guest = isGuestRole(role)
  const e = messagingEmoji
  const found = await ctx.db
    .select({ id: e.id, name: e.name, createdBy: e.createdBy, creator: users.name })
    .from(e)
    .leftJoin(users, eq(users.id, e.createdBy))
    .where(eq(e.tenantId, ctx.tenantId))
    .orderBy(asc(e.name))
  return {
    items: found.map(({ id, name, createdBy, creator }) => ({
      id,
      name,
      addedBy: guest || !createdBy ? null : { id: createdBy, name: creator },
      canRemove: !guest && (createdBy === ctx.userId || isAdmin(role)),
    })),
    canAdd: !guest,
  }
}

export async function openEmojiPicture(
  ctx: RequestCtx
): Promise<{ body: ReadableStream<Uint8Array>; contentType: string }> {
  await requireWorkspaceMember(ctx)
  const id = ctx.uuid('id')
  const [row] = await ctx.db
    .select({ contentType: messagingEmoji.contentType })
    .from(messagingEmoji)
    .where(and(eq(messagingEmoji.tenantId, ctx.tenantId), eq(messagingEmoji.id, id)))
    .limit(1)
  const object = row && (await ctx.storage().get(keyOf(ctx.tenantId, id)))
  if (!row || !object) ctx.notFound('Emoji not found')
  return { body: object.body, contentType: row.contentType }
}

type Fetched = Uint8Array | EmojiRefusal
interface Offered {
  name: string
  picture: () => Promise<Fetched>
}

/** Stored first, then recorded: there is never a row without its picture. */
async function keep(
  ctx: RequestCtx,
  name: string,
  bytes: Uint8Array
): Promise<EmojiRefusal | null> {
  if (bytes.length > EMOJI_MAX_BYTES) return 'too_large'
  const contentType = pictureType(bytes)
  if (!contentType) return 'not_a_picture'
  const storage = ctx.storage()
  const id = crypto.randomUUID()
  const key = keyOf(ctx.tenantId, id)
  await storage.put(key, bytes, { contentType })
  let kept = false
  try {
    return await transaction(ctx.db, async tx => {
      const e = messagingEmoji
      // One at a time in a workspace, so that the count holds.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`messaging-emoji:${ctx.tenantId}`}, 0))`
      )
      const [held] = await tx.select({ total: count() }).from(e).where(eq(e.tenantId, ctx.tenantId))
      if ((held?.total ?? 0) >= CUSTOM_EMOJI_MAX) return 'workspace_full'
      const added = await tx
        .insert(e)
        .values({
          id,
          tenantId: ctx.tenantId,
          name,
          contentType,
          sizeBytes: bytes.length,
          createdBy: ctx.userId,
        })
        .onConflictDoNothing()
        .returning({ id: e.id })
      kept = added.length > 0
      return kept ? null : 'name_taken'
    })
  } catch (err) {
    kept = false
    throw err
  } finally {
    if (!kept) await storage.delete(key)
  }
}

/** Each is added or refused by itself, in the order sent. */
async function addAll(ctx: RequestCtx, offered: Offered[]): Promise<AddedEmoji> {
  const { byName: standard } = await loadEmoji()
  const e = messagingEmoji
  const names = offered.map(one => one.name).filter(name => emojiNameSchema.safeParse(name).success)
  const [existing, [held]] = await Promise.all([
    names.length
      ? ctx.db
          .select({ name: e.name })
          .from(e)
          .where(and(eq(e.tenantId, ctx.tenantId), inArray(e.name, names)))
      : [],
    ctx.db.select({ total: count() }).from(e).where(eq(e.tenantId, ctx.tenantId)),
  ])
  const taken = new Set(existing.map(row => row.name))
  const full = (held?.total ?? 0) >= CUSTOM_EMOJI_MAX
  const refusedByName = (name: string): EmojiRefusal | null => {
    if (!emojiNameSchema.safeParse(name).success) return 'bad_name'
    if (standard.has(name)) return 'standard_name'
    if (taken.has(name)) return 'name_taken'
    return full ? 'workspace_full' : null
  }

  // Fetched a few at a time, and only those whose name could be kept.
  const fetched: (Fetched | undefined)[] = []
  const wanted = offered.flatMap((one, at) => (refusedByName(one.name) ? [] : [at]))
  for (let from = 0; from < wanted.length; from += FETCHES)
    await Promise.all(
      wanted.slice(from, from + FETCHES).map(async at => {
        fetched[at] = await offered[at]?.picture()
      })
    )

  const items: AddedEmoji['items'] = []
  let added = false
  try {
    for (const [at, { name }] of offered.entries()) {
      let refused = refusedByName(name)
      const picture = fetched[at]
      if (!refused && picture !== undefined)
        refused = typeof picture === 'string' ? picture : await keep(ctx, name, picture)
      if (!refused) {
        added = true
        taken.add(name)
      }
      items.push({ name, refused })
    }
  } finally {
    if (added) ctx.nudge(CUSTOM_EMOJI_ENTITY)
  }
  return { items }
}

const decoded = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0))

export async function addEmoji(ctx: RequestCtx, { items }: AddEmoji): Promise<AddedEmoji> {
  await requireAdder(ctx)
  return addAll(
    ctx,
    items.map(({ name, data }) => ({ name, picture: async () => decoded(data) }))
  )
}

export async function importSlackEmoji(
  ctx: RequestCtx,
  { items }: SlackImport
): Promise<AddedEmoji> {
  await requireAdder(ctx)
  return addAll(
    ctx,
    items.map(({ name, url }) => ({ name, picture: () => slackPicture(url) }))
  )
}

/** The token is used for this and dropped. */
export async function listSlackEmoji(
  ctx: RequestCtx,
  { token }: SlackList
): Promise<SlackEmojiList> {
  await requireAdder(ctx)
  return slackEmoji(token)
}

export async function removeEmoji(ctx: RequestCtx): Promise<void> {
  const role = await requireAdder(ctx)
  const id = ctx.uuid('id')
  const e = messagingEmoji
  const theOne = and(eq(e.tenantId, ctx.tenantId), eq(e.id, id))
  const [row] = await ctx.db.select({ createdBy: e.createdBy }).from(e).where(theOne).limit(1)
  if (!row) ctx.notFound('Emoji not found')
  if (row.createdBy !== ctx.userId && !isAdmin(role))
    ctx.forbidden('Only its adder, an owner or an admin can remove this emoji', EMOJI_NOT_YOURS)
  const gone = await ctx.db.delete(e).where(theOne).returning({ id: e.id })
  if (!gone.length) ctx.notFound('Emoji not found')
  ctx.nudge(CUSTOM_EMOJI_ENTITY)
  ctx.defer(() => ctx.storage().delete(keyOf(ctx.tenantId, id)))
}
