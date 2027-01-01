/**
 * Gantry in Echo (`@rocketflare/shared/gantry`): what is behind a link and what the buttons do, asked of a stand-in
 * Gantry with each person's own connection.
 */

import { allTables } from '@rocketflare/kit-sdk/db'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  json,
  linkUserToTenant,
  sessionCookieHeader,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { gantryDoneSchema, gantryLinksSchema } from '@rocketflare/shared/gantry/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gantryIntegration } from '@/gantry/server/integration'
import { conversation, type Person } from '../../messaging/api/conversation'
import {
  ADDRESS,
  connectGantry,
  gantryStandIn,
  ISSUE,
  NEW_TASK,
  PULL,
  question,
  REPOSITORY,
  Refusal,
  STOP,
  stop,
  TASK,
  task,
} from './stand-in'

const db = setupTestDatabase()
const { workspace, call } = conversation(db)
const gantry = gantryStandIn()

const env = () =>
  createTestEnv({
    FEATURES_ENABLED: 'integrations',
    OAUTH_ENCRYPTION_KEY: 'testkit-integrations-key-0123456789-abcdefghijklmnopqrstuvwxyz',
  })

beforeEach(() => {
  gantry.reset()
  vi.stubGlobal('fetch', gantry.vendor.fetch)
})
afterEach(() => vi.unstubAllGlobals())

const connect = async (...to: [tenantId: string, who: Person, access: string]) =>
  (await connectGantry(db, ...to)).connection

/** A workspace where Ann and Ben have each connected their own Gantry account; Cat has not. */
async function world() {
  const w = await workspace()
  await connect(w.tenantId, w.ann, 'tok-ann')
  await connect(w.tenantId, w.ben, 'tok-ben')
  return w
}

const post = (who: Person, route: string, body: object) =>
  call(who, 'POST', `/api/gantry/${route}`, body, env())
const behind = async (who: Person, ...urls: string[]) => {
  const res = await post(who, 'links', { urls })
  expect(res.status).toBe(200)
  return gantryLinksSchema.parse(await json(res)).things
}
const done = async (res: Response) => {
  expect(res.status).toBe(200)
  return gantryDoneSchema.parse(await json(res))
}
const refusal = async (res: Response) => {
  const { code, error } = await json<{ code: string; error: string }>(res)
  return { status: res.status, code, error }
}
const answer = (more: object = {}) => ({
  url: TASK,
  stopId: STOP,
  answer: { decision: 'answer', answers: [{ questionId: 'email', text: 'Billing' }] },
  ...more,
})
const PRESSES: [string, object][] = [
  ['answer', answer()],
  ['note', { url: TASK, text: 'Use tabs' }],
  ['end', { url: TASK }],
  ['again', { url: TASK }],
  ['work', { url: ISSUE }],
  ['triage', { url: ISSUE }],
  ['upgrade', { url: REPOSITORY, version: '1.28.1' }],
]

describe('what is behind a link to Gantry', () => {
  it('reads a task, an issue and a repository at once, in order, and no other link', async () => {
    const { ann } = await world()
    const found = await behind(
      ann,
      REPOSITORY,
      `${TASK}?step=2#log`,
      'https://elsewhere.example.com/tasks/3f0c5f2e-8f5e-4a55-9d3a-0c9d4f2b7a11',
      `${ADDRESS}/settings`,
      ISSUE
    )
    expect(found).toEqual([
      expect.objectContaining({ kind: 'repository', title: 'Acme Shop', upgradeTo: '1.28.1' }),
      expect.objectContaining({ kind: 'task', url: TASK, state: 'waiting', canEnd: true }),
      null,
      null,
      expect.objectContaining({
        kind: 'issue',
        work: 'fix',
        canTriage: true,
        cost: { easy: 0.6, hard: 2.1, difficulty: 'easy', asksBefore: 10 },
      }),
    ])
    expect(gantry.calls.map(({ tool, args }) => [tool, args])).toEqual(
      expect.arrayContaining([
        ['gantry_get_task', { task: TASK }],
        // GitHub is not asked for a text that is not shown.
        ['gantry_get_issue', { issue: ISSUE, withText: false }],
        ['gantry_get_repository', { repository: REPOSITORY }],
      ])
    )
    expect(gantry.calls).toHaveLength(3)
  })

  it('shows two readers what Gantry tells each, asked with their own sign-in', async () => {
    const { ann, ben } = await world()
    gantry.now.answers.gantry_get_task = ({ token }) =>
      token === 'tok-ann'
        ? task()
        : task({
            stop: stop({ canAnswer: false, decisions: [], whyNot: 'An admin can answer this.' }),
            ...{ canSendNote: false, canEnd: false },
          })
    const [hers] = await behind(ann, TASK)
    const [theirs] = await behind(ben, TASK)
    expect(hers).toMatchObject({ stop: { decisions: ['answer', 'end'], questions: [question] } })
    expect(theirs).toMatchObject({
      stop: { decisions: [], whyNot: 'An admin can answer this.' },
      canEnd: false,
    })
    expect(gantry.calls.map(one => one.token)).toEqual(['tok-ann', 'tok-ben'])
  })

  it.each<[string, object, object]>([
    [
      'more money, by how much',
      task({
        stop: stop({
          kind: 'approval',
          title: 'The spending limit is reached',
          detail:
            'This task has used $10.02 of its $10.00, while checking.\n\nApprove for $10.00 more. Asking for changes gives that too.',
          questions: [],
          decisions: ['approve', 'changes', 'end'],
        }),
      }),
      { stop: { spendsMore: true, moreMoney: '$10.00', decisions: ['approve', 'changes', 'end'] } },
    ],
    [
      'the same words under another title as no money',
      task({ stop: stop({ detail: 'Approve for $99.00 more.' }) }),
      { stop: { spendsMore: false, moreMoney: null } },
    ],
    [
      'more money where its sum is said in other words',
      task({
        stop: stop({
          kind: 'approval',
          title: 'The spending limit is reached',
          detail: 'It may go on for another ten dollars.',
          questions: [],
          decisions: ['approve', 'changes', 'end'],
        }),
      }),
      { stop: { spendsMore: true, moreMoney: null, decisions: ['approve', 'changes', 'end'] } },
    ],
    [
      'a tool call as read in Gantry',
      task({ stop: stop({ detail: null, questions: [], canAnswer: false, decisions: [] }) }),
      { stop: { inGantry: true, decisions: [] } },
    ],
    [
      'an ended task, with why',
      task({ state: 'failed', stateText: 'Failed', stop: null, problem: 'No access' }),
      { state: 'ended', problem: 'No access', stop: null },
    ],
    [
      'a task that is done, with its pull request',
      task({ state: 'done', stop: null, pullRequestUrl: PULL }),
      { state: 'done', pullRequestUrl: PULL },
    ],
  ])('tells %s', async (_, answers, expected) => {
    const { ann } = await world()
    gantry.now.answers.gantry_get_task = answers
    expect((await behind(ann, TASK))[0]).toMatchObject(expected)
  })

  it('takes what a later Gantry says as not said, and offers nothing it did not understand', async () => {
    const { ann } = await world()
    const read = async (answers: object) => {
      gantry.now.answers.gantry_get_task = answers
      return (await behind(ann, TASK))[0]
    }
    expect(
      await read(
        task({ state: 'dreaming', stop: null, costUsd: 'much', pullRequestUrl: 'javascript:1' })
      )
    ).toMatchObject({ state: 'other', costUsd: null, pullRequestUrl: null })
    expect(
      await read(task({ stop: stop({ questions: [{ id: 1 }] }), canEnd: 'maybe' }))
    ).toMatchObject({ stop: { inGantry: true, decisions: [] }, canEnd: false })
    expect(await read(task({ stop: stop({ decisions: ['vote', 'end'] }) }))).toMatchObject({
      stop: { inGantry: true, decisions: [] },
    })
    // Not even a title: the link stays a link, beside one that was read.
    gantry.now.answers.gantry_get_task = { hello: 'there' }
    expect(await behind(ann, TASK, ISSUE)).toEqual([
      null,
      expect.objectContaining({ kind: 'issue' }),
    ])
  })

  it('says nothing of what Gantry refuses them, or while it is away', async () => {
    const { ann } = await world()
    gantry.now.answers.gantry_get_task = new Refusal('not_found', 'Task not found')
    expect(await behind(ann, TASK)).toEqual([null])
    gantry.now.down = true
    expect(await refusal(await post(ann, 'links', { urls: [TASK] }))).toMatchObject({
      status: 502,
      code: 'gantry_unavailable',
    })
  })
})

describe('what the buttons do', () => {
  it('each does its one thing in Gantry, as the person who pressed', async () => {
    const { ben } = await world()
    const begun = { task: { url: NEW_TASK } }
    Object.assign(gantry.now.answers, {
      gantry_start_again: begun,
      gantry_start_upgrade: begun,
      gantry_start_issue_work: { task: null, message: 'Gantry looks first' },
    })
    const said: (string | null)[] = []
    for (const [route, body] of PRESSES)
      said.push((await done(await post(ben, route, body))).taskUrl)
    expect(said).toEqual([null, null, null, NEW_TASK, null, null, NEW_TASK])
    const { answers, decision } = answer().answer
    expect(gantry.calls).toEqual(
      [
        ['gantry_answer', { task: TASK, stopId: STOP, decision, answers }],
        ['gantry_send_note', { task: TASK, text: 'Use tabs' }],
        ['gantry_end_task', { task: TASK }],
        ['gantry_start_again', { task: TASK }],
        ['gantry_start_issue_work', { issue: ISSUE }],
        ['gantry_triage_issue', { issue: ISSUE }],
        ['gantry_start_upgrade', { repository: REPOSITORY, version: '1.28.1' }],
      ].map(([tool, args]) => ({ tool, args, token: 'tok-ben' }))
    )
  })

  it('says who was first', async () => {
    const { ann } = await world()
    gantry.now.answers.gantry_answer = new Refusal('STOP_ANSWERED', 'Somebody has already answered')
    gantry.now.answers.gantry_get_task = task({
      answered: [{ by: 'Zoe' }, { by: 'Ben, through Echo' }],
    })
    expect(await refusal(await post(ann, 'answer', answer()))).toEqual({
      status: 409,
      code: 'gantry_refused',
      error: 'Already answered by Ben, through Echo',
    })
    gantry.now.answers.gantry_get_task = new Refusal('not_found')
    expect((await refusal(await post(ann, 'answer', answer()))).error).toBe(
      'Somebody else answered first'
    )
  })

  it.each<[string, Refusal | Response, { status: number; code: string; error: RegExp }]>([
    [
      'in Gantry’s words where it has some for a person',
      new Refusal('TASK_ACTIVE', 'A task is already working on this repository'),
      { status: 409, code: 'gantry_refused', error: /^A task is already working/ },
    ],
    [
      'that an admin can, to somebody who may not any more',
      new Refusal('forbidden', 'cannot manage Fleet'),
      { status: 409, code: 'gantry_refused', error: /An admin there can/ },
    ],
    [
      'never in the words of another code',
      new Refusal('invalid_arguments', 'answers[0].text: Billing'),
      { status: 409, code: 'gantry_refused', error: /^Gantry did not take this$/ },
    ],
    [
      'that the connection may only read',
      new Response(null, { status: 403 }),
      { status: 403, code: 'gantry_read_only', error: /may only read/ },
    ],
  ])('a refusal says %s', async (_, answers, expected) => {
    const { ann } = await world()
    gantry.now.answers.gantry_start_again = () =>
      answers instanceof Response ? answers.clone() : answers
    const { error, ...rest } = await refusal(await post(ann, 'again', { url: TASK }))
    expect(rest).toEqual({ status: expected.status, code: expected.code })
    expect(error).toMatch(expected.error)
  })

  it('says so when Gantry lets apps only read', async () => {
    const { ann } = await world()
    gantry.now.tools = ['gantry_get_task']
    expect(await refusal(await post(ann, 'end', { url: TASK }))).toMatchObject({
      code: 'gantry_refused',
      error: expect.stringContaining('does not let apps do this'),
    })
    expect(gantry.calls).toEqual([])
  })

  it('calls nothing for a link out of this Gantry, or an answer with no words', async () => {
    const { ann } = await world()
    for (const url of [`${ADDRESS}/settings`, 'https://evil.example.com/tasks/1'])
      expect((await post(ann, 'end', { url })).status).toBe(400)
    const silent = { answer: { decision: 'changes', note: '  ' } }
    expect((await post(ann, 'answer', answer(silent))).status).toBe(400)
    expect(gantry.calls).toEqual([])
  })
})

describe('whose connection it is', () => {
  it('needs each person to connect once, and never uses another’s', async () => {
    const w = await workspace()
    const me = async (who: Person) =>
      json(await call(who, 'GET', '/api/gantry/me', undefined, env()))
    expect(await me(w.cat)).toEqual({ state: 'off', address: null })
    const { id } = await connect(w.tenantId, w.ann, 'tok-ann')
    expect(await me(w.cat)).toEqual({ state: 'not_connected', address: ADDRESS })
    expect(await me(w.ann)).toEqual({ state: 'connected', address: ADDRESS })
    for (const [route, body] of [['links', { urls: [TASK] }] as const, ...PRESSES])
      expect(await refusal(await post(w.cat, route, body)), route).toMatchObject({
        status: 409,
        code: 'gantry_not_connected',
      })
    expect(gantry.vendor.calls).toEqual([])
    const { integrationConnections } = allTables(db)
    await db
      .update(integrationConnections)
      .set({ state: 'needs_reconnect' })
      .where(eq(integrationConnections.id, id))
    expect(await me(w.ann)).toMatchObject({ state: 'reconnect' })
  })

  it('finds nothing wrong with a Gantry that lets apps only read', async () => {
    const w = await workspace()
    const { id } = await connect(w.tenantId, w.ann, 'tok-ann')
    const check = async (tools: string[]) => {
      gantry.now.tools = tools
      const path = `/api/integrations/connections/${id}/test`
      return json(await call(w.ann, 'POST', path, undefined, env()))
    }
    const reading = (gantryIntegration.mcp?.tools ?? []).filter(t => t.reads).map(t => t.name)
    expect(reading).toHaveLength(11)
    expect(await check(reading)).toMatchObject({ state: 'healthy', problem: null })
    expect(await check(reading.filter(name => name !== 'gantry_get_task'))).toMatchObject({
      state: 'error',
      problem: { message: 'Gantry no longer offers gantry_get_task.' },
    })
  })

  it('keeps two workspaces apart', async () => {
    await world()
    const other = await workspace()
    for (const [route, body] of [['links', { urls: [TASK] }] as const, ...PRESSES])
      expect((await post(other.ann, route, body)).status, route).toBe(409)
    expect(gantry.vendor.calls).toEqual([])
    // With a Gantry of their own, a link into the first is no page of theirs.
    await connectGantry(
      db,
      other.tenantId,
      other.ann,
      'tok-other',
      'https://gantry.other.example.com'
    )
    expect(await behind(other.ann, TASK)).toEqual([null])
    expect((await post(other.ann, 'end', { url: TASK })).status).toBe(400)
    expect(gantry.vendor.calls).toEqual([])
  })

  it('refuses a guest every route, and anyone signed out', async () => {
    const { tenantId } = await world()
    const user = await createTestUser(db)
    await linkUserToTenant(db, user.id, tenantId, GUEST_ROLE as 'member')
    const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
    const guest = { id: user.id, name: user.name, headers }
    await connect(tenantId, guest, 'tok-gus')
    for (const [route, body] of [['links', { urls: [TASK] }] as const, ...PRESSES]) {
      expect((await post(guest, route, body)).status, route).toBe(403)
      expect((await post({ ...guest, headers: {} }, route, body)).status, route).toBe(401)
    }
    expect((await call(guest, 'GET', '/api/gantry/me', undefined, env())).status).toBe(403)
    expect(gantry.vendor.calls).toEqual([])
  })

  it('ends the access at Gantry too when a person disconnects', async () => {
    const w = await workspace()
    const { id } = await connect(w.tenantId, w.ann, 'tok-ann')
    const path = `/api/integrations/connections/${id}/disconnect`
    expect((await call(w.ann, 'POST', path, undefined, env())).status).toBeLessThan(300)
    const told = gantry.vendor.calls.filter(one => one.url.pathname === '/oauth/revoke')
    expect(told.map(one => one.body)).toEqual(['token=tok-ann'])
  })
})

describe('what an assistant may do with it', () => {
  it('reads without asking, and asks before every change, with a warning at Always allow', () => {
    const { tools } = gantryIntegration.mcp ?? { tools: [] }
    const changing = tools.filter(tool => tool.approval === 'ask')
    expect(changing.map(tool => tool.name).sort()).toEqual([
      ...['gantry_answer', 'gantry_end_task', 'gantry_send_note', 'gantry_start_again'],
      ...['gantry_start_issue_work', 'gantry_start_upgrade', 'gantry_triage_issue'],
    ])
    expect(changing.every(tool => tool.alwaysAllowWarning?.includes('without asking'))).toBe(true)
    expect(tools.filter(tool => !changing.includes(tool)).every(tool => tool.reads)).toBe(true)
  })
})
