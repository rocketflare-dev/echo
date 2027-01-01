/** Whether notifications can be had here, and turning them on and off. */
import { messageOf, useMobile, useMutation, useQuery } from '@rocketflare/plugin-mobile/native'
import { phonePushSchema } from '@rocketflare/shared/android-push/index'
import { useState } from 'react'
import { Platform } from 'react-native'
import { routes } from '../server/routes'
import { sendTest, turnOff, turnOn, usePhoneState } from './push'

/** `none`: this phone or this server cannot. `blocked`: the phone was told not to show them. */
export type PushStatus = 'none' | 'off' | 'on' | 'blocked'

export function usePhonePush() {
  const { api, offline } = useMobile()
  const phone = usePhoneState()
  const { data } = useQuery({
    queryKey: ['phone-push'],
    // An older server does not know the address, which is a no.
    queryFn: async () => phonePushSchema.parse(await api.ask(routes.phonePush)),
    enabled: phone !== null && !offline,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  })
  const enabled = (Platform.OS === 'ios' ? data?.ios : data?.enabled) ?? false
  const [refused, setRefused] = useState(false)
  const change = useMutation({
    mutationFn: async (next: boolean) => {
      const turned = next ? await turnOn(api) : await turnOff(api)
      setRefused(turned === 'refused')
      return turned
    },
  })
  const test = useMutation({ mutationFn: () => sendTest(api) })
  const problem = change.error ?? test.error
  const status: PushStatus =
    !phone || !(enabled || phone.on)
      ? 'none'
      : !phone.allowed && (phone.on || refused)
        ? 'blocked'
        : phone.on
          ? 'on'
          : 'off'
  return { enabled, status, change, test, problem: problem ? messageOf(problem) : null }
}
