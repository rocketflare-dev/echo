/**
 * Mounted once by `App.tsx`, under the extension `app.root`, on every page: keeps this browser's subscription with who is signed
 * in, and goes where a clicked notification says.
 */
import { isSameOriginPath } from '@rocketflare/kit-contracts/identity/auth'
import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { dropDevice, renewDevice } from './push'

export function NotificationsKeeper() {
  const { status, error, user, tenant } = useAuth()
  const navigate = useNavigate()
  // A failed session request is not a sign-out.
  const nobody = status === 'unauthenticated' && !error
  const userId = user?.id
  // A device is registered in one workspace, so switching registers it in the next.
  const tenantId = tenant?.id

  useEffect(() => {
    if (nobody) void dropDevice().catch(() => {})
  }, [nobody])

  useEffect(() => {
    // Silent: the person did not ask for anything, and the next visit tries again.
    if (userId && tenantId) void renewDevice(userId).catch(() => {})
  }, [userId, tenantId])

  useEffect(() => {
    const worker = navigator.serviceWorker
    if (!worker) return
    const open = ({ data }: MessageEvent) => {
      if (data?.type === 'echo:open' && typeof data.url === 'string' && isSameOriginPath(data.url))
        navigate(data.url)
    }
    worker.addEventListener('message', open)
    worker.startMessages?.()
    return () => worker.removeEventListener('message', open)
  }, [navigate])

  return null
}
