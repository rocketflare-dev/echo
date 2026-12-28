/**
 * Reports: what may be reported and what is copied, who sees it (owners, admins and whoever runs Echo,
 * never the person it is about), settling and removing, the emails, and that none of it opens a
 * conversation.
 */

import { allTables } from '@rocketflare/kit-sdk/db'
import type { TenantCronCtx } from '@rocketflare/kit-sdk/jobs'
import {
  createTestEnv,
  directUpload,
  json,
  request,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { messageFileSchema } from '@rocketflare/shared/files/index'
import {
  adminReportPageSchema,
  adminReportSchema,
  MESSAGING_REPORTS_ENTITY,
  reportPageSchema,
  reportSchema,
} from '@rocketflare/shared/reports/index'
import { and, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { messagingFiles, messagingMessages, messagingReports } from '@/messaging/db/schema'
import { sweepReports } from '@/messaging/server/reports/sweep'
import { conversation, ids, type Person, told } from './conversation'

const db = setupTestDatabase()
const { person, workspace, channel, call, send, post } = conversation(db)

const OPERATOR = 'operator@example.test'
const envWith = () => createTestEnv({ REPORTS_EMAIL: OPERATOR })

type Workspace = Awaited<ReturnType<typeof workspace>>
let b: Workspace
let operator: Person
beforeAll(async () => {
  b = await workspace()
  // A platform admin who belongs to no workspace of these tests.
  operator = await person((await workspace()).tenantId, null, true)
})

const report = (who: Person, body: object, env = envWith()) =>
  call(who, 'POST', '/api/messaging/reports', { reason: 'harassment', ...body }, env)
const aboutMessage = (channelId: string, messageId: string) => ({
  kind: 'message',
  channelId,
  messageId,
})
async function reported(who: Person, body: object, env = envWith()) {
  const res = await report(who, body, env)
  expect(res.status).toBe(201)
  return ((await json(res)) as { id: string }).id
}
async function list(who: Person, query = '') {
  const res = await call(who, 'GET', `/api/messaging/reports${query}`)
  expect(res.status).toBe(200)
  return reportPageSchema.parse(await json(res))
}
const settle = (who: Person, id: string, action: string, env = envWith()) =>
  call(who, 'POST', `/api/messaging/reports/${id}/settle`, { action }, env)

async function emails(tenantId: string) {
  const { emailOutbox } = allTables(db)
  return db.select().from(emailOutbox).where(eq(emailOutbox.tenantId, tenantId))
}
async function addressOf(...people: Person[]) {
  const { users } = allTables(db)
  const rows = await db.select({ id: users.id, email: users.email }).from(users)
  return people.map(p => rows.find(row => row.id === p.id)?.email ?? '').sort()
}
const stored = async (messageId: string) =>
  (await db.select().from(messagingMessages).where(eq(messagingMessages.id, messageId)))[0]

/** An answer of Echo's, to this person's question. */
async function echoAnswer(w: Workspace, channelId: string, asker: Person, privately = false) {
  const question = await send(asker, channelId, 'what is the plan?')
  const [row] = await db
    .insert(messagingMessages)
    .values({
      tenantId: w.tenantId,
      channelId,
      clientId: crypto.randomUUID(),
      seq: question.seq + 1000,
      rev: question.rev + 1000,
      body: 'the plan is secret',
      echoState: 'answered',
      echoQuestionId: question.id,
      privateToUserId: privately ? asker.id : null,
    })
    .returning()
  return row?.id ?? ''
}

describe('reporting', () => {
  it('R1: copies the one message as it was, and a second go answers 200 with the same report', async () => {
    const w = await workspace()
    const general = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const said = await send(w.ben, general, `rude words for <@${w.ann.id}>`)
    const id = await reported(w.ann, { ...aboutMessage(general, said.id), note: 'please look' })
    await call(w.ben, 'PATCH', `/api/messaging/channels/${general}/messages/${said.id}`, {
      body: 'kind words',
    })

    const env = envWith()
    const again = await report(w.ann, aboutMessage(general, said.id), env)
    expect(again.status).toBe(200)
    expect(await json(again)).toEqual({ id })
    expect(stubs(env).queue.messages).toEqual([])

    const { items } = await list(w.owner)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      id,
      kind: 'message',
      note: 'please look',
      reporter: { id: w.ann.id },
      about: { id: w.ben.id },
      message: { body: `rude words for <@${w.ann.id}>`, place: 'public', removable: true },
      settled: null,
    })
    expect(items[0]?.message?.channelName).toMatch(/^c-/)
    expect(items[0]?.message?.mentions.map(one => one.id)).toEqual([w.ann.id])
    expect(JSON.stringify(items[0])).not.toContain(general)
    expect(JSON.stringify(items[0])).not.toContain(said.id)
  })

  it('R1: refuses yourself, a stranger, a deleted message and another’s private answer of Echo’s', async () => {
    const w = await workspace()
    const general = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const mine = await send(w.ann, general)
    expect((await report(w.ann, aboutMessage(general, mine.id))).status).toBe(400)
    expect((await report(w.ann, { kind: 'person', userId: w.ann.id })).status).toBe(400)
    expect((await report(w.ann, { kind: 'person', userId: b.ann.id })).status).toBe(404)

    const theirs = await send(w.ben, general)
    const wrong = await report(w.ann, {
      ...aboutMessage(general, theirs.id),
      reason: 'wrong_or_harmful_answer',
    })
    expect(wrong.status).toBe(400)
    await call(w.ben, 'DELETE', `/api/messaging/channels/${general}/messages/${theirs.id}`)
    const gone = await report(w.ann, aboutMessage(general, theirs.id))
    expect(gone.status).toBe(404)
    expect(await json(gone)).toMatchObject({ statusCode: 404 })

    const secret = await echoAnswer(w, general, w.ben, true)
    expect((await report(w.ann, aboutMessage(general, secret))).status).toBe(404)
  })

  it('R1: an answer of Echo’s is about nobody, and its asker may report it', async () => {
    const w = await workspace()
    const general = await channel(w.tenantId, 'public', [w.ben])
    const answer = await echoAnswer(w, general, w.ben, true)
    await reported(w.ben, { ...aboutMessage(general, answer), reason: 'wrong_or_harmful_answer' })
    const { items } = await list(w.owner)
    expect(items[0]).toMatchObject({ kind: 'echo', about: null })
    expect(items[0]?.message?.body).toBe('the plan is secret')
  })

  it('R1: needs a session, and a visiting platform admin reports and lists nothing', async () => {
    const w = await workspace()
    const support = await person(w.tenantId, 'support', true)
    const anon = await request('/api/messaging/reports', { method: 'GET' }, { env: envWith() })
    expect(anon.status).toBe(401)
    expect((await report(support, { kind: 'person', userId: w.ann.id })).status).toBe(403)
    expect((await call(support, 'GET', '/api/messaging/reports')).status).toBe(403)
  })
})

describe('who sees a report', () => {
  it('R3: owners and admins, never a member, and never the person it is about', async () => {
    const w = await workspace()
    const id = await reported(w.ann, { kind: 'person', userId: w.admin.id })
    expect((await call(w.ann, 'GET', '/api/messaging/reports')).status).toBe(403)
    expect((await settle(w.ben, id, 'dismiss')).status).toBe(403)
    const platformMember = await person(w.tenantId, 'member', true)
    expect((await call(platformMember, 'GET', '/api/messaging/reports')).status).toBe(403)

    expect((await list(w.owner)).items.map(one => one.id)).toEqual([id])
    expect((await list(w.admin)).pagination.total).toBe(0)
    expect((await settle(w.admin, id, 'dismiss')).status).toBe(404)
  })

  it('R3: tells the other owners and admins and whoever runs Echo, with nothing of what was said', async () => {
    const w = await workspace()
    const general = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const said = await send(w.ben, general, 'unrepeatable words')
    const second = await person(w.tenantId, 'admin')
    const env = envWith()
    await reported(w.admin, { ...aboutMessage(general, said.id), note: 'my private note' }, env)

    const sent = await emails(w.tenantId)
    expect(sent.map(one => one.recipient).sort()).toEqual(
      [...(await addressOf(w.owner, second)), OPERATOR].sort()
    )
    const everything = JSON.stringify(sent.map(one => [one.subject, one.html, one.text]))
    expect(everything).toContain('Bullying or harassment')
    for (const hidden of ['unrepeatable', 'my private note', w.admin.name ?? w.admin.id])
      expect(everything).not.toContain(hidden)
    expect(sent.find(one => one.recipient === OPERATOR)?.text).toContain('/admin/reports')
    expect(told(env, MESSAGING_REPORTS_ENTITY)).toEqual(ids(w.owner, w.admin, second))

    const about = envWith()
    await reported(w.ann, { kind: 'person', userId: w.owner.id }, about)
    expect(told(about, MESSAGING_REPORTS_ENTITY)).toEqual(ids(w.admin, second))
    const [ownerAddress] = await addressOf(w.owner)
    const later = (await emails(w.tenantId)).slice(sent.length)
    expect(later.map(one => one.recipient)).not.toContain(ownerAddress)
  })

  it('R3: a report from a private channel or direct message opens nothing else', async () => {
    const w = await workspace()
    for (const kind of ['private', 'dm'] as const) {
      const where = await channel(w.tenantId, kind, [w.ann, w.ben])
      const said = await send(w.ben, where, `hidden ${kind} words`)
      expect((await report(w.cat, aboutMessage(where, said.id))).status).toBe(404)
      expect((await report(w.owner, aboutMessage(where, said.id))).status).toBe(404)
      const id = await reported(w.ann, aboutMessage(where, said.id))
      const found = (await list(w.owner)).items.find(one => one.id === id)
      expect(found?.message).toMatchObject({
        body: `hidden ${kind} words`,
        place: kind,
        channelName: null,
      })
      expect(JSON.stringify(found)).not.toContain(where)
      for (const path of [`${where}/messages`, where])
        expect((await call(w.owner, 'GET', `/api/messaging/channels/${path}`)).status).toBe(404)
      expect((await post(w.admin, where, 'let me in')).status).toBe(404)
    }
  })

  it('R3: another workspace sees and settles none of it', async () => {
    const w = await workspace()
    const general = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const said = await send(w.ben, general)
    expect((await report(b.ann, aboutMessage(general, said.id))).status).toBe(404)
    const id = await reported(w.ann, aboutMessage(general, said.id))
    expect((await list(b.owner)).items.map(one => one.id)).not.toContain(id)
    expect((await settle(b.owner, id, 'remove_message')).status).toBe(404)
    expect((await stored(said.id))?.deletedAt).toBeNull()
  })
})

describe('settling', () => {
  it('R1: is done once, and the person who reported is emailed', async () => {
    const w = await workspace()
    const id = await reported(w.ann, { kind: 'person', userId: w.ben.id })
    expect((await settle(w.owner, id, 'remove_message')).status).toBe(400)
    const env = envWith()
    const res = await settle(w.owner, id, 'dealt_with', env)
    expect(res.status).toBe(200)
    expect(reportSchema.parse(await json(res)).settled).toMatchObject({
      outcome: 'dealt_with',
      by: { id: w.owner.id },
    })
    const second = await settle(w.admin, id, 'dismiss')
    expect(second.status).toBe(409)
    expect(await json(second)).toMatchObject({ code: 'already_settled' })

    const [address] = await addressOf(w.ann)
    const mine = (await emails(w.tenantId)).filter(one => one.reason === 'messaging.report-settled')
    expect(mine.map(one => one.recipient)).toEqual([address])
    expect(told(env, MESSAGING_REPORTS_ENTITY)).toEqual(ids(w.owner, w.admin))
    expect((await list(w.owner)).items).toEqual([])
    expect((await list(w.owner, '?status=settled')).items.map(one => one.id)).toEqual([id])
  })

  it('R1: remove_message deletes it in a direct message, its files and all', async () => {
    const w = await workspace()
    const dm = await channel(w.tenantId, 'dm', [w.ann, w.ben])
    const env = envWith()
    const file = { bytes: 'plain words', name: 'notes.txt', type: 'text/plain' }
    const uploaded = await directUpload(env, w.ben.headers, 'messaging.file', file, {
      channelId: dm,
      name: file.name,
    })
    const { id: fileId } = messageFileSchema.parse(await json(uploaded))
    const sentRes = await call(
      w.ben,
      'POST',
      `/api/messaging/channels/${dm}/messages`,
      { clientId: crypto.randomUUID(), body: `see <@${w.ann.id}>`, fileIds: [fileId] },
      env
    )
    const said = (await json(sentRes)) as { id: string }
    const id = await reported(w.ann, aboutMessage(dm, said.id), env)
    expect((await list(w.owner)).items[0]?.message?.files).toEqual(['notes.txt'])

    const res = await settle(w.owner, id, 'remove_message')
    expect(res.status).toBe(200)
    expect(reportSchema.parse(await json(res))).toMatchObject({
      settled: { outcome: 'message_removed' },
      message: { removable: false, body: `see <@${w.ann.id}>` },
    })
    expect(await stored(said.id)).toMatchObject({ body: '' })
    expect((await stored(said.id))?.deletedAt).not.toBeNull()
    expect(await db.select().from(messagingFiles).where(eq(messagingFiles.fileId, fileId))).toEqual(
      []
    )
  })

  it('R1: a message already gone is settled all the same', async () => {
    const w = await workspace()
    const secret = await channel(w.tenantId, 'private', [w.ann, w.ben])
    const said = await send(w.ben, secret)
    const id = await reported(w.ann, aboutMessage(secret, said.id))
    await call(w.ben, 'DELETE', `/api/messaging/channels/${secret}/messages/${said.id}`)
    expect((await settle(w.admin, id, 'remove_message')).status).toBe(200)
  })
})

describe('whoever runs Echo', () => {
  const all = async (who: Person, query = '?pageSize=100') => {
    const res = await call(who, 'GET', `/api/admin/reports${query}`)
    expect(res.status).toBe(200)
    return adminReportPageSchema.parse(await json(res))
  }

  it('R3: sees every workspace’s reports, and removes a private message without reading the channel', async () => {
    const w = await workspace()
    const secret = await channel(w.tenantId, 'private', [w.ann, w.ben])
    const said = await send(w.ben, secret, 'for the operator')
    const id = await reported(w.ann, aboutMessage(secret, said.id))
    const other = await reported(b.ann, { kind: 'person', userId: b.ben.id })

    const { items } = await all(operator)
    expect(items.map(one => one.id)).toEqual(expect.arrayContaining([id, other]))
    expect(items.find(one => one.id === id)).toMatchObject({
      workspace: { id: w.tenantId },
      message: { body: 'for the operator', channelName: null },
    })
    expect(
      (await call(operator, 'GET', `/api/messaging/channels/${secret}/messages`)).status
    ).toBeGreaterThanOrEqual(403)

    const env = envWith()
    const res = await call(
      operator,
      'POST',
      `/api/admin/reports/${id}/settle`,
      { action: 'remove_message' },
      env
    )
    expect(res.status).toBe(200)
    expect(adminReportSchema.parse(await json(res)).settled).toMatchObject({
      outcome: 'message_removed',
      by: null,
    })
    expect((await stored(said.id))?.deletedAt).not.toBeNull()
    const again = await call(operator, 'POST', `/api/admin/reports/${id}/settle`, {
      action: 'dismiss',
    })
    expect(again.status).toBe(409)
    const [row] = await db
      .select()
      .from(messagingReports)
      .where(and(eq(messagingReports.tenantId, w.tenantId), eq(messagingReports.id, id)))
    expect(row?.settledByUserId).toBeNull()
  })

  it('R3: nobody else, and not a report about themselves', async () => {
    const w = await workspace()
    const boss = await person(w.tenantId, 'admin', true)
    const id = await reported(w.ann, { kind: 'person', userId: boss.id })
    expect((await call(w.owner, 'GET', '/api/admin/reports')).status).toBe(403)
    const refused = await call(w.owner, 'POST', `/api/admin/reports/${id}/settle`, {
      action: 'dismiss',
    })
    expect(refused.status).toBe(403)
    expect((await all(boss)).items.map(one => one.id)).not.toContain(id)
    const hidden = await call(boss, 'POST', `/api/admin/reports/${id}/settle`, {
      action: 'dismiss',
    })
    expect(hidden.status).toBe(404)
  })

  it('R1: a settled one is deleted after 90 days, and an open one is kept', async () => {
    const w = await workspace()
    const general = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const about = async (who: Person) => reported(w.ann, { kind: 'person', userId: who.id })
    const old = await about(w.ben)
    const recent = await about(w.owner)
    const said = await send(w.ben, general)
    const open = await reported(w.ann, aboutMessage(general, said.id))
    const days = (n: number) => new Date(Date.now() - n * 24 * 60 * 60_000)
    const age = (id: string, set: object) =>
      db
        .update(messagingReports)
        .set(set)
        .where(and(eq(messagingReports.tenantId, w.tenantId), eq(messagingReports.id, id)))
    await age(old, { outcome: 'dismissed', settledAt: days(91) })
    await age(recent, { outcome: 'dismissed', settledAt: days(89) })
    await age(open, { createdAt: days(400) })
    await sweepReports({ db, tenantId: w.tenantId } as unknown as TenantCronCtx)
    const left = await db
      .select({ id: messagingReports.id })
      .from(messagingReports)
      .where(eq(messagingReports.tenantId, w.tenantId))
    expect(left.map(one => one.id).sort()).toEqual([recent, open].sort())
  })
})
