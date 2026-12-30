/**
 * A person deleting their own account, over the real app: the refusals, the request, the job that does the
 * rest and the sweep that takes it up again. The kit's edit for this (`identity/delete-own-account.ts`,
 * and what `countOwners`, `setUserBlocked` and `deleteTenant` ask because of it) is pinned here.
 */
import { allTables, rows } from '@rocketflare/kit-sdk/db'
import {
  agentRuns,
  documents,
  files,
  tenants,
  tenantUsers,
  users,
} from '@rocketflare/kit-sdk/schema-symbols'
import { RecordingSendEmail } from '@rocketflare/kit-testkit/fixtures/bindings'
import {
  bearerHeader,
  createExecutionContext,
  createTestApiKey,
  createTestEnv,
  createTestSession,
  createTestTenant,
  directUpload,
  json,
  linkUserToTenant,
  request,
  runCron,
  runQueuedJobs,
  SESSION_COOKIE_NAME,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import {
  type AccountDeletion,
  accountDeletionSchema,
  DELETE_ACCOUNT_JOB,
} from '@rocketflare/shared/delete-account/index'
import { messageFileSchema } from '@rocketflare/shared/files/index'
import { and, eq, sql } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import {
  messagingBlocks,
  messagingChannelMembers,
  messagingChannels,
  messagingEchoOversight,
  messagingEchoRecords,
  messagingFiles,
  messagingMessages,
  messagingPushDevices,
  messagingReports,
} from '@/messaging/db/schema'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { person, workspace, channel, join, url, call, send, page, thread } = conversation(db)

type Env = ReturnType<typeof createTestEnv>
const makeEnv = (vars = {}) => createTestEnv({ TENANCY_MODE: 'multi', ...vars })

const remove = (who: Pick<Person, 'headers'>, env: Env, more: object = {}) =>
  request(
    '/api/me',
    { method: 'DELETE', headers: who.headers },
    { env, json: { confirm: 'DELETE', ...more } }
  )
const refusal = async (res: Response) => ({
  status: res.status,
  ...((await json(res)) as { code?: string; details?: unknown }),
})
async function preview(who: Pick<Person, 'headers'>): Promise<AccountDeletion> {
  const res = await request('/api/me/deletion', { headers: who.headers }, { env: makeEnv() })
  expect(res.status).toBe(200)
  return accountDeletionSchema.parse(await json(res))
}
const runJob = async (env: Env) =>
  (await runQueuedJobs(env, db, DELETE_ACCOUNT_JOB)).map(job => job.outcome)

/** The whole of it: the request and its job. */
async function deleted(who: Person, more: object = {}, env = makeEnv()) {
  expect((await remove(who, env, more)).status).toBe(202)
  expect(await runJob(env)).toEqual(['ack'])
  expect(await account(who)).toBeUndefined()
  return env
}
const account = async (who: Person) =>
  (await db.select().from(users).where(eq(users.id, who.id)))[0]
const roleOf = async (tenantId: string, who: Person) =>
  (
    await db
      .select({ role: tenantUsers.role })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.userId, who.id)))
  )[0]?.role
const tenantOf = async (id: string) =>
  (await db.select().from(tenants).where(eq(tenants.id, id)))[0]

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6])
async function upload(who: Person, channelId: string, env: Env) {
  const file = { bytes: PNG, name: 'photo.png', type: 'image/png' }
  const fields = { channelId, name: file.name }
  const res = await directUpload(env, who.headers, 'messaging.file', file, fields)
  expect(res.status).toBe(201)
  return messageFileSchema.parse(await json(res)).id
}
async function sendFile(who: Person, channelId: string, env: Env) {
  const fileId = await upload(who, channelId, env)
  const body = { clientId: crypto.randomUUID(), body: '', fileIds: [fileId] }
  expect((await call(who, 'POST', url(channelId), body, env)).status).toBe(201)
  return fileId
}
const fileRow = async (id: string) => (await db.select().from(files).where(eq(files.id, id)))[0]
const isStored = (env: Env, key: string | undefined) => stubs(env).files.objects.has(key ?? '')

/** A file of theirs with bytes, as the kit records one. */
async function ownFile(env: Env, tenantId: string, who: Person, scope: string) {
  const key = `tenants/${tenantId}/${scope}/${crypto.randomUUID()}`
  await env.FILES?.put(key, 'bytes')
  const [row] = await db
    .insert(files)
    .values({
      tenantId,
      ownerUserId: who.id,
      scope: scope as 'avatars',
      key,
      filename: 'a.txt',
      contentType: 'text/plain',
      sizeBytes: 5,
    })
    .returning()
  return row as typeof files.$inferSelect
}

/** Their conversation with Echo, with a question, an answer and a record of it. */
async function echoConversation(tenantId: string, who: Person) {
  const [own] = await db
    .insert(messagingChannels)
    .values({ tenantId, kind: 'dm', dmKey: `echo:${who.id}` })
    .returning()
  const channelId = own?.id as string
  await join(tenantId, channelId, who)
  await askEcho(tenantId, channelId, who, 1)
  return channelId
}
/** A question with an answer that is the asker's alone. */
async function askEcho(tenantId: string, channelId: string, who: Person, seq: number) {
  const [asked] = await db
    .insert(messagingMessages)
    .values({
      tenantId,
      channelId,
      authorUserId: who.id,
      clientId: crypto.randomUUID(),
      seq,
      rev: seq,
      body: 'a question',
      replyCount: 1,
      lastReplySeq: 1,
    })
    .returning()
  const [answer] = await db
    .insert(messagingMessages)
    .values({
      tenantId,
      channelId,
      clientId: crypto.randomUUID(),
      rootId: asked?.id,
      seq: 1,
      rev: seq,
      body: 'what only they may read',
      echoState: 'answered',
      echoQuestionId: asked?.id,
      privateToUserId: who.id,
    })
    .returning()
  return { questionId: asked?.id as string, answerId: answer?.id as string }
}
const messageRow = async (id: string) =>
  (await db.select().from(messagingMessages).where(eq(messagingMessages.id, id)))[0]

/** Every table with a row that holds `text` in any column. */
async function tablesHolding(text: string): Promise<string[]> {
  const tables = rows<{ name: string }>(
    await db.execute(sql`
      select table_name as name from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'`)
  )
  const held: string[] = []
  for (const { name } of tables) {
    const found = rows(
      await db.execute(sql`
        select 1 from ${sql.identifier(name)} t
        where strpos(lower(t::text), ${text.toLowerCase()}) > 0 limit 1`)
    )
    if (found.length) held.push(name)
  }
  return held.sort()
}

describe('who may', () => {
  it('R1 says what would happen, workspace by workspace', async () => {
    const shared = await workspace()
    const ann = shared.ann
    const alone = await createTestTenant(db)
    await linkUserToTenant(db, ann.id, alone.id, 'owner')
    const needing = await workspace()
    await linkUserToTenant(db, ann.id, needing.tenantId, 'owner')
    await db
      .delete(tenantUsers)
      .where(
        and(eq(tenantUsers.tenantId, needing.tenantId), eq(tenantUsers.userId, needing.owner.id))
      )
    const found = await preview(ann)
    expect(found.refused).toBe('hand_over_first')
    expect(found.alone).toEqual([{ id: alone.id, name: alone.name }])
    expect(found.handOver.map(one => one.id)).toEqual([needing.tenantId])
    expect(found.leaves.map(one => one.id)).toEqual([shared.tenantId])
  })

  it('R1 refuses while a workspace with others has no other owner, and changes nothing', async () => {
    const w = await workspace()
    const env = makeEnv()
    const answer = await refusal(await remove(w.owner, env))
    expect(answer).toMatchObject({
      status: 409,
      code: 'hand_over_first',
      details: { handOver: [{ id: w.tenantId }] },
    })
    expect(await account(w.owner)).toMatchObject({ blockedAt: null })
    expect((await preview(w.owner)).refused).toBe('hand_over_first')
    expect(await runJob(env)).toEqual([])
  })

  it('R1 of two owners leaving at once, one is refused', async () => {
    const w = await workspace()
    const second = await person(w.tenantId, 'owner')
    const env = makeEnv()
    const answers = await Promise.all([remove(w.owner, env), remove(second, env)])
    expect(answers.map(res => res.status).sort()).toEqual([202, 409])
  })

  it('R1 a blocked owner is no owner to leave it with', async () => {
    const w = await workspace()
    const second = await person(w.tenantId, 'owner')
    await db
      .update(users)
      .set({ blockedAt: new Date(), blockedSource: 'manual' })
      .where(eq(users.id, second.id))
    expect((await preview(w.owner)).refused).toBe('hand_over_first')
  })

  it('R1 refuses a platform admin, an API key, and a request without the word', async () => {
    const w = await workspace()
    const operator = await person(w.tenantId, 'member', true)
    expect(await refusal(await remove(operator, makeEnv()))).toMatchObject({
      status: 403,
      code: 'platform_admin',
    })
    expect((await preview(operator)).refused).toBe('platform_admin')
    const { key } = await createTestApiKey(db, w.tenantId, w.ann.id)
    const program = { headers: bearerHeader(key) }
    const refused = { status: 403, code: 'session_required' }
    expect(await refusal(await remove(program, makeEnv()))).toMatchObject(refused)
    const asked = await request('/api/me/deletion', program, { env: makeEnv() })
    expect(await refusal(asked)).toMatchObject(refused)
    expect((await remove(w.ann, makeEnv(), { confirm: 'delete' })).status).toBe(400)
    expect(await account(w.ann)).toMatchObject({ blockedAt: null })
  })

  it('R1 works with no workspace chosen, and for somebody in none', async () => {
    const w = await workspace()
    const nobodys = await person(w.tenantId, null)
    const headers = sessionCookieHeader(await createTestSession(db, nobodys.id, null))
    expect(await preview({ headers })).toEqual({
      refused: null,
      handOver: [],
      alone: [],
      leaves: [],
    })
    await deleted({ ...nobodys, headers })
  })
})

describe('a platform admin, for somebody who asked by email', () => {
  const path = (who: Pick<Person, 'id'>) => `/api/admin/users/${who.id}`
  const removeAs = (by: Person, who: Pick<Person, 'id'>, body: object, env = makeEnv()) =>
    request(path(who), { method: 'DELETE', headers: by.headers }, { env, json: body })
  const addressOf = async (who: Person) => (await account(who))?.email as string

  it('says what would happen, and deletes the account by the same job', async () => {
    const w = await workspace()
    const operator = await person(w.tenantId, null, true)
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const said = await send(w.ann, open, 'hello')
    const email = await addressOf(w.ann)
    const res = await call(operator, 'GET', `${path(w.ann)}/deletion`)
    expect(accountDeletionSchema.parse(await json(res))).toMatchObject({
      refused: null,
      leaves: [{ id: w.tenantId }],
    })
    const env = makeEnv()
    expect(
      (await removeAs(operator, w.ann, { email: ` ${email.toUpperCase()}` }, env)).status
    ).toBe(202)
    expect((await request('/api/me', { headers: w.ann.headers }, { env })).status).toBe(401)
    // The admin's own session is left alone.
    expect((await request('/api/me', { headers: operator.headers }, { env })).status).toBe(200)
    expect(await refusal(await removeAs(operator, w.ann, { email }, env))).toMatchObject({
      status: 409,
      code: 'account_deleting',
    })
    expect(await runJob(env)).toEqual(['ack'])
    expect(await account(w.ann)).toBeUndefined()
    expect(await tablesHolding(email)).toEqual([])
    expect(await messageRow(said.id)).toMatchObject({ body: 'hello', authorUserId: null })
  })

  it('takes their messages too when asked, and works for a blocked person', async () => {
    const w = await workspace()
    const operator = await person(w.tenantId, null, true)
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const said = await send(w.ann, open, 'hello')
    const blocked = await call(operator, 'POST', `${path(w.ann)}/block`, { blocked: true })
    expect(blocked.status).toBe(200)
    const env = makeEnv()
    const body = { email: await addressOf(w.ann), deleteMessages: true }
    expect((await removeAs(operator, w.ann, body, env)).status).toBe(202)
    expect(await runJob(env)).toEqual(['ack'])
    expect(await account(w.ann)).toBeUndefined()
    expect((await messageRow(said.id))?.body ?? '').toBe('')
  })

  it('refuses anybody else, a wrong address, a platform admin and an only owner', async () => {
    const w = await workspace()
    const operator = await person(w.tenantId, null, true)
    const second = await person(w.tenantId, null, true)
    const email = await addressOf(w.ann)
    for (const by of [w.owner, w.ben]) {
      expect((await removeAs(by, w.ann, { email })).status).toBe(403)
      expect((await call(by, 'GET', `${path(w.ann)}/deletion`)).status).toBe(403)
    }
    const { key } = await createTestApiKey(db, w.tenantId, w.owner.id)
    const program = { ...operator, headers: bearerHeader(key) }
    expect((await removeAs(program, w.ann, { email })).status).toBeGreaterThanOrEqual(401)
    const wrong = await removeAs(operator, w.ann, { email: await addressOf(w.ben) })
    expect(await refusal(wrong)).toMatchObject({ status: 400, code: 'email_mismatch' })
    for (const who of [operator, second])
      expect(
        await refusal(await removeAs(operator, who, { email: await addressOf(who) }))
      ).toMatchObject({ status: 403, code: 'platform_admin' })
    expect(
      await refusal(await removeAs(operator, w.owner, { email: await addressOf(w.owner) }))
    ).toMatchObject({ status: 409, code: 'hand_over_first' })
    const nobody = await removeAs(operator, { id: crypto.randomUUID() }, { email })
    expect(nobody.status).toBe(404)
    for (const who of [w.ann, w.owner, second])
      expect(await account(who)).toMatchObject({ blockedAt: null })
  })
})

describe('at once', () => {
  it('R1 signs them out everywhere, and nobody signs in as them', async () => {
    const w = await workspace()
    const elsewhere = sessionCookieHeader(await createTestSession(db, w.ann.id, w.tenantId))
    const { key } = await createTestApiKey(db, w.tenantId, w.ann.id)
    const env = makeEnv()
    const res = await remove(w.ann, env)
    expect(res.status).toBe(202)
    expect(res.headers.getSetCookie().join()).toMatch(new RegExp(`${SESSION_COOKIE_NAME}=;`))
    for (const headers of [w.ann.headers, elsewhere, bearerHeader(key)])
      expect((await request('/api/me', { headers }, { env })).status).toBeGreaterThan(400)
    const email = (await account(w.ann))?.email as string
    expect(sessionIn(await followLink(email, env))).toBeUndefined()
  })

  it('R1 changes nothing when the job cannot be queued', async () => {
    const w = await workspace()
    const env = makeEnv()
    vi.spyOn(stubs(env).queue, 'send').mockRejectedValue(new Error('the queue is down'))
    expect((await remove(w.ann, env)).status).toBeGreaterThanOrEqual(500)
    expect(await account(w.ann)).toMatchObject({ blockedAt: null, blockedSource: null })
    expect((await preview(w.ann)).refused).toBeNull()
  })

  it('R1 an admin cannot unblock them while it is under way', async () => {
    const w = await workspace()
    const operator = await person(w.tenantId, null, true)
    expect((await remove(w.ann, makeEnv())).status).toBe(202)
    const res = await call(operator, 'POST', `/api/admin/users/${w.ann.id}/block`, {
      blocked: false,
    })
    expect(await refusal(res)).toMatchObject({ status: 409, code: 'account_deleting' })
  })

  it('R2 the job carries ids and a choice, and no address or name', async () => {
    const w = await workspace()
    const env = makeEnv()
    await remove(w.ann, env, { deleteMessages: true })
    const [job] = stubs(env)
      .queue.messages.map(m => m.body as { type: string; payload: unknown })
      .filter(one => one.type === DELETE_ACCOUNT_JOB)
    expect(job?.payload).toEqual({ userId: w.ann.id, deleteMessages: true })
  })
})

describe('what goes and what stays', () => {
  it('R1 what they said stays with no name, and files others were sent still open', async () => {
    const w = await workspace()
    const env = makeEnv()
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const dm = await channel(w.tenantId, 'dm', [w.ann, w.ben])
    const said = await send(w.ann, open, 'the launch is on Friday')
    const between = await send(w.ann, dm, 'just us')
    const sentId = await sendFile(w.ann, dm, env)
    const unsentId = await upload(w.ann, open, env)
    const unsent = await fileRow(unsentId)
    const photo = await ownFile(env, w.tenantId, w.ann, 'avatars')
    const original = await ownFile(env, w.tenantId, w.ann, 'documents')
    await db.insert(documents).values({
      tenantId: w.tenantId,
      ownerUserId: w.ann.id,
      title: 'Handbook',
      fileId: original.id,
      status: 'indexed',
    })
    await deleted(w.ann, {}, env)

    const kept = (await page(w.ben, open)).items.find(m => m.id === said.id)
    expect(kept).toMatchObject({ body: 'the launch is on Friday', author: null })
    expect((await page(w.ben, dm)).items.find(m => m.id === between.id)?.author).toBeNull()
    const link = await request(`/api/files/${sentId}`, { headers: w.ben.headers }, { env })
    expect(link.status).toBe(200)
    await link.arrayBuffer()
    // Whose file it is now opens nothing: they are not in that conversation.
    const heir = await request(`/api/files/${sentId}`, { headers: w.owner.headers }, { env })
    expect(heir.status).toBe(404)
    // To its longest-standing other owner.
    expect(await fileRow(sentId)).toMatchObject({ ownerUserId: w.owner.id })
    expect(await fileRow(original.id)).toMatchObject({ ownerUserId: w.owner.id })
    expect(isStored(env, original.key)).toBe(true)
    for (const gone of [unsent, photo]) {
      expect(await fileRow(gone?.id as string)).toBeUndefined()
      expect(isStored(env, gone?.key)).toBe(false)
    }
  })

  it('R1 deleteMessages takes what they said too, and leaves what others answered', async () => {
    const w = await workspace()
    const env = makeEnv()
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const secret = await channel(w.tenantId, 'private', [w.ann, w.ben])
    const root = await send(w.ann, open, 'mine')
    const answer = await send(w.ben, open, 'not mine', root.id)
    const reply = await send(w.ann, open, 'mine again', root.id)
    const hidden = await send(w.ann, secret, 'mine, in private')
    const others = await send(w.ben, secret, 'said by another')
    const fileId = await sendFile(w.ann, open, env)
    const key = (await fileRow(fileId))?.key
    await deleted(w.ann, { deleteMessages: true }, env)
    for (const { id } of [root, reply, hidden])
      expect(await messageRow(id)).toMatchObject({ body: '', deletedAt: expect.any(Date) })
    expect((await thread(w.ben, open, root.id)).items.map(m => m.id)).toContain(answer.id)
    expect(await messageRow(others.id)).toMatchObject({ body: 'said by another', deletedAt: null })
    expect(await fileRow(fileId)).toBeUndefined()
    expect(isStored(env, key)).toBe(false)
  })

  it('R1 their conversation with Echo goes, its files and runs with it, and answers only they could read', async () => {
    const w = await workspace()
    const env = makeEnv()
    await db.insert(messagingEchoOversight).values({ tenantId: w.tenantId })
    const own = await echoConversation(w.tenantId, w.ann)
    const bens = await echoConversation(w.tenantId, w.ben)
    const fileId = await upload(w.ann, own, env)
    const [question] = await db
      .select()
      .from(messagingMessages)
      .where(
        and(eq(messagingMessages.channelId, own), eq(messagingMessages.authorUserId, w.ann.id))
      )
    await db
      .update(messagingFiles)
      .set({ messageId: question?.id })
      .where(eq(messagingFiles.fileId, fileId))
    const key = (await fileRow(fileId))?.key
    await db.insert(messagingEchoRecords).values({
      tenantId: w.tenantId,
      userId: w.ann.id,
      threadId: question?.id as string,
      messageId: question?.id as string,
      kind: 'question',
      body: 'a question',
    })
    const run = {
      tenantId: w.tenantId,
      agentKey: ECHO_AGENT as typeof ECHO_AGENT,
      domain: 'messaging',
      input: {},
    }
    await db.insert(agentRuns).values([
      { ...run, instanceId: crypto.randomUUID(), requestedByUserId: w.ann.id },
      { ...run, instanceId: crypto.randomUUID(), requestedByUserId: w.ben.id },
    ])
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const asked = await askEcho(w.tenantId, open, w.ann, 1)
    await db
      .update(messagingChannels)
      .set({ lastSeq: 1, lastRev: 1 })
      .where(eq(messagingChannels.id, open))
    await deleted(w.ann, {}, env)

    const channels = await db
      .select({ id: messagingChannels.id })
      .from(messagingChannels)
      .where(
        and(
          eq(messagingChannels.tenantId, w.tenantId),
          sql`${messagingChannels.dmKey} like 'echo:%'`
        )
      )
    expect(channels.map(row => row.id)).toEqual([bens])
    expect(await fileRow(fileId)).toBeUndefined()
    expect(isStored(env, key)).toBe(false)
    const records = await db
      .select()
      .from(messagingEchoRecords)
      .where(eq(messagingEchoRecords.tenantId, w.tenantId))
    expect(records).toEqual([])
    const runs = await db.select().from(agentRuns).where(eq(agentRuns.tenantId, w.tenantId))
    expect(runs.map(row => row.requestedByUserId)).toEqual([w.ben.id])
    expect(await messageRow(asked.answerId)).toMatchObject({
      body: '',
      deletedAt: expect.any(Date),
      privateToUserId: w.ann.id,
    })
    expect(await messageRow(asked.questionId)).toMatchObject({ body: 'a question' })
  })

  it('R1 reports by and about them keep their copy, with no name', async () => {
    const w = await workspace()
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const about = await send(w.ann, open, 'unkind words')
    const naming = await send(w.ben, open, `<@${w.ann.id}> and <@${w.cat.id}>`)
    const reportAs = async (who: Person, messageId: string) => {
      const body = { kind: 'message', channelId: open, messageId, reason: 'harassment' }
      expect((await call(who, 'POST', '/api/messaging/reports', body)).status).toBe(201)
    }
    await reportAs(w.ben, about.id)
    await reportAs(w.ann, naming.id)
    await deleted(w.ann, { deleteMessages: true })
    const kept = await db
      .select()
      .from(messagingReports)
      .where(eq(messagingReports.tenantId, w.tenantId))
    expect(kept.find(row => row.messageId === about.id)).toMatchObject({
      aboutUserId: null,
      reporterUserId: w.ben.id,
      message: { body: 'unkind words' },
    })
    const theirs = kept.find(row => row.messageId === naming.id)
    expect(theirs).toMatchObject({ reporterUserId: null, aboutUserId: w.ben.id })
    expect(theirs?.message?.mentions.map(one => one.id)).toEqual([w.cat.id])
  })

  it('R1 no table holds their address or name afterwards', async () => {
    const w = await workspace()
    const other = await workspace()
    const env = makeEnv()
    await linkUserToTenant(db, w.ann.id, other.tenantId, 'admin')
    const before = (await account(w.ann)) as typeof users.$inferSelect
    const { email, name } = before
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    await send(w.ben, open, `ask <@${w.ann.id}>`)
    await send(w.ann, open, 'hello')
    await echoConversation(w.tenantId, w.ann)
    const t = allTables(db)
    const { tenantId } = w
    await db.insert(t.notifications).values([
      {
        tenantId,
        userId: w.ben.id,
        type: 't',
        title: `${name} joined`,
        data: { userId: w.ann.id },
      },
      { tenantId, userId: w.ben.id, type: 't', title: `${email} asked`, data: {} },
      { tenantId, userId: w.ben.id, type: 't', title: 'about another', data: { userId: w.cat.id } },
    ])
    await db.insert(t.accessRequests).values({ email, userId: w.ann.id })
    await db.insert(t.emailOutbox).values({ tenantId, reason: 'invitation', recipient: email })
    await db.insert(t.oauthProviders).values({
      userId: w.ann.id,
      provider: 'google',
      providerUserId: crypto.randomUUID(),
      email,
    })
    await db.insert(t.teamInvitations).values({
      tenantId: other.tenantId,
      email,
      tokenHash: crypto.randomUUID(),
      invitedByUserId: other.owner.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    await db.insert(t.magicLinkTokens).values({
      email,
      tokenHash: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    await db.insert(t.activityEvents).values({
      tenantId: other.tenantId,
      type: 'invitation.created',
      subjectType: 'Invitation',
      subjectId: crypto.randomUUID(),
      metadata: { email },
    })
    await db.insert(messagingBlocks).values({ tenantId, userId: w.ben.id, blockedUserId: w.ann.id })
    await db.insert(messagingPushDevices).values({
      tenantId,
      userId: w.ann.id,
      endpoint: `https://push.example.test/${crypto.randomUUID()}`,
      p256dh: 'key',
      auth: 'secret',
    })
    // What the scan is able to find.
    expect(await tablesHolding(email)).toEqual(
      expect.arrayContaining(['users', 'team_invitations', 'activity_events', 'email_outbox'])
    )
    await deleted(w.ann, {}, env)
    expect(await tablesHolding(email)).toEqual([])
    expect(await tablesHolding(name)).toEqual([])
    // Their id, which leads to nobody now, stays only where it was said or logged.
    const ids = await tablesHolding(w.ann.id)
    expect(ids.filter(table => !['activity_events', 'messaging_messages'].includes(table))).toEqual(
      []
    )
    const told = await db
      .select({ title: t.notifications.title })
      .from(t.notifications)
      .where(eq(t.notifications.userId, w.ben.id))
    expect(told).toEqual([{ title: 'about another' }])
  })

  it('R1 threads that name them are indexed again without the name', async () => {
    const w = await workspace()
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const naming = await send(w.ben, open, `thank <@${w.ann.id}>`)
    const plain = await send(w.ben, open, 'nobody named')
    await db
      .update(messagingMessages)
      .set({ indexDueRev: null })
      .where(eq(messagingMessages.channelId, open))
    await deleted(w.ann)
    expect((await messageRow(naming.id))?.indexDueRev).toBeLessThan(0)
    expect((await messageRow(plain.id))?.indexDueRev).toBeNull()
  })
})

describe('the workspaces', () => {
  it('R1 leaves two workspaces, and touches nobody else in either', async () => {
    const [a, b] = [await workspace(), await workspace()]
    await linkUserToTenant(db, a.ann.id, b.tenantId, 'member')
    const there = await channel(b.tenantId, 'public', [b.ben])
    await join(b.tenantId, there, a.ann)
    const inB = sessionCookieHeader(await createTestSession(db, a.ann.id, b.tenantId))
    const said = await send({ ...a.ann, headers: inB }, there, 'from the other workspace')
    await deleted(a.ann, { deleteMessages: true })
    expect(await messageRow(said.id)).toMatchObject({ body: '' })
    for (const w of [a, b]) {
      expect(await roleOf(w.tenantId, a.ann)).toBeUndefined()
      expect(await roleOf(w.tenantId, w.ben)).toBe('member')
      expect(await tenantOf(w.tenantId)).toBeDefined()
    }
  })

  it('R1 deletes the workspace they are alone in, with its stored files, whoever was only invited', async () => {
    const env = makeEnv()
    const alone = await createTestTenant(db)
    const ann = await person(alone.id, 'owner')
    // A visiting platform admin is not a member of it.
    await person(alone.id, 'support', true)
    await db.insert(allTables(db).teamInvitations).values({
      tenantId: alone.id,
      email: `invited-${crypto.randomUUID()}@example.test`,
      tokenHash: crypto.randomUUID(),
      invitedByUserId: ann.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    const file = await ownFile(env, alone.id, ann, 'uploads')
    await deleted(ann, {}, env)
    expect(await tenantOf(alone.id)).toBeUndefined()
    await runQueuedJobs(env, db, 'tenant.purge')
    expect(isStored(env, file.key)).toBe(false)
  })

  it('R1 never deletes a workspace somebody joined since, and leaves it an owner', async () => {
    const env = makeEnv()
    const tenantId = (await createTestTenant(db)).id
    const ann = await person(tenantId, 'owner')
    expect((await preview(ann)).alone).toHaveLength(1)
    expect((await remove(ann, env)).status).toBe(202)
    const first = await person(tenantId, 'member')
    const admin = await person(tenantId, 'admin')
    const file = await ownFile(env, tenantId, ann, 'uploads')
    expect(await runJob(env)).toEqual(['ack'])
    expect(await account(ann)).toBeUndefined()
    expect(await tenantOf(tenantId)).toBeDefined()
    expect(await roleOf(tenantId, admin)).toBe('owner')
    expect(await roleOf(tenantId, first)).toBe('member')
    expect(await fileRow(file.id)).toMatchObject({ ownerUserId: admin.id })
  })

  it('R1 an owner cannot step down to leave only somebody deleting their account', async () => {
    const w = await workspace()
    const second = await person(w.tenantId, 'owner')
    expect((await remove(second, makeEnv())).status).toBe(202)
    const res = await call(w.owner, 'PATCH', `/api/members/${w.owner.id}`, { role: 'member' })
    expect(await refusal(res)).toMatchObject({ status: 409, code: 'last_owner' })
    // With another who stays, as ever.
    await person(w.tenantId, 'owner')
    const freed = await call(w.owner, 'PATCH', `/api/members/${w.owner.id}`, { role: 'member' })
    expect(freed.status).toBe(200)
  })

  it('R1 a deleted workspace leaves no stored files, though its purge could not be queued', async () => {
    const env = makeEnv()
    const alone = await createTestTenant(db)
    const ann = await person(alone.id, 'owner')
    const file = await ownFile(env, alone.id, ann, 'uploads')
    expect((await remove(ann, env)).status).toBe(202)
    const { queue } = stubs(env)
    const sendNow = queue.send.bind(queue)
    vi.spyOn(queue, 'send').mockImplementation(async (body, options) => {
      if ((body as { type: string }).type === 'tenant.purge') throw new Error('the queue is down')
      return sendNow(body, options)
    })
    expect(await runJob(env)).toEqual(['ack'])
    expect(await tenantOf(alone.id)).toBeUndefined()
    expect(isStored(env, file.key)).toBe(false)
    expect(await account(ann)).toBeUndefined()
  })

  it('R1 finishes in a workspace they were already out of', async () => {
    const w = await workspace()
    const env = makeEnv()
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const said = await send(w.ann, open, 'before I left')
    const sentId = await sendFile(w.ann, open, env)
    expect((await call(w.owner, 'DELETE', `/api/members/${w.ann.id}`)).status).toBe(204)
    const headers = sessionCookieHeader(await createTestSession(db, w.ann.id, null))
    await deleted({ ...w.ann, headers }, { deleteMessages: true }, env)
    expect(await messageRow(said.id)).toMatchObject({ body: '' })
    expect(await fileRow(sentId)).toBeUndefined()
  })
})

describe('run again', () => {
  it('R1 twice is once, and it leaves an account nobody asked to delete', async () => {
    const w = await workspace()
    const env = makeEnv()
    await deleted(w.ann, {}, env)
    const again = (userId: string) =>
      env.JOBS_QUEUE?.send({
        id: crypto.randomUUID(),
        type: DELETE_ACCOUNT_JOB,
        enqueuedAt: new Date().toISOString(),
        payload: { userId, deleteMessages: true },
      } as never)
    await again(w.ann.id)
    await again(w.ben.id)
    expect(await runJob(env)).toEqual(['ack', 'ack'])
    expect(await account(w.ben)).toBeDefined()
    expect(await roleOf(w.tenantId, w.ben)).toBe('member')
  })

  it('R1 stopped halfway, the hourly sweep finishes it, somebody having added them back', async () => {
    const w = await workspace()
    const env = makeEnv()
    const open = await channel(w.tenantId, 'public', [w.ann, w.ben])
    const said = await send(w.ann, open, 'mine')
    const photo = await ownFile(env, w.tenantId, w.ann, 'avatars')
    expect((await remove(w.ann, env, { deleteMessages: true })).status).toBe(202)
    const broken = vi
      .spyOn(stubs(env).files, 'delete')
      .mockRejectedValue(new Error('storage is down'))
    expect(await runJob(env)).toEqual(['retry'])
    expect(await account(w.ann)).toBeDefined()
    // The row that says where the bytes are is still there.
    expect(await fileRow(photo.id)).toBeDefined()
    expect(await messageRow(said.id)).toMatchObject({ body: '' })
    broken.mockRestore()

    const elsewhere = await workspace()
    await linkUserToTenant(db, w.ann.id, elsewhere.tenantId, 'member')
    const sweep = () =>
      runCron('16 * * * *', env, createExecutionContext(), {
        unit: 'messaging',
        tasks: ['messaging.finish-account-deletions'],
      })
    const queued = () =>
      stubs(env).queue.messages.filter(
        m => (m.body as { payload: { userId?: string } }).payload.userId === w.ann.id
      ).length
    stubs(env).queue.messages.length = 0
    await sweep()
    expect(queued()).toBe(0)
    await db
      .update(users)
      .set({ blockedAt: new Date(Date.now() - 2 * 60 * 60_000) })
      .where(eq(users.id, w.ann.id))
    await sweep()
    expect(queued()).toBe(1)
    expect(await runJob(env)).toContain('ack')
    expect(await account(w.ann)).toBeUndefined()
    expect(await fileRow(photo.id)).toBeUndefined()
    expect(isStored(env, photo.key)).toBe(false)
  })

  it('R1 signing up later with the same address makes a new, empty account', async () => {
    const w = await workspace()
    const email = (await account(w.ann))?.email as string
    const open = await channel(w.tenantId, 'public', [w.ann])
    await deleted(w.ann)
    const env = makeEnv({ SIGNUP_MODE: 'open' })
    const token = sessionIn(await followLink(email, env))
    expect(token).toBeTruthy()
    const [fresh] = await db.select().from(users).where(eq(users.email, email))
    expect(fresh?.id).not.toBe(w.ann.id)
    expect(fresh).toMatchObject({ blockedAt: null })
    const again = { headers: sessionCookieHeader(token as string) }
    const found = await preview(again)
    expect(found.leaves).toEqual([])
    expect(found.handOver).toEqual([])
    const inIt = await db
      .select()
      .from(messagingChannelMembers)
      .where(eq(messagingChannelMembers.channelId, open))
    expect(inIt).toEqual([])
  })
})

// ---- signing in with an emailed link --------------------------------------------------------------

async function followLink(email: string, env: Env): Promise<Response | null> {
  const outbox = new RecordingSendEmail()
  const mail = { ...env, EMAIL_SENDER: 'cloudflare', EMAIL: outbox } as Env
  await request('/auth/magic-link/request', { method: 'POST' }, { json: { email }, env: mail })
  const token = /token=([\w-]+)/.exec(outbox.sent.at(-1)?.text ?? '')?.[1]
  if (!token) return null
  return request(
    '/auth/magic-link/verify',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    },
    { env }
  )
}
const sessionIn = (res: Response | null) =>
  res?.headers
    .getSetCookie()
    .find(c => c.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.split(';')[0]
    ?.slice(SESSION_COOKIE_NAME.length + 1) || undefined

describe('removing a profile picture', () => {
  it('deletes every picture they uploaded, in each workspace, and no other file or person', async () => {
    const w = await workspace()
    const other = await workspace()
    await linkUserToTenant(db, w.ann.id, other.tenantId, 'member')
    const env = makeEnv()
    const mine = [
      await ownFile(env, w.tenantId, w.ann, 'avatars'),
      await ownFile(env, other.tenantId, w.ann, 'avatars'),
    ]
    const kept = [
      await ownFile(env, w.tenantId, w.ann, 'uploads'),
      await ownFile(env, w.tenantId, w.ben, 'avatars'),
    ]
    const avatarUrl = `/api/files/${mine[0]?.id}`
    await db.update(users).set({ avatarUrl }).where(eq(users.id, w.ann.id))
    const patch = (body: object) => call(w.ann, 'PATCH', '/api/me', body, env)
    expect((await patch({ name: 'Ann B' })).status).toBe(200)
    expect(isStored(env, mine[0]?.key)).toBe(true)
    expect((await patch({ avatarUrl: null })).status).toBe(200)
    expect(await account(w.ann)).toMatchObject({ avatarUrl: null })
    for (const file of mine) {
      expect(await fileRow(file.id)).toBeUndefined()
      expect(isStored(env, file.key)).toBe(false)
    }
    for (const file of kept) {
      expect(await fileRow(file.id)).toBeDefined()
      expect(isStored(env, file.key)).toBe(true)
    }
  })
})
