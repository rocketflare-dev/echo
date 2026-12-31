/** Fling's webhooks as cards. The kind of change is the message's `type`. Pure. */
import type { CardTone, NewCard } from '@rocketflare/shared/cards/index'
import { excerpt, field, line, link, object, type ServiceCard, source, str, time } from './common'

/** An id as a `key` may hold it (`messageKeySchema`), and short enough that two make one. */
const id = (value: unknown) =>
  typeof value === 'string' && /^[\w.:~-]{1,80}$/.test(value) ? value : null

const card = (made: Partial<NewCard>): NewCard => ({ fields: [], actions: [], ...made })

const status = (label: string, tone: CardTone) => ({ label, tone })

/** A guest is never named: nobody has checked who they are. */
function who(actor: unknown): string {
  const { kind, name, email } = object(actor)
  return kind === 'guest' ? 'A guest' : line(name, 200) || line(email, 200)
}

/** A page of the site, from its path on it, which is never another address. */
function pageUrl(site: unknown, page: unknown): string | undefined {
  const root = link(site)
  if (!root) return
  const path = str(page, 500).split('/').filter(Boolean).map(encodeURIComponent).join('/')
  return link(`${root.replace(/\/+$/, '')}/${path}`)
}

interface Change {
  id: string
  asOf: string
  data: Record<string, unknown>
  /** The site, checked. */
  site: string
  siteUrl: unknown
  path: string
  page: unknown
  by: string
}

const about = ({ site, siteUrl }: Change) => source(site, siteUrl)
const inPath = ({ path }: Change) => field('Path', path, 'document')

function versionLive(change: Change): ServiceCard | null {
  const { data, site, path, by } = change
  const version = id(data.versionId)
  const rolledBack = data.cause === 'rollback'
  if (!version || !(rolledBack || data.cause === 'publish')) return null
  return {
    event: 'publishes',
    // A rollback goes back to a version that has a card already, and is news of its own.
    key: rolledBack ? `fling:rollback:${site}:${change.id}` : `fling:version:${site}:${version}`,
    makes: true,
    asOf: change.asOf,
    card: card({
      icon: 'deploy',
      ...about(change),
      title: rolledBack ? 'Earlier version restored' : 'New version',
      url: pageUrl(change.siteUrl, path),
      status: rolledBack ? status('Rolled back', 'warning') : status('Published', 'good'),
      fields: [...field('By', by, 'person'), ...inPath(change)],
    }),
  }
}

/** A thread is one card, made by its first comment; each reply is a card of its own. */
function commentCreated(change: Change): ServiceCard | null {
  const { data, site, by } = change
  const [comment, thread] = [id(data.commentId), id(data.threadId)]
  const text = excerpt(data.body)
  if (!comment || !thread || !text) return null
  const first = comment === thread
  return {
    event: 'comments',
    key: first ? `fling:thread:${site}:${thread}` : `fling:reply:${site}:${comment}`,
    makes: true,
    asOf: change.asOf,
    card: card({
      icon: 'comment',
      ...about(change),
      title: first ? 'Comment' : 'Reply to a comment',
      url: link(data.url),
      text,
      fields: [...field('By', by, 'person'), ...inPath(change)],
    }),
  }
}

/** An older Fling sends no words with it: the card's own stay. */
function commentResolved(change: Change): ServiceCard | null {
  const { data, site, by } = change
  const thread = id(data.commentId)
  if (!thread) return null
  const text = excerpt(data.body)
  return {
    event: 'comments',
    key: `fling:thread:${site}:${thread}`,
    makes: false,
    keeps: true,
    asOf: change.asOf,
    card: card({
      icon: 'check',
      ...about(change),
      title: 'Comment',
      url: link(data.url),
      status: status('Resolved', 'done'),
      ...(text && { text }),
      fields: [...field('Resolved by', by, 'person')],
    }),
  }
}

const SUGGESTIONS = {
  'suggestion.created': { status: status('Suggested', 'info'), by: 'By' },
  'suggestion.taken': { status: status('Taken in', 'done'), by: 'Taken in by' },
  'suggestion.rejected': { status: status('Rejected', 'bad'), by: 'Rejected by' },
  'suggestion.removed': { status: status('Dropped', 'neutral'), by: 'Dropped by' },
}

/** One card for each suggestion, changed as it is closed. */
function suggestion(type: keyof typeof SUGGESTIONS) {
  return (change: Change): ServiceCard | null => {
    const found = id(change.data.suggestionId)
    if (!found) return null
    const made = type === 'suggestion.created'
    return {
      event: 'suggestions',
      key: `fling:suggestion:${change.site}:${found}`,
      makes: made,
      keeps: !made,
      asOf: change.asOf,
      card: card({
        icon: 'draft',
        ...about(change),
        title: 'Suggested edit',
        url: pageUrl(change.siteUrl, change.page),
        status: SUGGESTIONS[type].status,
        fields: [
          ...field(SUGGESTIONS[type].by, change.by, 'person'),
          ...field('Before', change.data.before),
          ...field('After', change.data.after),
          ...(made ? inPath(change) : []),
        ],
      }),
    }
  }
}

/** The summary line alone, never the answers themselves. */
function response(change: Change): ServiceCard | null {
  const found = id(change.data.responseId)
  const text = excerpt(change.data.summary)
  if (!found) return null
  return {
    event: 'responses',
    key: `fling:response:${change.site}:${found}`,
    makes: true,
    asOf: change.asOf,
    card: card({
      icon: 'chart',
      ...about(change),
      title: 'Answer to a form',
      url: pageUrl(change.siteUrl, change.page),
      ...(text && { text }),
      fields: [...field('By', change.by, 'person'), ...inPath(change)],
    }),
  }
}

const READERS: Record<string, (change: Change) => ServiceCard | null> = {
  'version.live': versionLive,
  'comment.created': commentCreated,
  'comment.resolved': commentResolved,
  'suggestion.created': suggestion('suggestion.created'),
  'suggestion.taken': suggestion('suggestion.taken'),
  'suggestion.rejected': suggestion('suggestion.rejected'),
  'suggestion.removed': suggestion('suggestion.removed'),
  'response.created': response,
  'response.updated': response,
}

/** Null for a test, and for whatever else is not posted. */
export function readFling(payload: unknown): ServiceCard | null {
  const message = object(payload)
  const type = line(message.type, 40)
  const site = object(message.site)
  const name = line(site.name, 80)
  const [event, asOf] = [id(message.id), time(message.timestamp)]
  if (!Object.hasOwn(READERS, type) || !event || !asOf || !/^[a-z0-9-]{1,63}$/.test(name))
    return null
  return (
    READERS[type]?.({
      id: event,
      asOf,
      data: object(message.data),
      site: name,
      siteUrl: site.url,
      path: line(message.path, 200),
      page: message.page,
      by: who(message.actor),
    }) ?? null
  )
}
