/** Keeps this phone's notifications going while somebody is signed in, and ends them when nobody is. */
import { openLink, useLock, useMobile, useSession } from '@rocketflare/plugin-mobile/native'
import { useRootNavigationState } from 'expo-router'
import { useEffect } from 'react'
import { nextStep, openedOf } from './opened'
import { forget, hideWords, keepTapped, onTapped, signUp, takeTapped, usePhoneState } from './push'
import { usePhonePush } from './usePhonePush'

/** On the sign-in screen, which shows only when nobody is signed in: they signed out, or were. */
export function ForgetPush() {
  useEffect(() => {
    forget().catch(() => {})
  }, [])
  return null
}

export function PushKeeper() {
  const { api, config, offline } = useMobile()
  const { tenant, tenants, selectTenant } = useSession()
  const { on: locks } = useLock()
  const phone = usePhoneState()
  const { enabled } = usePhonePush()
  const ready = Boolean(useRootNavigationState()?.key)
  const on = phone?.on ?? false
  const token = phone?.token

  // Until it is known, no words.
  useEffect(() => hideWords(locks !== false), [locks])

  // Each opening, and in each workspace: Google may have changed the token, and the server forgets a phone
  // that has not been seen for as long as a session lasts.
  // biome-ignore lint/correctness/useExhaustiveDependencies(token): a new one is told to the server
  useEffect(() => {
    if (on && enabled && !offline) signUp(api).catch(() => {})
  }, [on, enabled, offline, api, token])

  useEffect(() => {
    if (!ready) return
    const follow = (url: string) => {
      const opened = openedOf(url)
      if (!opened) return
      const step = nextStep(opened, { tenantId: tenant?.id, tenantIds: tenants.map(t => t.id) })
      if (step === 'open') openLink(opened.path, config)
      if (step !== 'change') return
      keepTapped(url)
      // Its screens are new ones, and this one of them takes it up again. Without a connection it is let go.
      selectTenant(opened.tenantId).catch(() => takeTapped())
    }
    const tapped = takeTapped()
    if (tapped) follow(tapped)
    return onTapped(follow)
  }, [ready, tenant, tenants, selectTenant, config])
  return null
}
