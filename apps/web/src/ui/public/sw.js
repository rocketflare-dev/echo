/*
 * Echo's service worker: shows the notifications the server pushes, and opens what one is about.
 * No fetch handler and no cache: it never stands between the app and the server.
 *
 * A browser that replaces a subscription (`pushsubscriptionchange`) is not handled here: the app
 * registers this browser again each time it opens (`messaging/ui/notifications/push.ts`).
 */

self.addEventListener('install', () => self.skipWaiting())

/** A path of this app and nothing else: one `/`, and still this origin once a browser has read it. */
function appPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/'
  // A browser drops tabs and newlines and reads `\\` as `/`, which would make `//elsewhere`.
  if ([...value].some(c => c < ' ' || c === '\\' || c === '\u007f')) return '/'
  return new URL(value, self.location.origin).origin === self.location.origin ? value : '/'
}

function payload(data) {
  try {
    const { title, body, tag, url } = data.json()
    if (typeof title === 'string' && typeof body === 'string') return { title, body, tag, url }
  } catch {
    // Unreadable: a push still has to show something.
  }
  return { title: 'Echo', body: 'New message' }
}

self.addEventListener('push', event => {
  const { title, body, tag, url } = payload(event.data)
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: typeof tag === 'string' ? tag : undefined,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: { url: appPath(url) },
    })
  )
})

/** The tab in front, or any of Echo's, is told where to go: it gets there without a reload. */
async function open(url) {
  const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const tab =
    tabs.find(t => t.focused) ?? tabs.find(t => t.visibilityState === 'visible') ?? tabs[0]
  if (!tab) return self.clients.openWindow(url)
  try {
    await tab.focus()
  } catch {
    return self.clients.openWindow(url)
  }
  tab.postMessage({ type: 'echo:open', url })
}

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(open(appPath(event.notification.data?.url)))
})
