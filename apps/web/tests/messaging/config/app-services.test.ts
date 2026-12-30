/** What a service's webhook becomes (`server/apps/services`): pure. The samples are beside this file. */
import { postSchema } from '@rocketflare/shared/apps/index'
import { APP_SERVICES } from '@rocketflare/shared/apps/services'
import { newCardSchema } from '@rocketflare/shared/cards/index'
import { cardBody, keptCard } from '@rocketflare/shared/cards/text'
import { parseMessage } from '@rocketflare/shared/messages/format'
import { describe, expect, it } from 'vitest'
import { readGitHub } from '@/messaging/server/apps/services/github'
import { readLinear } from '@/messaging/server/apps/services/linear'
import {
  deploymentStatus,
  issue,
  linearIssue,
  linearProjectUpdate,
  ping,
  pullRequest,
  release,
  workflowRun,
} from './app-services.samples'

const pr = (action: string, change: object = {}) =>
  readGitHub('pull_request', {
    ...pullRequest,
    action,
    pull_request: { ...pullRequest.pull_request, ...change },
  })

const REPOSITORY = {
  name: 'Codertocat/Hello-World',
  url: 'https://github.com/Codertocat/Hello-World',
}

describe('R10: GitHub', () => {
  it('R10: every card, and its text on a phone, starts with the repository', () => {
    const sent = {
      pull_request: pullRequest,
      issues: issue,
      release,
      workflow_run: workflowRun,
      deployment_status: deploymentStatus,
    }
    for (const [event, payload] of Object.entries(sent)) {
      const read = readGitHub(event, payload)
      expect(read?.card.source, event).toEqual(REPOSITORY)
      const body = cardBody(keptCard(newCardSchema.parse(read?.card), {}))
      expect(body.indexOf('Hello-World'), event).toBeLessThan(25)
    }
  })

  it('R10: a pull request is one card with its status, repository, author and branch', () => {
    expect(pr('opened')).toMatchObject({
      event: 'pull_requests',
      key: 'github:pr:279147437',
      makes: true,
      card: {
        source: REPOSITORY,
        title: '#2 Update the README with new information.',
        url: 'https://github.com/Codertocat/Hello-World/pull/2',
        status: { label: 'Open', tone: 'good' },
        fields: [
          { name: 'Author', value: 'Codertocat' },
          { name: 'Branch', value: 'changes → master' },
        ],
      },
    })
    const label = (action: string, change: object) => pr(action, change)?.card.status?.label
    expect(label('converted_to_draft', { draft: true })).toBe('Draft')
    expect(label('closed', { state: 'closed' })).toBe('Closed')
    expect(label('closed', { state: 'closed', merged: true })).toBe('Merged')
    expect(pr('edited')?.makes).toBe(false)
    expect(pr('synchronize')).toBeNull()
  })

  it('R10: an issue is Open, Closed or Not planned', () => {
    const read = (state: string, state_reason: string | null) =>
      readGitHub('issues', { ...issue, issue: { ...issue.issue, state, state_reason } })
    expect(read('open', null)?.key).toBe('github:issue:444500041')
    expect(read('open', null)?.card.status?.label).toBe('Open')
    expect(read('closed', 'completed')?.card.status?.label).toBe('Closed')
    expect(read('closed', 'not_planned')?.card.status?.label).toBe('Not planned')
    expect(readGitHub('issues', { ...issue, action: 'labeled' })).toBeNull()
  })

  it('R10: a published release', () => {
    expect(readGitHub('release', release)).toMatchObject({
      event: 'releases',
      key: 'github:release:17372790',
      card: { title: 'First release', icon: 'release', status: { label: 'Released' } },
    })
  })

  const run = (conclusion: string | null, change: object = {}, action = 'completed', all = false) =>
    readGitHub(
      'workflow_run',
      {
        ...workflowRun,
        action,
        workflow_run: { ...workflowRun.workflow_run, conclusion, ...change },
      },
      all ? ['failed_checks', 'all_checks'] : ['failed_checks']
    )

  it('a failure is a card for its workflow and branch, and a pass of any later run ends it', () => {
    for (const failed of ['failure', 'timed_out', 'startup_failure'])
      expect(run(failed)).toMatchObject({ makes: true, card: { status: { tone: 'bad' } } })
    const broke = run('failure')
    expect(broke).toMatchObject({ event: 'failed_checks', card: { title: 'CI #163' } })
    const fixed = run('success', { id: 5, run_number: 164 })
    expect(fixed).toMatchObject({
      key: broke?.key,
      makes: false,
      ends: 'Fixed',
      card: { title: 'CI #164', status: { label: 'Fixed', tone: 'good' } },
    })
    // By the run and never by when it ended: an old run may end last.
    const old = run('success', { run_number: 99, updated_at: '2030-01-01T00:00:00Z' })
    expect((old?.asOf ?? '') < (broke?.asOf ?? '')).toBe(true)
    for (const other of [{ head_branch: 'x' }, { workflow_id: 7 }, { head_repository: { id: 7 } }])
      expect(run('failure', other)?.key).not.toBe(broke?.key)
    for (const head_branch of ['über/ein zwei', 'é'.repeat(240), null])
      expect(
        postSchema.safeParse({ key: run('failure', { head_branch })?.key, text: 'x' }).success
      ).toBe(true)
    expect(run('cancelled')).toBeNull()
    expect(run(null, {}, 'in_progress')).toBeNull()
  })

  it('of all runs, each is a card from its start to its end', () => {
    const label = (conclusion: string | null, action?: string) =>
      run(conclusion, {}, action, true)?.card.status?.label
    expect(label(null, 'requested')).toBe('Queued')
    expect(label(null, 'in_progress')).toBe('Running')
    expect(['success', 'failure', 'cancelled'].map(one => label(one))).toEqual([
      'Passed',
      'Failed',
      'Cancelled',
    ])
    expect(run('success', {}, 'completed', true)).toMatchObject({
      event: 'all_checks',
      key: 'github:run:289782451',
      makes: true,
    })
  })

  it('a deploy is one card with its repository, environment, commit, who started it and how long it took', () => {
    const deploy = (state: string, change: object = {}, deployment: object = {}) =>
      readGitHub('deployment_status', {
        ...deploymentStatus,
        deployment_status: { ...deploymentStatus.deployment_status, state, ...change },
        deployment: { ...deploymentStatus.deployment, ...deployment },
      })
    expect(deploy('in_progress')).toMatchObject({
      event: 'deployments',
      key: 'github:deployment:145988746',
      makes: true,
      card: {
        icon: 'deploy',
        source: REPOSITORY,
        title: 'Deploy to github-pages',
        url: deploymentStatus.deployment_status.log_url,
        status: { label: 'Deploying', tone: 'info' },
        fields: [
          { name: 'Version', value: 'master' },
          {
            name: 'Commit',
            value: 'f95f852',
            url: `${REPOSITORY.url}/commit/f95f852bd8fca8fcc58a9a2d6c842781e32a215e`,
          },
          { name: 'Started by', value: 'Codertocat' },
        ],
      },
    })
    const done = deploy('success', {
      created_at: '2022-01-03T01:31:20Z',
      environment_url: 'https://example.com',
    })?.card
    expect(done?.status).toEqual({ label: 'Deployed', tone: 'good' })
    expect(done?.fields?.at(-1)).toMatchObject({ name: 'Took', value: '3 min' })
    expect(done?.actions).toEqual([{ label: 'Open', url: 'https://example.com' }])
    for (const state of ['failure', 'error'])
      expect(deploy(state)?.card.status).toEqual({ label: 'Failed', tone: 'bad' })
    expect(deploy('waiting')?.card.status?.label).toBe('Waiting')
    // An older deploy that a newer one took the place of.
    expect(deploy('inactive')).toBeNull()
    const icon = (ref: string) => deploy('success', {}, { ref })?.card.fields?.[0]?.icon
    expect(['main', '0.28.0', 'cli-v0.9.0'].map(icon)).toEqual(['branch', 'tag', 'tag'])
    // Of a commit alone, there is no version to name.
    const { sha } = deploymentStatus.deployment
    expect(deploy('success', {}, { ref: sha })?.card.fields?.[0]?.name).toBe('Commit')
  })

  it('R10: a ping, another event and a wrong shape are nothing', () => {
    expect(readGitHub('ping', ping)).toBeNull()
    expect(readGitHub('constructor', pullRequest)).toBeNull()
    for (const payload of [undefined, null, 'x', [], {}, { action: 'opened', pull_request: 5 }])
      for (const event of [
        'pull_request',
        'issues',
        'release',
        'workflow_run',
        'deployment_status',
      ])
        expect(readGitHub(event, payload)).toBeNull()
    expect(pr('opened', { id: 'all' })).toBeNull()
  })

  it('R10: whatever its words, they are cut and shown as words, with no http link', () => {
    const found = pr('opened', {
      title: `<@channel>\u0000 ${'t'.repeat(900)}`,
      html_url: 'http://github.com/x',
      body: `<!-- template -->\n# Head **bold** <@ann@example.com> [x](http://evil.test)\n${'word '.repeat(2000)}\nthree\nfour\nfive`,
    })
    const post = postSchema.parse({ key: found?.key, card: found?.card })
    expect(post.card?.url).toBeUndefined()
    const text = post.card?.text ?? ''
    expect(text.length).toBeLessThan(700)
    expect(text.split('\n').length).toBeLessThanOrEqual(3)
    expect(text).not.toContain('<@')
    expect(text).not.toContain('template')
    expect(text).not.toContain('http://')
    for (const block of parseMessage(text)) {
      expect(block.kind).toBe('line')
      if (block.kind === 'line')
        for (const part of block.content)
          expect(part.kind === 'text' && !part.marks.length && !part.named).toBe(true)
    }
    expect(cardBody({ ...post.card, fields: [], actions: [] })).not.toContain('<@')
  })
})

describe('R10: Linear', () => {
  const read = (change: object, data: object = {}) =>
    readLinear({ ...linearIssue, ...change, data: { ...linearIssue.data, ...data } })

  it('R10: an issue is one card with its state, assignee, team and priority', () => {
    expect(read({})).toMatchObject({
      event: 'issues',
      key: 'linear:issue:2174add1-f7c8-44e3-bbf3-2d60b5ea8bc9',
      makes: true,
      card: {
        source: { name: 'Engineering' },
        title: 'ENG-12 Sign-in loops on Safari',
        status: { label: 'Todo', tone: 'neutral' },
        fields: [
          { name: 'Assignee', value: 'Ada' },
          { name: 'Priority', value: 'High' },
        ],
      },
    })
    const tone = (type: string) => read({}, { state: { name: 'S', type } })?.card.status?.tone
    expect([tone('started'), tone('completed'), tone('canceled')]).toEqual([
      'info',
      'done',
      'neutral',
    ])
  })

  it('R10: only a new issue, a new state or a new assignee makes a card', () => {
    const update = (updatedFrom: object) => read({ action: 'update', updatedFrom })?.makes
    expect(update({ description: 'x', updatedAt: 'y' })).toBe(false)
    expect(update({ stateId: 's0' })).toBe(true)
    expect(update({ assigneeId: null })).toBe(true)
    expect(read({ action: 'remove' })).toMatchObject({
      makes: false,
      card: { status: { label: 'Removed' } },
    })
  })

  it('R10: a project update is a card with its health', () => {
    expect(readLinear(linearProjectUpdate)).toMatchObject({
      event: 'project_updates',
      key: 'linear:project-update:9d3f0b52-2a4e-4a8f-8f0e-6a5a3f1c7b20',
      makes: true,
      card: {
        source: { name: 'Mobile' },
        title: 'Project update',
        status: { label: 'At risk', tone: 'warning' },
      },
    })
    expect(readLinear({ ...linearProjectUpdate, action: 'update' })?.makes).toBe(false)
  })

  it('R10: another kind and a wrong shape are nothing, and each event is one of the service’s', () => {
    for (const payload of [undefined, {}, { type: 'Comment', action: 'create' }])
      expect(readLinear(payload)).toBeNull()
    expect(read({}, { id: 'a b' })).toBeNull()
    const events = APP_SERVICES.linear.events.map(one => one.id)
    expect(events).toContain(readLinear(linearIssue)?.event)
    expect(events).toContain(readLinear(linearProjectUpdate)?.event)
  })
})
