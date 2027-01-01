/**
 * `messaging.push-message`: tell people's browsers and phones about one message, a few seconds after it was
 * sent. What is held back (read, muted, quiet hours) is never sent later.
 *
 * A device its push service no longer knows is forgotten. One that could not be reached is tried
 * again, alone, twice at most: the job never throws for it, which would send to everyone again.
 *
 * Nothing here logs an endpoint, a key, a name or a message's text.
 */
import { tenantDatabase } from '@rocketflare/kit-sdk/db'
import { type JobCtx, type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import { tenants, users } from '@rocketflare/kit-sdk/schema-symbols'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import {
  PUSH_MESSAGE_JOB,
  type PUSH_TEST_JOB,
  type PushMessagePayload,
} from '@rocketflare/shared/messaging/index'
import { isPushEndpoint, openMessagePath, testTag } from '@rocketflare/shared/notifications/index'
import { and, asc, eq, sql } from 'drizzle-orm'
import {
  messagingApps,
  messagingChannels,
  messagingFiles,
  messagingMessages,
  messagingPushDevices,
} from '../../db/schema'
import { plainText } from '../search/text'
import { appOfMessage, type Db } from '../store'
import { appleToken, postToApple } from './apns'
import { pushPayload } from './content'
import { type FcmAccess, fcmAccess, postToPhone } from './fcm'
import { appleKey, fcmAccount, type PushKey, pushKey } from './key'
import { isQuietAt } from './quiet'
import { recipientDevices } from './recipients'
import { encryptPush, postPush, vapidAuthorization } from './web-push'

const BATCH = 100
const AT_ONCE = 6
const DAY_MS = 24 * 60 * 60 * 1000
/** The kit's `SESSION_TTL_MS`, which no unit may import. */
const SESSION_DAYS = 30
/** How long before the second and third tries. */
const RETRY_AFTER_SECONDS = [30, 120]

type Device = Awaited<ReturnType<typeof recipientDevices>>[number]

/** The message as a notification needs it; `null` when it, or its workspace, is gone. */
async function findSaid(db: Db, tenantId: string, { channelId, messageId }: PushMessagePayload) {
  const [found] = await db
    .select({
      channelName: messagingChannels.name,
      rootId: messagingMessages.rootId,
      seq: messagingMessages.seq,
      body: messagingMessages.body,
      createdAt: messagingMessages.createdAt,
      deletedAt: messagingMessages.deletedAt,
      authorId: messagingMessages.authorUserId,
      authorName: sql<string | null>`coalesce(${users.name}, ${messagingApps.name})`,
      echoState: messagingMessages.echoState,
    })
    .from(messagingMessages)
    .innerJoin(
      messagingChannels,
      and(
        eq(messagingChannels.tenantId, messagingMessages.tenantId),
        eq(messagingChannels.id, messagingMessages.channelId)
      )
    )
    .innerJoin(
      tenants,
      and(eq(tenants.id, messagingMessages.tenantId), eq(tenants.status, 'active'))
    )
    .leftJoin(users, eq(users.id, messagingMessages.authorUserId))
    .leftJoin(messagingApps, appOfMessage)
    .where(
      and(
        eq(messagingMessages.tenantId, tenantId),
        eq(messagingMessages.channelId, channelId),
        eq(messagingMessages.id, messageId)
      )
    )
  if (!found || found.deletedAt) return null
  // Echo's message has no author to name.
  return found.echoState ? { ...found, authorName: ECHO_NAME } : found
}

/**
 * The first job carries its sender's stamp, which names the workspace. A part or a retry is queued
 * by this job, whose stamp names none, so there the channel says which.
 */
async function workspaceOf(ctx: JobCtx, stamped: string | null, channelId: string) {
  if (stamped) return stamped
  const [channel] = await ctx.db
    .select({ tenantId: messagingChannels.tenantId })
    .from(messagingChannels)
    .where(eq(messagingChannels.id, channelId))
  return channel?.tenantId ?? null
}

/** A device unseen for a session's whole life is signed out. */
function sessionLifetime({ config }: JobCtx) {
  const days = config.OIDC_MANAGED_TENANCY
    ? Math.min(SESSION_DAYS, config.OIDC_SESSION_MAX_AGE_DAYS)
    : SESSION_DAYS
  return days * DAY_MS
}

/** Held back when sent in quiet hours, or about to arrive in them. */
function isHeld({ quietStart, quietEnd, quietTimeZone }: Device, sentAt: Date) {
  if (!quietStart || !quietEnd || !quietTimeZone) return false
  const quiet = { start: quietStart, end: quietEnd, timeZone: quietTimeZone }
  return isQuietAt(quiet, sentAt) || isQuietAt(quiet, new Date())
}

type Outcome = 'sent' | 'gone' | 'retry' | 'refused'

/** The ways this server can send, each `null` without its secret. */
function senders(ctx: JobCtx) {
  const key = pushKey(ctx.config)
  const account = fcmAccount(ctx.config)
  const apple = appleKey(ctx.config)
  let access: Promise<FcmAccess> | undefined
  return {
    browser: key && {
      hostOf: (endpoint: string) => new URL(endpoint).host,
      async post(endpoint: string, body: Uint8Array<ArrayBuffer>) {
        const authorization = await signed(endpoint, key, ctx.config.APP_URL)
        return authorization ? postPush(endpoint, body, authorization) : null
      },
    },
    android: account && {
      hostOf: () => 'fcm.googleapis.com',
      async post(token: string, body: Uint8Array<ArrayBuffer>) {
        // One token of Google's serves every phone of the job.
        access ??= fcmAccess(account)
        const allowed = await access
        if ('token' in allowed) return postToPhone(account, allowed.token, token, body)
        // Its own 404 would be read as a phone that is gone.
        return allowed.status >= 500 || allowed.status === 429 ? allowed.status : 403
      },
    },
    ios: apple && {
      hostOf: () => 'api.push.apple.com',
      async post(token: string, body: Uint8Array<ArrayBuffer>) {
        const signed = await appleToken(apple).catch(() => null)
        return signed ? postToApple(apple, signed, token, body) : null
      },
    },
  }
}
type Senders = ReturnType<typeof senders>

const signed = (endpoint: string, key: PushKey, subject: string) =>
  vapidAuthorization(endpoint, key, subject).catch(() => null)

async function deliver(
  ctx: JobCtx,
  device: Pick<Device, 'kind' | 'endpoint' | 'p256dh' | 'auth'>,
  payload: Uint8Array<ArrayBuffer>,
  by: Senders
): Promise<Outcome> {
  const sender = by[device.kind]
  if (!sender) return 'refused'
  if (device.kind === 'browser' && !isPushEndpoint(device.endpoint)) return 'refused'
  const pushHost = sender.hostOf(device.endpoint)
  const unreadable = () => {
    ctx.logger.warn({ pushHost }, 'messaging: a notification could not be encrypted or signed')
    return 'refused' as const
  }
  let body: Uint8Array<ArrayBuffer>
  try {
    body = await encryptPush(payload, device)
  } catch {
    return unreadable()
  }
  let status: number | null
  try {
    status = await sender.post(device.endpoint, body)
  } catch {
    ctx.logger.warn({ pushHost }, 'messaging: a push service could not be reached')
    return 'retry'
  }
  if (status === null) return unreadable()
  if (status >= 200 && status < 300) return 'sent'
  if (status === 404 || status === 410) return 'gone'
  ctx.logger.warn({ pushHost, status }, 'messaging: a push service refused a notification')
  return status === 429 || status >= 500 ? 'retry' : 'refused'
}

export const handlePushMessage: JobHandler<typeof PUSH_MESSAGE_JOB> = async (job, raw) => {
  const base = jobCtx(raw)
  const by = senders(base)
  if (!by.browser && !by.android && !by.ios) return
  const stamped = job.actor?.kind === 'person' ? job.actor.tenantId : null
  const { channelId, messageId, deviceIds } = job.payload
  const tenantId = await workspaceOf(base, stamped, channelId)
  if (!tenantId) return
  const ctx = { ...base, db: tenantDatabase(base.db, tenantId) }

  const said = await findSaid(ctx.db, tenantId, job.payload)
  if (!said) return
  const found = await recipientDevices(
    ctx,
    tenantId,
    { channelId, messageId, rootId: said.rootId, authorId: said.authorId },
    { seenSince: new Date(Date.now() - sessionLifetime(ctx)), deviceIds }
  )
  const devices = found.filter(device => by[device.kind] && !isHeld(device, said.createdAt))
  if (!devices.length) return

  if (devices.length > BATCH) {
    const parts = Array.from({ length: Math.ceil(devices.length / BATCH) }, (_, i) =>
      devices.slice(i * BATCH, (i + 1) * BATCH).map(device => device.id)
    )
    await ctx.enqueueMany(
      parts.map(part => ({
        type: PUSH_MESSAGE_JOB,
        payload: { channelId, messageId, deviceIds: part },
      }))
    )
    return
  }

  const files = await ctx.db
    .select({ name: messagingFiles.name })
    .from(messagingFiles)
    .where(and(eq(messagingFiles.tenantId, tenantId), eq(messagingFiles.messageId, messageId)))
    .orderBy(asc(messagingFiles.position))
  const asText = await plainText(ctx.db, tenantId, [said.body], undefined, false)
  const payload = new TextEncoder().encode(
    JSON.stringify(
      pushPayload({
        ...said,
        tenantId,
        channelId,
        messageId,
        text: asText(said.body),
        fileNames: files.map(file => file.name),
      })
    )
  )

  const again: string[] = []
  for (let at = 0; at < devices.length; at += AT_ONCE) {
    await Promise.all(
      devices.slice(at, at + AT_ONCE).map(async device => {
        const outcome = await deliver(ctx, device, payload, by)
        if (outcome === 'retry') again.push(device.id)
        if (outcome !== 'gone') return
        const d = messagingPushDevices
        // Not one the device has since registered again, with new keys.
        await ctx.db
          .delete(d)
          .where(and(eq(d.tenantId, tenantId), eq(d.id, device.id), eq(d.p256dh, device.p256dh)))
          .catch(() => ctx.logger.warn('messaging: a gone browser could not be removed'))
      })
    )
  }

  // The kit's envelope counts a producer's own tries in `attempt`; `enqueue` never sets it.
  const attempt = job.attempt ?? 1
  const delaySeconds = RETRY_AFTER_SECONDS[attempt - 1]
  if (!again.length || !delaySeconds) return
  await ctx.platform.jobs
    ?.send(
      {
        id: crypto.randomUUID(),
        type: PUSH_MESSAGE_JOB,
        enqueuedAt: new Date().toISOString(),
        attempt: attempt + 1,
        payload: { channelId, messageId, deviceIds: again },
      },
      { delaySeconds }
    )
    .catch(() => ctx.logger.warn('messaging: a notification retry could not be queued'))
}

/** `messaging.push-test`: tried once. The person is watching, and presses again. */
export const handlePushTest: JobHandler<typeof PUSH_TEST_JOB> = async (job, raw) => {
  const base = jobCtx(raw)
  const actor = job.actor?.kind === 'person' ? job.actor : null
  if (!actor?.tenantId) return
  const { tenantId, userId } = actor
  const ctx = { ...base, db: tenantDatabase(base.db, tenantId) }
  const d = messagingPushDevices
  const [device] = await ctx.db
    .select()
    .from(d)
    .where(and(eq(d.tenantId, tenantId), eq(d.userId, userId), eq(d.id, job.payload.deviceId)))
  if (!device) return
  const payload = {
    title: 'Echo',
    body: `Notifications work ${device.kind === 'browser' ? 'in this browser' : 'on this phone'}.`,
    tag: testTag(job.payload.nonce),
    url: openMessagePath(tenantId, '/notification-settings'),
  }
  await deliver(ctx, device, new TextEncoder().encode(JSON.stringify(payload)), senders(base))
}
