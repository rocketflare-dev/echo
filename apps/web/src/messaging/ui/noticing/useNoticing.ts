/** What Echo notices (`@rocketflare/shared/signals-reading`): the switches, the reader's and the workspace's. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  noticingSchema,
  type SetOwnNoticing,
  type SetWorkspaceNoticing,
} from '@rocketflare/shared/signals-reading/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { homeKeys, noticingKeys } from '../query-keys'

const BASE = '/api/messaging/noticing'

export const useNoticing = () =>
  useQuery({
    queryKey: noticingKeys.all,
    queryFn: () => api.get(BASE, { schema: noticingSchema }),
    refetchOnMount: 'always',
  })

function useSet<T>(path: 'mine' | 'workspace') {
  const client = useQueryClient()
  return useMutation({
    // The section shows the refusal itself.
    mutationFn: (change: T) =>
      api.put(`${BASE}/${path}`, change, { schema: noticingSchema, showErrorToast: false }),
    onSuccess: saved => {
      client.setQueryData(noticingKeys.all, saved)
      // Turning reading off deletes what Home was drawn from.
      void client.invalidateQueries({ queryKey: homeKeys.all })
    },
  })
}

export const useSetOwnNoticing = () => useSet<SetOwnNoticing>('mine')
export const useSetWorkspaceNoticing = () => useSet<SetWorkspaceNoticing>('workspace')
