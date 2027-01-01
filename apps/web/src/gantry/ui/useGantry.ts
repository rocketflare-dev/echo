/** Gantry as the reader has it, what is behind a link, and doing something with it. */
import { ApiError, api, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import {
  GANTRY_NOT_CONNECTED,
  type GantryDone,
  gantryDoneSchema,
  gantryStatusSchema,
} from '@rocketflare/shared/gantry/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { loadThing } from './cards/load'
import { gantryKeys } from './query-keys'

export function useGantry(enabled: boolean) {
  return useQuery({
    queryKey: gantryKeys.me(),
    queryFn: () => api.get('/api/gantry/me', { schema: gantryStatusSchema, showErrorToast: false }),
    staleTime: 5 * 60 * 1000,
    enabled,
  })
}

const useThingKey = (url: string) => {
  const { user, tenant } = useAuth()
  return gantryKeys.thing(`${tenant?.id}:${user?.id}`, url)
}

/**
 * What is behind a link, for a minute. Read again when the window comes back and when `changes` does (the posted card),
 * and never while the message is off the screen.
 */
export function useThing(
  url: string,
  { onScreen, changes }: { onScreen: boolean; changes: string }
) {
  const queryClient = useQueryClient()
  const queryKey = useThingKey(url)
  const found = useQuery({
    queryKey,
    queryFn: () => loadThing(url),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: 'always',
    retry: false,
    enabled: onScreen,
  })
  const read = useRef(changes)
  useEffect(() => {
    if (read.current === changes) return
    read.current = changes
    void queryClient.invalidateQueries({ queryKey })
  })
  const lost = found.error instanceof ApiError && found.error.code === GANTRY_NOT_CONNECTED
  useEffect(() => {
    if (lost) void queryClient.invalidateQueries({ queryKey: gantryKeys.me() })
  }, [lost, queryClient])
  return found
}

export interface Act {
  /** The route, `answer` of `/api/gantry/answer`. */
  route: string
  body?: object
}

/** One thing at a time with each link, wherever its buttons are: a second press while it is under way does nothing. */
export function useAct(url: string) {
  const queryClient = useQueryClient()
  const queryKey = useThingKey(url)
  const mutationKey = gantryKeys.act(url)
  const act = useMutation({
    mutationKey,
    mutationFn: ({ route, body }: Act): Promise<GantryDone> =>
      api.post(
        `/api/gantry/${route}`,
        { url, ...body },
        { schema: gantryDoneSchema, showErrorToast: false }
      ),
    // Also after a refusal: somebody was first, or it is over. The buttons wait until it is known.
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  })
  const start = (what: Act, on?: Parameters<typeof act.mutate>[1]) => {
    if (queryClient.isMutating({ mutationKey })) return
    act.mutate(what, on)
  }
  return { start, busy: act.isPending }
}
