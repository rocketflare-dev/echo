/** GitHub's webhooks as cards. `event` is its `X-GitHub-Event` header. Pure. */
import type { CardTone, NewCard } from '@rocketflare/shared/cards/index'
import { excerpt, field, line, link, object, type ServiceCard, source, time, title } from './common'

const id = (value: unknown) => (Number.isSafeInteger(value) ? String(value) : null)

const status = (label: string, tone: CardTone) => ({ label, tone })

const card = (made: Partial<NewCard>): NewCard => ({ fields: [], actions: [], ...made })

/** What makes a card where there is none; `edited` only changes one. */
const PULL_ACTIONS = new Set([
  'opened',
  'reopened',
  'ready_for_review',
  'closed',
  'converted_to_draft',
  'edited',
])
const ISSUE_ACTIONS = new Set(['opened', 'closed', 'reopened', 'edited'])

const repository = (payload: unknown) => {
  const repo = object(object(payload).repository)
  return { name: line(repo.full_name, 200), url: repo.html_url }
}

function pullRequest(payload: unknown): ServiceCard | null {
  const action = line(object(payload).action, 40)
  const pr = object(object(payload).pull_request)
  const repo = repository(payload)
  const [n, number, asOf] = [id(pr.id), id(pr.number), time(pr.updated_at)]
  const name = title(pr.title)
  if (!PULL_ACTIONS.has(action) || !n || !number || !asOf || !name) return null
  const merged = pr.merged === true
  const branch = [object(pr.head).ref, object(pr.base).ref].map(ref => line(ref, 200))
  const text = excerpt(pr.body)
  return {
    event: 'pull_requests',
    key: `github:pr:${n}`,
    makes: action !== 'edited',
    asOf,
    final: 'Merged',
    card: card({
      icon: merged
        ? 'merge'
        : pr.draft === true && pr.state !== 'closed'
          ? 'draft'
          : 'pull-request',
      ...source(repo.name, repo.url),
      title: title(`#${number} ${name}`),
      url: link(pr.html_url),
      status: merged
        ? status('Merged', 'done')
        : pr.state === 'closed'
          ? status('Closed', 'bad')
          : pr.draft === true
            ? status('Draft', 'neutral')
            : status('Open', 'good'),
      ...(text && { text }),
      fields: [
        ...field('Author', object(pr.user).login, 'person'),
        ...field('Branch', branch.every(Boolean) ? branch.join(' → ') : '', 'branch'),
      ],
    }),
  }
}

function issue(payload: unknown): ServiceCard | null {
  const action = line(object(payload).action, 40)
  const found = object(object(payload).issue)
  const repo = repository(payload)
  const [n, number, asOf] = [id(found.id), id(found.number), time(found.updated_at)]
  const name = title(found.title)
  if (!ISSUE_ACTIONS.has(action) || !n || !number || !asOf || !name) return null
  const reason = found.state_reason
  const text = excerpt(found.body)
  return {
    event: 'issues',
    key: `github:issue:${n}`,
    makes: action !== 'edited',
    asOf,
    card: card({
      icon: found.state === 'closed' ? 'check' : 'issue',
      ...source(repo.name, repo.url),
      title: title(`#${number} ${name}`),
      url: link(found.html_url),
      status:
        found.state !== 'closed'
          ? status('Open', 'good')
          : reason === 'not_planned' || reason === 'duplicate'
            ? status('Not planned', 'neutral')
            : status('Closed', 'done'),
      ...(text && { text }),
      fields: [...field('Author', object(found.user).login, 'person')],
    }),
  }
}

function release(payload: unknown): ServiceCard | null {
  const found = object(object(payload).release)
  const repo = repository(payload)
  const [n, asOf] = [id(found.id), time(found.published_at)]
  const tag = line(found.tag_name, 100)
  if (object(payload).action !== 'published' || !n || !asOf || !tag) return null
  const text = excerpt(found.body)
  return {
    event: 'releases',
    key: `github:release:${n}`,
    makes: true,
    asOf,
    card: card({
      icon: 'release',
      ...source(repo.name, repo.url),
      title: title(found.name) || tag,
      url: link(found.html_url),
      status:
        found.prerelease === true ? status('Pre-release', 'warning') : status('Released', 'info'),
      ...(text && { text }),
      fields: [
        ...field('Tag', tag, 'tag'),
        ...field('Author', object(found.author).login, 'person'),
      ],
    }),
  }
}

const FAILURES: Record<string, string> = {
  failure: 'Failed',
  timed_out: 'Timed out',
  startup_failure: 'Did not start',
}

/** A run that passes changes the card of its failure, and never makes one. */
function workflowRun(payload: unknown): ServiceCard | null {
  const run = object(object(payload).workflow_run)
  const repo = repository(payload)
  const [n, number, asOf] = [id(run.id), id(run.run_number), time(run.updated_at)]
  const name =
    line(run.name, 150) ||
    line(object(object(payload).workflow).name, 150) ||
    line(run.display_title, 150)
  const conclusion = line(run.conclusion, 40)
  const failed = Object.hasOwn(FAILURES, conclusion) ? FAILURES[conclusion] : undefined
  if (object(payload).action !== 'completed' || !n || !number || !asOf || !name) return null
  if (!failed && conclusion !== 'success') return null
  return {
    event: 'failed_checks',
    key: `github:run:${n}`,
    makes: !!failed,
    asOf,
    card: card({
      icon: 'build',
      ...source(repo.name, repo.url),
      title: title(`${name} #${number}`),
      url: link(run.html_url),
      status: failed ? status(failed, 'bad') : status('Passed', 'good'),
      fields: [
        ...field('Branch', run.head_branch, 'branch'),
        ...field(
          'Commit',
          line(String(object(run.head_commit).message ?? '').split('\n')[0], 200),
          'commit'
        ),
        ...field('Started by', object(run.actor).login, 'person'),
      ],
    }),
  }
}

const READERS: Record<string, (payload: unknown) => ServiceCard | null> = {
  pull_request: pullRequest,
  issues: issue,
  release,
  workflow_run: workflowRun,
}

/** Null for a `ping`, and for whatever else is not posted. */
export const readGitHub = (event: string, payload: unknown): ServiceCard | null =>
  Object.hasOwn(READERS, event) ? (READERS[event]?.(payload) ?? null) : null
