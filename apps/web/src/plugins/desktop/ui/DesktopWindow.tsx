/**
 * In the desktop app, tells it of new notifications of the kit's own, and opens the page a click on
 * one asks for. Its title bar takes the menu's colour. Nothing in a browser. Messages, and the
 * number on the icon, are `messaging`'s (`messaging/ui/notifications/desktop.ts`).
 */
import { listNotificationsRoute } from '@rocketflare/kit-contracts/routes/notifications'
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { OPEN_EVENT } from '@rocketflare/plugin-desktop/contracts'
import {
  createReporter,
  desktopShell,
  followMenuColor,
  type NotificationLinks,
} from '@rocketflare/plugin-desktop/ui/page'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'

/**
 * The page a click opens, for a unit's own notification types: what its UI half says in
 * `notificationLinks`. A type not here opens the list of notifications.
 */
const LINKS: NotificationLinks = {
  // 'orders.approved': data => `/orders/${data.orderId}`,
}

export default function DesktopWindow() {
  const [shell] = useState(() => desktopShell())
  return shell ? <Report shell={shell} /> : null
}

function Report({ shell }: { shell: NonNullable<ReturnType<typeof desktopShell>> }) {
  const [reporter] = useState(() => createReporter(shell, { links: LINKS }))
  const navigate = useNavigate()
  const { data: unread } = useQuery({
    // Under the root the live connection refreshes.
    queryKey: ['notifications', 'desktop'],
    queryFn: () =>
      api.get(`${listNotificationsRoute.path}?unreadOnly=true&pageSize=20`, {
        schema: listNotificationsRoute.response,
      }),
    meta: { refetchOnSocketOpen: true },
  })

  useEffect(() => followMenuColor(shell), [shell])

  useEffect(() => {
    if (!unread) return
    reporter.unread(unread.items)
  }, [reporter, unread])

  useEffect(() => {
    const open = (event: Event) => {
      event.preventDefault()
      navigate(String((event as CustomEvent).detail))
    }
    window.addEventListener(OPEN_EVENT, open)
    return () => window.removeEventListener(OPEN_EVENT, open)
  }, [navigate])

  return null
}
