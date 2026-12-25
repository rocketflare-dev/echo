/** The email domain whose people join this workspace, and stopping it. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { workspaceDomainSchema } from '@rocketflare/shared/joining/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { joiningDomainKeys } from '../query-keys'

const URL = '/api/joining/domain'

export function useWorkspaceDomain() {
  return useQuery({
    queryKey: joiningDomainKeys.all,
    queryFn: () => api.get(URL, { schema: workspaceDomainSchema }),
  })
}

export function useStopAutoJoin() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => api.delete(URL),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: joiningDomainKeys.all }),
  })
}
