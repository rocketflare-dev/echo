/** Connecting the reader's own account, by the kit's sign-in for the integration `fling`. */
import { LinkIcon } from '@heroicons/react/24/outline'
import {
  integrationOverviewResponseSchema,
  startIntegrationConnectionResponseSchema,
} from '@rocketflare/kit-contracts/integrations'
import { api, EmptyState } from '@rocketflare/kit-sdk/ui-kit'
import { FLING_ID } from '@rocketflare/shared/fling/index'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useLocation } from 'react-router'
import { flingKeys } from './query-keys'

export function ConnectFling({ reconnect }: { reconnect: boolean }) {
  const overview = useQuery({
    queryKey: flingKeys.connection(),
    queryFn: () => api.get('/api/integrations', { schema: integrationOverviewResponseSchema }),
  })
  const { pathname, search } = useLocation()

  const found = overview.data?.items.find(item => item.integration.id === FLING_ID)
  const refused = found?.installation?.policy.allowUserConnections === false
  const again = reconnect
    ? found?.myConnections.find(c => c.state !== 'disconnected')?.id
    : undefined

  const connect = useMutation({
    mutationFn: () => {
      const here = pathname + search
      return api.post(
        `/api/integrations/${FLING_ID}/connections`,
        {
          method: 'oauth2',
          owner: 'user',
          ...(again && { connectionId: again }),
          returnTo: here.length > 500 ? pathname : here,
        },
        { schema: startIntegrationConnectionResponseSchema }
      )
    },
    onSuccess: answer => {
      // Only a web address is followed: Fling's sign-in page.
      if (answer.kind === 'redirect' && /^https?:\/\//i.test(answer.url)) {
        window.location.assign(answer.url)
      }
    },
  })

  return (
    <EmptyState
      icon={LinkIcon}
      message={reconnect ? 'Your sign-in to Fling has ended' : 'Connect your Fling account'}
      description={
        refused
          ? 'Your administrator has not let people connect their own account. Ask them to allow it.'
          : 'You connect once, and then your flings show here.'
      }
      action={
        !refused && (
          <button
            type="button"
            className="btn btn-sm btn-primary pointer-coarse:min-h-11"
            disabled={overview.isLoading || connect.isPending}
            onClick={() => connect.mutate()}
          >
            {reconnect ? 'Reconnect' : 'Connect'}
          </button>
        )
      }
    />
  )
}
