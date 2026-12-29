/** The policy links of whoever runs this server, and what this person has still to agree to. */
import { api, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { agreementSchema, policiesSchema } from '@rocketflare/shared/policies/index'
import { useQuery } from '@tanstack/react-query'
import { agreementKey, policiesKey } from './keys'

export function usePolicies() {
  return useQuery({
    queryKey: policiesKey,
    queryFn: () => api.get('/api/policies', { schema: policiesSchema }),
    staleTime: 5 * 60 * 1000,
  })
}

/** As the agreement screen reads it: the workspace's own links where it has them. */
export function useAgreement(tenantId: string | undefined) {
  return useQuery({
    queryKey: agreementKey(tenantId ?? ''),
    queryFn: () => api.get('/api/messaging/agreement', { schema: agreementSchema }),
    enabled: tenantId !== undefined,
    staleTime: 5 * 60 * 1000,
    // Agreed meanwhile in another tab or on the phone: asked again once what is held is 5 minutes old.
    refetchOnWindowFocus: true,
  })
}

/** The links a person in a workspace is shown. A visiting platform admin gets the server's. */
export function useWorkspacePolicies() {
  const { tenant } = useAuth()
  const server = usePolicies().data
  const here = useAgreement(tenant && tenant.role !== 'support' ? tenant.id : undefined).data
  return here?.policies ?? server
}
