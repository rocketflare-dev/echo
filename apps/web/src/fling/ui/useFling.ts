/** Fling as the reader has it, and the flings they may open. */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import {
  FLING_NOT_CONNECTED,
  type FlingListQuery,
  flingCardSchema,
  flingListSchema,
  flingStatusSchema,
} from '@rocketflare/shared/fling/index'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { flingKeys } from './query-keys'

export function useFling(enabled = true) {
  return useQuery({
    queryKey: flingKeys.me(),
    queryFn: () => api.get('/api/fling/me', { schema: flingStatusSchema }),
    staleTime: 5 * 60 * 1000,
    enabled,
  })
}

export function useFlingSites(list: FlingListQuery['list'], q: string) {
  return useInfiniteQuery({
    queryKey: flingKeys.list(list, q),
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({
        list,
        ...(q && { q }),
        ...(pageParam && { cursor: pageParam }),
      })
      return api.get(`/api/fling/sites?${query}`, { schema: flingListSchema })
    },
    initialPageParam: '',
    getNextPageParam: last => last.cursor ?? undefined,
  })
}

export function useFlingSite(name: string, enabled: boolean) {
  return useQuery({
    queryKey: flingKeys.site(name),
    queryFn: () => api.get(`/api/fling/sites/${name}`, { schema: flingCardSchema }),
    enabled,
  })
}

/** An answer that says their sign-in to Fling is gone; what `/me` said is then asked again. */
export function useSignInLost(error: unknown): boolean {
  const queryClient = useQueryClient()
  const lost = error instanceof ApiError && error.code === FLING_NOT_CONNECTED
  useEffect(() => {
    if (lost) void queryClient.invalidateQueries({ queryKey: flingKeys.me() })
  }, [lost, queryClient])
  return lost
}
