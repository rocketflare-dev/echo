/** Linear's webhooks as cards. The kind of thing is the payload's `type`. Pure. */
import type { CardTone, NewCard } from '@rocketflare/shared/cards/index'
import { excerpt, field, line, link, object, type ServiceCard, source, time, title } from './common'

const uuid = (value: unknown) =>
  typeof value === 'string' && /^[\da-f-]{8,64}$/i.test(value) ? value : null

const card = (made: Partial<NewCard>): NewCard => ({ fields: [], actions: [], ...made })

const ACTIONS = new Set(['create', 'update', 'remove'])

/** By the state's type; `triage`, `backlog`, `unstarted`, `canceled` and the rest say nothing. */
const STATE_TONES: Record<string, CardTone> = { started: 'info', completed: 'done' }

function issue(payload: unknown): ServiceCard | null {
  const { action, data, updatedFrom, createdAt, url } = object(payload)
  const found = object(data)
  const removed = action === 'remove'
  // A removal is later than the last change the issue itself tells of.
  const [n, asOf] = [uuid(found.id), time(removed ? createdAt : found.updatedAt)]
  const name = title(found.title)
  if (!n || !asOf || !name) return null
  const state = object(found.state)
  const type = line(state.type, 40)
  const stateName = line(state.name, 40)
  const changed = object(updatedFrom)
  const priority = typeof found.priority === 'number' && found.priority > 0
  const text = removed ? undefined : excerpt(found.description)
  return {
    event: 'issues',
    key: `linear:issue:${n}`,
    makes: action === 'create' || (!removed && ('stateId' in changed || 'assigneeId' in changed)),
    asOf,
    card: card({
      icon: type === 'completed' ? 'check' : 'issue',
      ...source(object(found.team).name),
      title: title(`${line(found.identifier, 40)} ${name}`),
      url: link(found.url) ?? link(url),
      ...(removed
        ? { status: { label: 'Removed', tone: 'neutral' as const } }
        : stateName && {
            status: {
              label: stateName,
              tone: (Object.hasOwn(STATE_TONES, type) && STATE_TONES[type]) || 'neutral',
            },
          }),
      ...(text && { text }),
      fields: [
        ...field('Assignee', object(found.assignee).name, 'person'),
        ...field('Priority', priority ? found.priorityLabel : '', 'priority'),
      ],
    }),
  }
}

const HEALTH: Record<string, { label: string; tone: CardTone }> = {
  onTrack: { label: 'On track', tone: 'good' },
  atRisk: { label: 'At risk', tone: 'warning' },
  offTrack: { label: 'Off track', tone: 'bad' },
}

function projectUpdate(payload: unknown): ServiceCard | null {
  const { action, data, createdAt, url } = object(payload)
  const found = object(data)
  const project = object(found.project)
  const removed = action === 'remove'
  const [n, asOf] = [uuid(found.id), time(removed ? createdAt : found.updatedAt)]
  const name = title(project.name)
  if (!n || !asOf || !name) return null
  const health = line(found.health, 40)
  const status = removed
    ? { label: 'Removed', tone: 'neutral' as const }
    : Object.hasOwn(HEALTH, health)
      ? HEALTH[health]
      : undefined
  const text = removed ? undefined : excerpt(found.body)
  return {
    event: 'project_updates',
    key: `linear:project-update:${n}`,
    makes: action === 'create',
    asOf,
    card: card({
      icon: 'project',
      ...source(name, project.url),
      title: 'Project update',
      url: link(found.url) ?? link(url),
      ...(status && { status }),
      ...(text && { text }),
      fields: [...field('By', object(found.user).name, 'person')],
    }),
  }
}

export function readLinear(payload: unknown): ServiceCard | null {
  const { type, action } = object(payload)
  if (typeof action !== 'string' || !ACTIONS.has(action)) return null
  if (type === 'Issue') return issue(payload)
  return type === 'ProjectUpdate' ? projectUpdate(payload) : null
}
