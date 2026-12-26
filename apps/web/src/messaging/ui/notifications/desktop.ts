/**
 * The desktop app has no browser push. When the live connection says that a conversation which
 * notifies this person changed, its window asks the server what to show, and passes it on. The app
 * itself shows nothing while its window is in front. In a browser all of this does nothing.
 */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { SHELL_AGENT, SHELL_KEY } from '@rocketflare/plugin-desktop/contracts'
import type { Channel, ChannelListResponse } from '@rocketflare/shared/channels/index'
import {
  MESSAGING_MENTIONS_ENTITY,
  messagingChangesEntity,
} from '@rocketflare/shared/messaging/index'
import {
  type PushPayload,
  RECENT_CHANNELS_MAX,
  recentNotificationsSchema,
} from '@rocketflare/shared/notifications/index'
import type { QueryClient } from '@tanstack/react-query'
import { channelKeys } from '../query-keys'

/** As long as a push waits, so that what is read at once on another device stays quiet. */
const WAIT_MS = 4000
/** How long a change is remembered: a mention is told apart from the message it is in. */
const REMEMBERED_MS = 15_000
/** More than this at once is one notification that says how many. */
const MOST = 3
const CHANGES = messagingChangesEntity('')

interface Shell {
  kind?: string
  post(text: string): void
}

/** The desktop app around this page, or null: a browser, or the phone app. */
function desktopShell(): Shell | null {
  const shell = (window as unknown as Record<string, Shell | undefined>)[SHELL_KEY]
  return navigator.userAgent.includes(`${SHELL_AGENT}/`) && shell?.kind === 'desktop' ? shell : null
}
export const inDesktopApp = () => desktopShell() !== null

export function tellDesktop(call: string, args: object) {
  desktopShell()?.post(JSON.stringify({ v: 1, id: crypto.randomUUID(), call, args }))
}

/** Channel id to when it last changed. */
const changed = new Map<string, number>()
const shown = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined

function held(queryClient: QueryClient, id: string): Channel | undefined {
  const listed = queryClient.getQueryData<ChannelListResponse>(channelKeys.list())
  // The conversation with Echo is in no list.
  return (
    listed?.items.find(channel => channel.id === id) ??
    queryClient.getQueryData<Channel | null>(channelKeys.detail(id)) ??
    undefined
  )
}

function show(items: PushPayload[]) {
  const fresh = items.filter(item => !shown.has(item.tag))
  for (const { tag } of fresh) shown.add(tag)
  if (fresh.length > MOST) {
    tellDesktop('notify', { id: 'many', title: `${fresh.length} new messages`, path: '/' })
    return
  }
  for (const { tag, title, body, url } of fresh)
    tellDesktop('notify', { id: tag, title, body, path: url })
}

async function ask(queryClient: QueryClient) {
  timer = undefined
  const since = Date.now() - REMEMBERED_MS
  const ids = [...changed]
    .filter(([id, at]) => {
      const channel = held(queryClient, id)
      return at >= since && channel?.isMember && channel.notify !== 'muted'
    })
    .sort(([, a], [, b]) => b - a)
    .slice(0, RECENT_CHANNELS_MAX)
    .map(([id]) => id)
  changed.clear()
  if (!ids.length) return
  const { items } = await api.get(`/api/messaging/notifications/recent?channels=${ids.join(',')}`, {
    schema: recentNotificationsSchema,
    showErrorToast: false,
  })
  show(items)
}

/** A `realtime.handlers` entry, and the first: it only listens, so it never answers `true`. */
export function noteForDesktop(
  event: { type: string; payload?: unknown },
  { queryClient }: { queryClient: QueryClient }
): boolean {
  if (event.type !== 'entity.changed' || !inDesktopApp()) return false
  const entity = (event.payload as { entity?: unknown } | undefined)?.entity
  if (typeof entity !== 'string') return false
  let asks = entity === MESSAGING_MENTIONS_ENTITY
  if (entity.startsWith(CHANGES)) {
    const id = entity.slice(CHANGES.length)
    changed.set(id, Date.now())
    const channel = held(queryClient, id)
    asks = channel?.notify === 'all' || (channel?.kind === 'dm' && channel.notify !== 'muted')
  }
  // The next message brings another chance, so a failed request is let go.
  if (asks && timer === undefined)
    timer = setTimeout(() => void ask(queryClient).catch(() => {}), WAIT_MS)
  return false
}
