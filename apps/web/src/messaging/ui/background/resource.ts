import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  backgroundWorkSchema,
  jobStepsSchema,
  type ReadNow,
} from '@rocketflare/shared/background-work/index'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { backgroundKeys } from '../query-keys'

const REFRESH_MS = 5000
const PATH = '/api/messaging/background-work'

export const useBackgroundWork = (page: number) =>
  useQuery({
    queryKey: backgroundKeys.list(page),
    queryFn: () => api.get(`${PATH}?page=${page}`, { schema: backgroundWorkSchema }),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
  })

export const useJobSteps = (id: string) =>
  useQuery({
    queryKey: backgroundKeys.steps(id),
    queryFn: () => api.get(`${PATH}/${id}/steps`, { schema: jobStepsSchema }),
    // It has ended: its steps do not change.
    staleTime: Number.POSITIVE_INFINITY,
  })

export function useReadNow() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (chat: ReadNow) => api.post(`${PATH}/read-now`, chat),
    onSuccess: () => client.invalidateQueries({ queryKey: backgroundKeys.all }),
  })
}
