import { useMobile, useQuery } from '@rocketflare/plugin-mobile/native'
import { useMemo } from 'react'
import { Linking } from 'react-native'
import { say } from '../conversation/say'
import { policiesReader } from '../server/read'
import { routes } from '../server/routes'
import { linksOf } from './links'

/** Asked before anyone is signed in too. */
export function usePolicyLinks() {
  const { api } = useMobile()
  const { data } = useQuery({
    queryKey: ['policies'],
    queryFn: async () => policiesReader.parse(await api.ask(routes.policies)),
  })
  return useMemo(() => linksOf(data), [data])
}

/** In the phone's own browser. */
export const openPolicy = (url: string) =>
  void Linking.openURL(url).catch(() => say('It did not open', url))
