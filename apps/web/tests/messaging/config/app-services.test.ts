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
    const sent = { pull_request: pullRequest, issues: issue, release, workflow_run: workflowRun }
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

  it('R10: a published release, and a failed run that a re-run turns to Passed', () => {
    expect(readGitHub('release', release)).toMatchObject({
      event: 'releases',
      key: 'github:release:17372790',
      card: { title: 'First release', icon: 'release', status: { label: 'Released' } },
    })
    const run = (conclusion: string) =>
      readGitHub('workflow_run', {
        ...workflowRun,
        workflow_run: { ...workflowRun.workflow_run, conclusion },
      })
    for (const failed of ['failure', 'timed_out', 'startup_failure'])
      expect(run(failed)).toMatchObject({ makes: true, card: { status: { tone: 'bad' } } })
    expect(run('failure')).toMatchObject({
      event: 'failed_checks',
      key: 'github:run:289782451',
      card: { title: 'CI #163' },
    })
    expect(run('success')).toMatchObject({ makes: false, card: { status: { label: 'Passed' } } })
    expect(run('cancelled')).toBeNull()
  })

  it('R10: a ping, another event and a wrong shape are nothing', () => {
    expect(readGitHub('ping', ping)).toBeNull()
    expect(readGitHub('constructor', pullRequest)).toBeNull()
    for (const payload of [undefined, null, 'x', [], {}, { action: 'opened', pull_request: 5 }])
      for (const event of ['pull_request', 'issues', 'release', 'workflow_run'])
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
