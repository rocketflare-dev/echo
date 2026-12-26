/** The message that the question being written in a thread is about. It stays for as long as the app is open. */
import { useQuery, useQueryClient } from '@rocketflare/plugin-mobile/native'
import type { About } from '@rocketflare/shared/ask-about/index'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { useMemo } from 'react'
import type { Place } from './outbox'

export interface Asking {
  about: About
  /** It was only just chosen, and the box has yet to be made ready. */
  asked: boolean
}

export function useAsking({ channelId, rootId }: Place) {
  const queries = useQueryClient()
  const acts = useMemo(() => {
    const key = (root: string | null) => [...messageKeys.changes(channelId), 'about', root]
    const get = (root = rootId) => queries.getQueryData<Asking | null>(key(root)) ?? null
    return {
      queryKey: key(rootId),
      get,
      set: (next: Asking | null, root = rootId) => queries.setQueryData(key(root), next),
    }
  }, [queries, channelId, rootId])
  const { data } = useQuery<Asking | null>({
    queryKey: acts.queryKey,
    queryFn: () => acts.get(),
    initialData: null,
    staleTime: 'static',
    gcTime: Number.POSITIVE_INFINITY,
  })
  return { asking: data, get: acts.get, set: acts.set }
}
