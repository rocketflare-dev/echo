/** The number on the desktop app's icon: unread mentions, and direct messages with something unread. */
import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import type { Channel } from '@rocketflare/shared/channels/index'
import { isUnread } from '@rocketflare/shared/channels/unread'
import { useEffect, useState } from 'react'
import { MESSAGING_GUARD } from '..'
import { useChannelList } from '../channels/hooks/useChannels'
import { inDesktopApp, tellDesktop } from './desktop'

export const waiting = (channels: Channel[]) =>
  channels.reduce(
    (sum, channel) =>
      sum + (channel.unreadMentions || (channel.kind === 'dm' && isUnread(channel) ? 1 : 0)),
    0
  )

export function DesktopBadge() {
  const [inApp] = useState(inDesktopApp)
  const { tenant } = useAuth()
  const canAccess = useNavGuard()
  if (!inApp) return null
  return tenant && canAccess(MESSAGING_GUARD) ? <Count /> : <Tell count={0} />
}

function Count() {
  const { data } = useChannelList()
  return data ? <Tell count={waiting(data.items)} /> : null
}

function Tell({ count }: { count: number }) {
  useEffect(() => tellDesktop('badge', { count }), [count])
  return null
}
