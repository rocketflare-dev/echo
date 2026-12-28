/** A guest has a few pages of their own. Any other address, typed or followed, goes home. */
import type { ReactNode } from 'react'
import { matchPath, Navigate, useLocation } from 'react-router'
import { useIsGuest } from '@/ui/useIsGuest'

const GUEST_PAGES = [
  '/',
  '/home',
  '/channels',
  '/channels/:channelId',
  // Sends them to the channel itself (`messaging/ui/channels/ChannelsPage`).
  '/channels/:channelId/settings',
  '/mentions',
  '/profile',
  '/notifications',
  '/notification-settings',
]

export function GuestGate({ children }: { children: ReactNode }) {
  const guest = useIsGuest()
  const { pathname } = useLocation()
  if (guest && !GUEST_PAGES.some(path => matchPath(path, pathname)))
    return <Navigate to="/" replace />
  return children
}
