/**
 * The apps of a workspace as its people manage them (`@rocketflare/shared/apps`). An app is revoked and never
 * deleted. Of a private channel the caller is not in they are told that it is there and whom to ask, never its name.
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import { BadRequestError } from '@rocketflare/kit-sdk/errors'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  APP_CHANNEL_NOT_YOURS,
  APP_CHANNELS_MAX,
  APP_NOT_YOURS,
  APP_OLD_KEY_HOURS,
  APP_PICTURE_MAX_BYTES,
  APP_PICTURE_TYPES,
  APPS_ADMINS_ONLY,
  APPS_FULL,
  APPS_MAX,
  type App,
  type AppKey,
  type AppList,
  appPictureUrl,
  type ChannelApps,
  type CreateApp,
  MESSAGING_APPS_ENTITY,
  type NewKey,
  type UpdateApp,
} from '@rocketflare/shared/apps/index'
import { type AppService, areEventsOf, firstEvents } from '@rocketflare/shared/apps/services'
import { MESSAGING_CHANNEL_SUBJECT, MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { and, asc, count, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm'
import {
  type MessagingChannelRow,
  messagingAppChannels,
  messagingApps,
  messagingChannelMembers,
  messagingChannels,
} from '../../db/schema'
import { readableChannel, requireOwnerOrAdmin, requireWorkspaceMember } from '../access'
import {
  channelMade,
  checkNewChannel,
  insertChannel,
  refuseDirectMessage,
  removersOf,
} from '../channels/service'
import { mayRead, shownKind } from '../community/open'
import { pictureType } from '../files/sniff'
import { hasGuest, refuseGuest } from '../guests/rules'
import { nudgeWaitingOf } from '../home/waits'
import type { Db } from '../store'
import { hashOf, newKey } from './keys'
import { mayAddApps, runsWorkspace } from './rights'

const a = messagingApps
const link = messagingAppChannels

type AppRow = typeof a.$inferSelect

const GUESTS_MANAGE_NONE = 'Guests cannot manage apps'

/** The caller's role: 403 for a guest and for a visiting platform admin. */
async function requireColleague(ctx: RequestCtx): Promise<string> {
  refuseGuest(ctx, GUESTS_MANAGE_NONE)
  return (await requireWorkspaceMember(ctx)).role
}

/** Each of these channels as the rules need it, with the caller's place in it. */
async function channelsFor(ctx: RequestCtx, appIds: string[]) {
  const cm = messagingChannelMembers
  if (!appIds.length) return []
  return ctx.db
    .select({ appId: link.appId, channel: messagingChannels, member: cm.userId })
    .from(link)
    .innerJoin(
      messagingChannels,
      and(eq(messagingChannels.tenantId, link.tenantId), eq(messagingChannels.id, link.channelId))
    )
    .leftJoin(
      cm,
      and(
        eq(cm.tenantId, link.tenantId),
        eq(cm.channelId, link.channelId),
        eq(cm.userId, ctx.userId)
      )
    )
    .where(and(eq(link.tenantId, ctx.tenantId), inArray(link.appId, appIds)))
    .orderBy(asc(link.createdAt), asc(link.channelId))
}

/** As the caller sees each of these apps. */
async function toApps(ctx: RequestCtx, role: string, found: AppRow[]): Promise<App[]> {
  if (!found.length) return []
  const links = await channelsFor(
    ctx,
    found.map(app => app.id)
  )
  const removers = await removersOf(
    ctx,
    links.map(one => one.channel)
  )
  const people = [
    ...new Set([...found.flatMap(app => app.createdByUserId ?? []), ...removers.values()]),
  ]
  const names = new Map(
    people.length
      ? (
          await ctx.db
            .select({ id: users.id, name: users.name })
            .from(users)
            .where(inArray(users.id, people))
        ).map(one => [one.id, one])
      : []
  )
  const who = (id: string | null | undefined) => (id ? (names.get(id) ?? null) : null)
  const runs = runsWorkspace(role)
  return found.map(app => {
    const channels: App['channels'] = []
    const elsewhere: App['elsewhere'] = []
    let everywhere = true
    for (const { channel, member } of links.filter(one => one.appId === app.id)) {
      const inIt = member !== null
      const mayAdd = mayAddApps({
        channel,
        inIt,
        role,
        userId: ctx.userId,
        remover: removers.get(channel.id),
      })
      everywhere &&= mayAdd
      if (mayRead(channel, false, inIt))
        channels.push({
          id: channel.id,
          name: channel.name ?? '',
          kind: shownKind(channel),
          canRemove: mayAdd,
        })
      else elsewhere.push({ contact: who(removers.get(channel.id)) })
    }
    // In no channel, it is the workspace's to manage.
    const canEdit = channels.length || elsewhere.length ? everywhere : runs
    return {
      id: app.id,
      name: app.name,
      pictureUrl: app.pictureVersion ? appPictureUrl(app.id, app.pictureVersion) : null,
      mayNotify: app.mayNotify,
      service: app.service,
      events: app.events,
      addedBy: who(app.createdByUserId),
      createdAt: app.createdAt,
      lastPostedAt: app.lastPostedAt,
      keyHint: app.keyHint,
      oldKeyUntil: app.oldKeyUntil && app.oldKeyUntil > new Date() ? app.oldKeyUntil : null,
      channels,
      elsewhere,
      canEdit,
      canRevoke: runs || canEdit,
    }
  })
}

const live = (tenantId: string) => and(eq(a.tenantId, tenantId), isNull(a.revokedAt))

/** One that is there and that the caller may know of, else 404. */
async function findApp(ctx: RequestCtx, role: string, id: string) {
  const [row] = await ctx.db
    .select()
    .from(a)
    .where(and(live(ctx.tenantId), eq(a.id, id)))
  const [app] = row ? await toApps(ctx, role, [row]) : []
  if (!row || !app || !(runsWorkspace(role) || app.channels.length)) ctx.notFound('App not found')
  return { row, app }
}

/** The app of the path, for somebody who may change it. */
async function editable(ctx: RequestCtx) {
  const role = await requireColleague(ctx)
  const found = await findApp(ctx, role, ctx.uuid('id'))
  if (!found.app.canEdit) ctx.forbidden('You cannot change this app', APP_NOT_YOURS)
  return { ...found, role }
}

async function answered(ctx: RequestCtx, role: string, id: string): Promise<App> {
  ctx.nudge(MESSAGING_APPS_ENTITY)
  return (await findApp(ctx, role, id)).app
}

export async function listApps(ctx: RequestCtx): Promise<AppList> {
  await requireOwnerOrAdmin(ctx, 'Only owners and admins see every app', APPS_ADMINS_ONLY)
  const role = await requireColleague(ctx)
  const found = await ctx.db
    .select()
    .from(a)
    .where(live(ctx.tenantId))
    .orderBy(asc(a.name), asc(a.id))
  return { items: await toApps(ctx, role, found) }
}

export async function channelApps(ctx: RequestCtx, channelId: string): Promise<ChannelApps> {
  refuseGuest(ctx, GUESTS_MANAGE_NONE)
  const { channel, membership, role } = await readableChannel(ctx, channelId)
  refuseDirectMessage(ctx, channel)
  const found = await ctx.db
    .select({ app: a })
    .from(link)
    .innerJoin(a, and(eq(a.tenantId, link.tenantId), eq(a.id, link.appId)))
    .where(and(eq(link.tenantId, ctx.tenantId), eq(link.channelId, channelId), isNull(a.revokedAt)))
    .orderBy(asc(a.name), asc(a.id))
  return {
    items: await toApps(
      ctx,
      role,
      found.map(one => one.app)
    ),
    canAdd: await mayAddIn(ctx, channel, membership !== null, role),
    outsidersRead: channel.isCommunity || (await hasGuest(ctx, channelId)),
  }
}

async function mayAddIn(
  ctx: RequestCtx,
  channel: MessagingChannelRow,
  inIt: boolean,
  role: string
) {
  const remover = (await removersOf(ctx, [channel])).get(channel.id)
  return mayAddApps({ channel, inIt, role, userId: ctx.userId, remover })
}

/** 404 for a channel the caller cannot read, 403 for one where they may not add apps. */
export async function requireAddingTo(ctx: RequestCtx, channelId: string): Promise<void> {
  const { channel, membership, role } = await readableChannel(ctx, channelId)
  if (!(await mayAddIn(ctx, channel, membership !== null, role)))
    ctx.forbidden('You cannot add or remove apps in this channel', APP_CHANNEL_NOT_YOURS)
}

/** A channel to be made with the app: what making one needs, and then what adding an app to one like it does. */
async function checkOwnChannel(
  ctx: RequestCtx,
  role: string,
  wanted: NonNullable<CreateApp['newChannel']>
) {
  const { userId } = ctx
  const channel = { kind: wanted.kind, isCommunity: false, createdByUserId: userId }
  if (!mayAddApps({ channel, inIt: true, role, userId, remover: userId }))
    ctx.forbidden('Only owners and admins add apps to a public channel', APP_CHANNEL_NOT_YOURS)
  return checkNewChannel(ctx, { ...wanted, userIds: wanted.userIds ?? [] })
}

const keyOf = (tenantId: string, appId: string, version: string) =>
  `tenants/${tenantId}/${MESSAGING_ID}/apps/${appId}/${version}`

/** Stored before the row names it. */
async function storePicture(ctx: RequestCtx, appId: string, data: string) {
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
  const contentType = pictureType(bytes)
  if (
    bytes.length > APP_PICTURE_MAX_BYTES ||
    !(APP_PICTURE_TYPES as readonly (string | null)[]).includes(contentType)
  )
    throw new BadRequestError('Choose a small PNG, JPEG or WebP picture', 'not_a_picture')
  const version = crypto.randomUUID()
  const key = keyOf(ctx.tenantId, appId, version)
  await ctx.storage().put(key, bytes, { contentType: contentType as string })
  return { pictureVersion: version, pictureType: contentType as string, key }
}

/** One at a time in a workspace, so that the count holds. */
async function requireRoom(tx: Db, ctx: RequestCtx) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`messaging-apps:${ctx.tenantId}`}, 0))`
  )
  const [held] = await tx.select({ total: count() }).from(a).where(live(ctx.tenantId))
  if ((held?.total ?? 0) >= APPS_MAX)
    ctx.conflict(`A workspace has at most ${APPS_MAX} apps`, APPS_FULL)
}

function answerWithKey(ctx: RequestCtx, app: App, key: string): AppKey {
  const url = new URL(ctx.config.APP_URL).origin
  const at = (door: string) => `${url}/api/hooks/messaging/apps/${door}?key=${key}`
  return { app, key, url, slackUrl: at('slack'), serviceUrl: app.service && at(app.service) }
}

export async function createApp(
  ctx: RequestCtx,
  { name, picture, channelIds = [], newChannel, mayNotify = false, service, events }: CreateApp
): Promise<AppKey> {
  ctx.guard('create', MESSAGING_CHANNEL_SUBJECT)
  const role = await requireColleague(ctx)
  for (const channelId of channelIds) await requireAddingTo(ctx, channelId)
  const wanted = newChannel && (await checkOwnChannel(ctx, role, newChannel))
  const id = crypto.randomUUID()
  const stored = picture ? await storePicture(ctx, id, picture) : null
  const { key, keyHash, keyHint } = await newKey()
  let own: MessagingChannelRow | undefined
  try {
    own = await transaction(ctx.db, async tx => {
      await requireRoom(tx, ctx)
      const made = wanted && (await insertChannel(tx, ctx, wanted))
      await tx.insert(a).values({
        id,
        tenantId: ctx.tenantId,
        name,
        mayNotify,
        service,
        events: service ? (events ?? firstEvents(service)) : [],
        keyHash,
        keyHint,
        createdByUserId: ctx.userId,
        ...(stored && {
          pictureVersion: stored.pictureVersion,
          pictureType: stored.pictureType,
        }),
      })
      // Apart, so that the first given stays the first.
      const now = Date.now()
      await tx.insert(link).values(
        [...channelIds, ...(made ? [made.id] : [])].map((channelId, i) => ({
          tenantId: ctx.tenantId,
          appId: id,
          channelId,
          addedByUserId: ctx.userId,
          createdAt: new Date(now + i),
        }))
      )
      return made
    })
  } catch (err) {
    if (stored) await ctx.storage().delete(stored.key)
    throw err
  }
  if (own) await channelMade(ctx, own)
  return answerWithKey(ctx, await answered(ctx, role, id), key)
}

export async function updateApp(
  ctx: RequestCtx,
  { name, picture, mayNotify, events }: UpdateApp
): Promise<App> {
  const { row, role } = await editable(ctx)
  if (events && !(row.service && areEventsOf(row.service, events)))
    throw new BadRequestError('Choose from the events of its service')
  const stored = picture ? await storePicture(ctx, row.id, picture) : null
  await ctx.db
    .update(a)
    .set({
      name,
      mayNotify,
      events,
      ...(picture === null && { pictureVersion: null, pictureType: null }),
      ...(stored && { pictureVersion: stored.pictureVersion, pictureType: stored.pictureType }),
    })
    .where(and(live(ctx.tenantId), eq(a.id, row.id)))
  const old = row.pictureVersion
  if (picture !== undefined && old)
    ctx.defer(() => ctx.storage().delete(keyOf(ctx.tenantId, row.id, old)))
  return answered(ctx, role, row.id)
}

export async function replaceKey(ctx: RequestCtx, { keepOld }: NewKey): Promise<AppKey> {
  const { row, role } = await editable(ctx)
  const { key, keyHash, keyHint } = await newKey()
  await ctx.db
    .update(a)
    .set({
      keyHash,
      keyHint,
      oldKeyHash: keepOld ? sql`${a.keyHash}` : null,
      oldKeyUntil: keepOld ? new Date(Date.now() + APP_OLD_KEY_HOURS * 3_600_000) : null,
    })
    .where(and(live(ctx.tenantId), eq(a.id, row.id)))
  return answerWithKey(ctx, await answered(ctx, role, row.id), key)
}

export async function addToChannel(ctx: RequestCtx, channelId: string): Promise<App> {
  const role = await requireColleague(ctx)
  const { row, app } = await findApp(ctx, role, ctx.uuid('id'))
  await requireAddingTo(ctx, channelId)
  // Or whoever runs one private channel could take an app out of its own people's hands.
  if (!app.canEdit) ctx.forbidden('You cannot change this app', APP_NOT_YOURS)
  await transaction(ctx.db, async tx => {
    // Two at once count one after the other.
    await tx
      .select({ id: a.id })
      .from(a)
      .where(and(eq(a.tenantId, ctx.tenantId), eq(a.id, row.id)))
      .for('no key update')
    const held = await tx
      .select({ channelId: link.channelId })
      .from(link)
      .where(and(eq(link.tenantId, ctx.tenantId), eq(link.appId, row.id)))
    if (held.some(one => one.channelId === channelId)) return
    if (held.length >= APP_CHANNELS_MAX)
      ctx.conflict(`An app posts to at most ${APP_CHANNELS_MAX} channels`, APPS_FULL)
    await tx.insert(link).values({
      tenantId: ctx.tenantId,
      appId: row.id,
      channelId,
      addedByUserId: ctx.userId,
    })
  })
  ctx.defer(() => nudgeWaitingOf(ctx, row.id, channelId))
  return answered(ctx, role, row.id)
}

export async function removeFromChannel(ctx: RequestCtx, channelId: string): Promise<void> {
  const role = await requireColleague(ctx)
  const { row } = await findApp(ctx, role, ctx.uuid('id'))
  await requireAddingTo(ctx, channelId)
  await ctx.db
    .delete(link)
    .where(
      and(eq(link.tenantId, ctx.tenantId), eq(link.appId, row.id), eq(link.channelId, channelId))
    )
  ctx.nudge(MESSAGING_APPS_ENTITY)
  ctx.defer(() => nudgeWaitingOf(ctx, row.id, channelId))
}

/**
 * The live app each of these keys is of, as the caller sees it; null for a key of no app here, and for an app
 * they may not know of.
 */
export async function appsOfKeys(ctx: RequestCtx, keys: string[]): Promise<(App | null)[]> {
  const role = await requireColleague(ctx)
  if (!keys.length) return []
  const hashes = await Promise.all(keys.map(hashOf))
  const found = await ctx.db
    .select()
    .from(a)
    .where(
      and(
        live(ctx.tenantId),
        or(
          inArray(a.keyHash, hashes),
          and(inArray(a.oldKeyHash, hashes), gt(a.oldKeyUntil, sql`now()`))
        )
      )
    )
  const seen = new Map(
    (await toApps(ctx, role, found))
      .filter(app => runsWorkspace(role) || app.channels.length)
      .map(app => [app.id, app])
  )
  return hashes.map(hash => {
    const row = found.find(one => one.keyHash === hash || one.oldKeyHash === hash)
    return (row && seen.get(row.id)) ?? null
  })
}

/** `service`: one of another, or of none, is not found. */
export async function revokeApp(ctx: RequestCtx, id: string, service?: AppService): Promise<void> {
  const role = await requireColleague(ctx)
  const { row, app } = await findApp(ctx, role, id)
  if (service && row.service !== service) ctx.notFound('App not found')
  if (!app.canRevoke) ctx.forbidden('You cannot revoke this app', APP_NOT_YOURS)
  await ctx.db
    .update(a)
    .set({ revokedAt: new Date(), oldKeyHash: null, oldKeyUntil: null })
    .where(and(live(ctx.tenantId), eq(a.id, row.id)))
  ctx.nudge(MESSAGING_APPS_ENTITY)
  ctx.defer(() => nudgeWaitingOf(ctx, row.id))
}

/** To whoever is in the workspace, guests included: they read its messages. A revoked app keeps its picture. */
export async function openAppPicture(
  ctx: RequestCtx
): Promise<{ body: ReadableStream<Uint8Array>; contentType: string }> {
  await requireWorkspaceMember(ctx)
  const id = ctx.uuid('id')
  const [row] = await ctx.db
    .select({ version: a.pictureVersion, contentType: a.pictureType })
    .from(a)
    .where(and(eq(a.tenantId, ctx.tenantId), eq(a.id, id)))
  const object = row?.version ? await ctx.storage().get(keyOf(ctx.tenantId, id, row.version)) : null
  if (!object || !row?.contentType) ctx.notFound('Picture not found')
  return { body: object.body, contentType: row.contentType }
}
