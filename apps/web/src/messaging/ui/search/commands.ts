/**
 * The palette's commands for messaging, declared under `extensions['global-search.commands']`.
 * Mentions, Threads and Channels need none: they are nav items, so the palette's "Go to" has them.
 * Plain data: this ships in the main bundle.
 */
import type { NavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'

export const messagingCommands = (guard: NavGuard) => [
  {
    id: `${MESSAGING_ID}:browse-channels`,
    label: 'Browse channels',
    to: '/channels?view=browse',
    keywords: ['join', 'find', 'public'],
    guard,
  },
  {
    id: `${MESSAGING_ID}:create-channel`,
    label: 'Create channel',
    to: '/channels?view=new',
    keywords: ['new', 'add', 'private'],
    guard,
  },
  {
    id: `${MESSAGING_ID}:new-direct-message`,
    label: 'New direct message',
    to: '/channels?view=dm',
    keywords: ['dm', 'chat', 'write', 'person'],
    guard,
  },
]
