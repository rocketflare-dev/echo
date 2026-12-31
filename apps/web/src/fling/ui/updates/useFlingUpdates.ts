/** What Echo posts of one fling, and adding and removing it (`/api/fling/sites/:name/updates`). */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { type AddFlingUpdates, flingUpdatesSchema } from '@rocketflare/shared/fling/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { flingKeys } from '../query-keys'
import { useSignInLost } from '../useFling'

const url = (name: string) => `/api/fling/sites/${name}/updates`
const quiet = { schema: flingUpdatesSchema, showErrorToast: false }

export function useFlingUpdates(name: string) {
  return useQuery({
    queryKey: flingKeys.updates(name),
    // No answer, no button: the fling is still there to read.
    queryFn: () => api.get(url(name), quiet),
  })
}

export function useChangeFlingUpdates(name: string) {
  const client = useQueryClient()
  const settled = {
    onSuccess: (data: unknown) => client.setQueryData(flingKeys.updates(name), data),
    // A refusal may have left something changed.
    onError: () => client.invalidateQueries({ queryKey: flingKeys.updates(name) }),
  }
  const add = useMutation({
    mutationFn: (body: AddFlingUpdates) => api.post(url(name), body, quiet),
    ...settled,
  })
  const remove = useMutation({
    mutationFn: (appId: string) => api.delete(`${url(name)}/${appId}`, undefined, quiet),
    ...settled,
  })
  useSignInLost(add.error ?? remove.error)
  return { add, remove }
}
