/** A service's own webhooks, pasted with an app's key (`@rocketflare/shared/apps`). */
import {
  createTestEnv,
  json,
  request,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { appKeySchema } from '@rocketflare/shared/apps/index'
import { asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { messagingMessages } from '@/messaging/db/schema'
import {
  deploymentStatus,
  linearIssue,
  linearProjectUpdate,
  ping,
  pullRequest,
  release,
  workflowRun,
} from '../config/app-services.samples'
import { conversation } from './conversation'

const db = setupTestDatabase()
const t = conversation(db)
const HOOKS = '/api/hooks/messaging/apps'

async function makeApp(service: 'github' | 'linear' | undefined, events?: string[]) {
  const { tenantId, owner, ann } = await t.workspace()
  const first = await t.channel(tenantId, 'public', [ann], owner)
  const second = await t.channel(tenantId, 'public', [ann], owner)
  const res = await t.call(owner, 'POST', '/api/messaging/apps', {
    name: 'Bot',
    channelIds: [first, second],
    service,
    events,
  })
  expect(res.status).toBe(201)
  return { ...appKeySchema.parse(await json(res)), first, second, owner }
}

const send = async (path: string, body: string, headers: Record<string, string> = {}) => {
  const res = await request(
    `${HOOKS}${path}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body },
    { env: createTestEnv() }
  )
  return [res.status, await res.text()] as const
}

const github = (key: string, event: string, payload: unknown) =>
  send(`/github?key=${key}`, JSON.stringify(payload), { 'X-GitHub-Event': event })

const linear = (key: string, payload: unknown) =>
  send(`/linear?key=${key}`, JSON.stringify(payload))

const rows = (channelId: string) =>
  db
    .select()
    .from(messagingMessages)
    .where(eq(messagingMessages.channelId, channelId))
    .orderBy(asc(messagingMessages.seq))

const pr = (action: string, updated_at: string, change: object = {}) => ({
  ...pullRequest,
  action,
  pull_request: { ...pullRequest.pull_request, updated_at, ...change },
})

const statusOf = (row: { card: unknown } | undefined) =>
  (row?.card as { status?: { label: string } } | undefined)?.status?.label

describe('R10: ready-made apps', () => {
  it('R10: a pull request is one message in each channel, changed as it moves, and once when sent twice', async () => {
    const app = await makeApp('github')
    const opened = pr('opened', '2026-01-01T10:00:00Z')
    expect(await github(app.key, 'pull_request', opened)).toEqual([200, 'ok'])
    await github(app.key, 'pull_request', opened)
    const [made] = await rows(app.first)
    expect(statusOf(made)).toBe('Open')

    const merged = pr('closed', '2026-01-01T11:00:00Z', { state: 'closed', merged: true })
    await github(app.key, 'pull_request', merged)
    const after = await rows(app.first)
    expect(after).toHaveLength(1)
    expect(statusOf(after[0])).toBe('Merged')
    expect(after[0]?.body).toContain('Merged')
    expect(after[0]?.rev).toBeGreaterThan(made?.rev ?? 0)
    const second = await rows(app.second)
    expect(second.map(statusOf)).toEqual(['Merged'])
    // When GitHub last changed it is kept with the card, and shown to nobody.
    expect(after[0]?.card).toHaveProperty('asOf')
    const read = await t.call(
      app.owner,
      'GET',
      `/api/messaging/channels/${app.first}/messages?limit=5`
    )
    const { items } = await json<{ items: { card?: object }[] }>(read)
    expect(items[0]?.card).toHaveProperty('status')
    expect(items[0]?.card).not.toHaveProperty('asOf')

    // Late, and of the same second: neither takes Merged back.
    await github(app.key, 'pull_request', opened)
    await github(app.key, 'pull_request', pr('edited', '2026-01-01T11:00:00Z'))
    const late = await rows(app.first)
    expect(statusOf(late[0])).toBe('Merged')
    expect(late[0]?.rev).toBe(after[0]?.rev)
  })

  it('R10: a late delivery stays late after one that changed nothing', async () => {
    const app = await makeApp('github')
    await github(app.key, 'pull_request', pr('opened', '2026-01-01T10:00:00Z'))
    const [made] = await rows(app.first)
    await github(app.key, 'pull_request', pr('edited', '2026-01-01T12:00:00Z'))
    await github(app.key, 'pull_request', pr('edited', '2026-01-01T11:00:00Z', { title: 'Old' }))
    const [now] = await rows(app.first)
    expect(now?.rev).toBe(made?.rev)
    expect(now?.body).toBe(made?.body)
  })

  it('R10: an edit of something never posted posts nothing', async () => {
    const app = await makeApp('github')
    expect(await github(app.key, 'pull_request', pr('edited', '2026-01-01T10:00:00Z'))).toEqual([
      200,
      'ok',
    ])
    expect(await rows(app.first)).toHaveLength(0)
  })

  const run = (conclusion: string | null, run_number: number, change: object = {}) => ({
    ...workflowRun,
    workflow_run: {
      ...workflowRun.workflow_run,
      id: run_number,
      run_number,
      conclusion,
      ...change,
    },
  })
  const titleOf = (row: { card: unknown }) => (row.card as { title: string }).title

  it('R10: posts what was chosen alone, and a pass by itself is no message', async () => {
    const plain = await makeApp('github')
    expect(await github(plain.key, 'workflow_run', workflowRun)).toEqual([200, 'ok'])
    expect(await rows(plain.first)).toHaveLength(0)

    const app = await makeApp('github', ['failed_checks'])
    await github(app.key, 'release', release)
    await github(app.key, 'workflow_run', run('success', 1))
    expect(await rows(app.first)).toHaveLength(0)
  })

  it('one message for each time a branch breaks: moved on by failures, ended by a pass, and new when it breaks again', async () => {
    const app = await makeApp('github', ['failed_checks'])
    const sent = async (...args: Parameters<typeof run>) => {
      await github(app.key, 'workflow_run', run(...args))
      return (await rows(app.first)).map(row => `${titleOf(row)} ${statusOf(row)}`)
    }
    expect(await sent('failure', 33)).toEqual(['CI #33 Failed'])
    expect(await sent('failure', 34)).toEqual(['CI #34 Failed'])
    // Neither another branch's pass nor an older run's ends it.
    expect(await sent('success', 35, { head_branch: 'other' })).toEqual(['CI #34 Failed'])
    expect(await sent('success', 32)).toEqual(['CI #34 Failed'])
    expect(await sent('success', 36)).toEqual(['CI #36 Fixed'])
    // Later passes leave it, and a late failure does not come back.
    expect(await sent('success', 38)).toEqual(['CI #36 Fixed'])
    expect(await sent('failure', 37)).toEqual(['CI #36 Fixed'])
    expect(await sent('failure', 39)).toEqual(['CI #36 Fixed', 'CI #39 Failed'])
    expect(await sent('success', 39, { run_attempt: 2 })).toEqual(['CI #36 Fixed', 'CI #39 Fixed'])
    expect(await rows(app.second)).toHaveLength(2)
  })

  it('of all runs, each is one message, with the failures chosen too', async () => {
    const app = await makeApp('github', ['failed_checks', 'all_checks'])
    const start = { ...run(null, 7), action: 'in_progress' }
    await github(app.key, 'workflow_run', start)
    expect((await rows(app.first)).map(statusOf)).toEqual(['Running'])
    await github(app.key, 'workflow_run', run('failure', 7))
    await github(app.key, 'workflow_run', start)
    await github(app.key, 'workflow_run', run('success', 8))
    expect((await rows(app.first)).map(statusOf)).toEqual(['Failed', 'Passed'])
  })

  it('a deploy is one message that ends as GitHub ended it, whatever order the same second arrives in', async () => {
    const app = await makeApp('github', ['deployments'])
    const deploy = (state: string, step: number, id = 1) => ({
      ...deploymentStatus,
      deployment_status: { ...deploymentStatus.deployment_status, state, id: step },
      deployment: { ...deploymentStatus.deployment, id },
    })
    await github(app.key, 'deployment_status', deploy('queued', 98))
    await github(app.key, 'deployment_status', deploy('failure', 100))
    await github(app.key, 'deployment_status', deploy('in_progress', 99))
    expect((await rows(app.first)).map(statusOf)).toEqual(['Failed'])
    await github(app.key, 'deployment_status', deploy('success', 101, 2))
    expect((await rows(app.first)).map(statusOf)).toEqual(['Failed', 'Deployed'])

    const plain = await makeApp('github')
    await github(plain.key, 'deployment_status', deploy('success', 102))
    expect(await rows(plain.first)).toHaveLength(0)
  })

  it('R10: takes GitHub’s form body, and answers 200 to a ping and to what it cannot read', async () => {
    const app = await makeApp('github')
    expect(await github(app.key, 'ping', ping)).toEqual([200, 'ok'])
    expect(await github(app.key, 'pull_request', { action: 'opened' })).toEqual([200, 'ok'])
    expect(await send(`/github?key=${app.key}`, '{broken')).toEqual([200, 'ok'])
    expect(await rows(app.first)).toHaveLength(0)
    const form = `payload=${encodeURIComponent(JSON.stringify(release))}`
    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-GitHub-Event': 'release',
    }
    expect(await send(`/github?key=${app.key}`, form, headers)).toEqual([200, 'ok'])
    expect(await rows(app.first)).toHaveLength(1)
  })

  it('R10: a Linear issue keeps one card, made by a new state and not by an edit', async () => {
    const app = await makeApp('linear')
    const update = (updatedFrom: object, updatedAt: string, data: object) => ({
      ...linearIssue,
      action: 'update',
      updatedFrom,
      data: { ...linearIssue.data, updatedAt, ...data },
    })
    const started = { state: { name: 'In progress', type: 'started' } }
    await linear(app.key, update({ title: 'x' }, '2026-03-01T11:00:00Z', { title: 'Renamed' }))
    expect(await rows(app.first)).toHaveLength(0)
    await linear(app.key, update({ stateId: 's1' }, '2026-03-01T12:00:00Z', started))
    await linear(app.key, linearIssue)
    const after = await rows(app.first)
    expect(after.map(statusOf)).toEqual(['In progress'])
    await linear(app.key, {
      ...linearIssue,
      action: 'remove',
      createdAt: '2026-03-01T13:00:00Z',
    })
    expect((await rows(app.first)).map(statusOf)).toEqual(['Removed'])
    await linear(app.key, linearProjectUpdate)
    expect((await rows(app.first)).map(statusOf)).toEqual(['Removed', 'At risk'])
  })

  it('R10: the same 404 for a wrong key, another service’s app and an app of none', async () => {
    const gh = await makeApp('github')
    const none = await makeApp(undefined)
    const refusal = [404, 'no_service']
    expect(await github(`echoapp_${'a'.repeat(43)}`, 'release', release)).toEqual(refusal)
    expect(await github(none.key, 'release', release)).toEqual(refusal)
    expect(await linear(gh.key, linearIssue)).toEqual(refusal)
    expect(await rows(gh.first)).toHaveLength(0)
  })

  it('R10: a service app’s key still posts the Slack way and through the API', async () => {
    const app = await makeApp('github')
    expect(await send(`/slack?key=${app.key}`, '{"text":"hi"}')).toEqual([200, 'ok'])
    const [status] = await send('/v1/messages', `{"text":"yo","channel":"${app.first}"}`, {
      Authorization: `Bearer ${app.key}`,
    })
    expect(status).toBe(201)
    expect(await rows(app.first)).toHaveLength(2)
  })
})
