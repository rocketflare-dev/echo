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

const CONCLUSIONS: Record<string, [string, CardTone]> = {
  success: ['Passed', 'good'],
  cancelled: ['Cancelled', 'neutral'],
  skipped: ['Skipped', 'neutral'],
  neutral: ['Finished', 'neutral'],
  stale: ['Stale', 'neutral'],
  action_required: ['Waiting', 'warning'],
  ...Object.fromEntries(Object.entries(FAILURES).map(([id, label]) => [id, [label, 'bad']])),
}
const UNDER_WAY: Record<string, [string, CardTone]> = {
  requested: ['Queued', 'neutral'],
  in_progress: ['Running', 'info'],
}
const FIXED = 'Fixed'

/** A branch's name as a `key` may hold it (`messageKeySchema`): the start and the end of a long one. */
function branchKey(name: unknown): string {
  const said = encodeURIComponent(line(name, 300))
  return said.length <= 150 ? said : `${said.slice(0, 70)}~${said.slice(-79)}`
}
const padded = (n: string) => n.padStart(16, '0')

/**
 * With `all`, one card for each run. Else one for each time a workflow breaks on a branch: later failures move it on,
 * and the next pass, which is most often another run, ends it as Fixed. A pass never makes one.
 */
function workflowRun(payload: unknown, all: boolean): ServiceCard | null {
  const action = line(object(payload).action, 40)
  const run = object(object(payload).workflow_run)
  const repo = repository(payload)
  const [n, number, at] = [id(run.id), id(run.run_number), time(run.updated_at)]
  const name =
    line(run.name, 150) ||
    line(object(object(payload).workflow).name, 150) ||
    line(run.display_title, 150)
  if (!n || !number || !at || !name) return null
  const conclusion = line(run.conclusion, 40)
  const failed = Object.hasOwn(FAILURES, conclusion)
  const [states, state] = action === 'completed' ? [CONCLUSIONS, conclusion] : [UNDER_WAY, action]
  const said = Object.hasOwn(states, state) ? states[state] : undefined
  if (!said) return null
  const attempt = id(run.run_attempt) ?? '1'
  const made = (label: string, tone: CardTone) =>
    card({
      icon: 'build',
      ...source(repo.name, repo.url),
      title: title(`${name} #${number}`),
      url: link(run.html_url),
      status: status(label, tone),
      fields: [
        ...field('Branch', run.head_branch, 'branch'),
        ...field(
          'Commit',
          line(String(object(run.head_commit).message ?? '').split('\n')[0], 200),
          'commit'
        ),
        ...field('Started by', object(run.actor).login, 'person'),
      ],
    })
  if (all) {
    // GitHub's times are whole seconds, and a quick run starts and ends within one.
    const step = { requested: 0, in_progress: 1 }[action] ?? 2
    return {
      event: 'all_checks',
      key: `github:run:${n}`,
      makes: true,
      asOf: `${padded(attempt)}#${step}#${at}`,
      card: made(...said),
    }
  }
  const workflow = id(run.workflow_id)
  if (!workflow || action !== 'completed' || !(failed || conclusion === 'success')) return null
  // A fork's branch may have the name of one of ours.
  const from = id(object(run.head_repository).id) ?? '0'
  return {
    event: 'failed_checks',
    key: `github:checks:${workflow}:${from}:${branchKey(run.head_branch)}`,
    makes: failed,
    // The newest run says how the branch is, not the one that ended last.
    asOf: `${padded(number)}#${padded(attempt)}#${at}`,
    ends: FIXED,
    card: failed ? made(...said) : made(FIXED, 'good'),
  }
}

const DEPLOY_STATES: Record<string, [string, CardTone]> = {
  queued: ['Queued', 'neutral'],
  pending: ['Queued', 'neutral'],
  // Somebody must approve it in GitHub.
  waiting: ['Waiting', 'warning'],
  in_progress: ['Deploying', 'info'],
  success: ['Deployed', 'good'],
  failure: ['Failed', 'bad'],
  error: ['Failed', 'bad'],
}
const DEPLOY_ENDS = new Set(['success', 'failure', 'error'])

/** GitHub does not say whether a deploy's `ref` is a tag. */
const VERSION = /(^|v|-)\d+\.\d+\.\d+/

/** How long from one time to another, as a person says it; '' where it cannot be told. */
function took(from: string | null, to: string): string {
  const seconds = from ? Math.round((Date.parse(to) - Date.parse(from)) / 1000) : -1
  if (seconds < 0) return ''
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.round(seconds / 60)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/** One card for each deployment. A new deploy of the same environment is another. */
function deploymentStatus(payload: unknown): ServiceCard | null {
  const now = object(object(payload).deployment_status)
  const deploy = object(object(payload).deployment)
  const run = object(object(payload).workflow_run)
  const repo = repository(payload)
  const [n, step, at] = [id(deploy.id), id(now.id), time(now.created_at)]
  const state = line(now.state, 40)
  const said = Object.hasOwn(DEPLOY_STATES, state) ? DEPLOY_STATES[state] : undefined
  const environment = line(now.environment, 150) || line(deploy.environment, 150)
  if (object(payload).action !== 'created' || !n || !step || !at || !said || !environment)
    return null
  const sha = line(deploy.sha, 64)
  const ref = line(deploy.ref, 200)
  const site = link(now.environment_url)
  const text = excerpt(now.description)
  return {
    event: 'deployments',
    key: `github:deployment:${n}`,
    makes: true,
    // GitHub's times are whole seconds, and two states often share one. Its ids only grow.
    asOf: `${at}#${padded(step)}`,
    card: card({
      icon: 'deploy',
      ...source(repo.name, repo.url),
      title: title(`Deploy to ${environment}`),
      url: link(now.log_url) ?? link(now.target_url) ?? link(`${repo.url}/deployments`),
      status: status(...said),
      ...(text && { text }),
      fields: [
        ...(ref === sha
          ? []
          : field('Version', ref, run.event === 'release' || VERSION.test(ref) ? 'tag' : 'branch')),
        ...field('Commit', sha.slice(0, 7), 'commit', `${repo.url}/commit/${sha}`),
        ...field(
          'Started by',
          object(run.triggering_actor).login ?? object(deploy.creator).login,
          'person'
        ),
        ...field('Took', DEPLOY_ENDS.has(state) ? took(time(deploy.created_at), at) : '', 'clock'),
      ],
      ...(site && state === 'success' && { actions: [{ label: 'Open', url: site }] }),
    }),
  }
}

const READERS: Record<string, (payload: unknown, chosen: readonly string[]) => ServiceCard | null> =
  {
    pull_request: pullRequest,
    issues: issue,
    release,
    workflow_run: (payload, chosen) => workflowRun(payload, chosen.includes('all_checks')),
    deployment_status: deploymentStatus,
  }

/** Null for a `ping`, and for whatever else is not posted. `chosen`: the ids of the events its app posts. */
export const readGitHub = (
  event: string,
  payload: unknown,
  chosen: readonly string[] = []
): ServiceCard | null =>
  Object.hasOwn(READERS, event) ? (READERS[event]?.(payload, chosen) ?? null) : null
