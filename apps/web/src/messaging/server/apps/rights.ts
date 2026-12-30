/** Who may add an app to a channel (`@rocketflare/shared/apps`). Taking one out, and changing one, start from the same rule. */
import { isGuestRole } from '@rocketflare/shared/guests/index'
import type { MessagingChannelRow } from '../../db/schema'
import { openToMembers } from '../community/open'

export const runsWorkspace = (role: string) => role === 'owner' || role === 'admin'

export interface AppsIn {
  channel: Pick<MessagingChannelRow, 'kind' | 'isCommunity' | 'createdByUserId'>
  inIt: boolean
  role: string
  userId: string
  /** `removersOf` of a private channel: who manages its settings. */
  remover: string | undefined
}

export function mayAddApps({ channel, inIt, role, userId, remover }: AppsIn): boolean {
  if (channel.kind === 'dm' || isGuestRole(role)) return false
  if (openToMembers(channel))
    return runsWorkspace(role) || (channel.isCommunity && channel.createdByUserId === userId)
  return inIt && (runsWorkspace(role) || remover === userId)
}
