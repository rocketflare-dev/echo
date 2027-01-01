/** Connecting the reader's own account, by the kit's sign-in for the integration `gantry`. They come back to where they were. */
import {
  integrationOverviewResponseSchema,
  startIntegrationConnectionResponseSchema,
} from '@rocketflare/kit-contracts/integrations'
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { GANTRY_ID } from '@rocketflare/shared/gantry/index'
import { useMutation } from '@tanstack/react-query'

/** The connection to sign in to again, where there is one. */
async function held() {
  const overview = await api.get('/api/integrations', {
    schema: integrationOverviewResponseSchema,
    showErrorToast: false,
  })
  const found = overview.items.find(item => item.integration.id === GANTRY_ID)
  return found?.myConnections.find(c => c.state !== 'disconnected')?.id
}

export function useConnect() {
  return useMutation({
    mutationFn: async () => {
      const connectionId = await held()
      const { pathname, search } = window.location
      const here = pathname + search
      return api.post(
        `/api/integrations/${GANTRY_ID}/connections`,
        {
          method: 'oauth2',
          owner: 'user',
          ...(connectionId && { connectionId }),
          returnTo: here.length > 500 ? pathname : here,
        },
        { schema: startIntegrationConnectionResponseSchema, showErrorToast: false }
      )
    },
    onSuccess: answer => {
      // Only a web address is followed: Gantry's sign-in page.
      if (answer.kind === 'redirect' && /^https?:\/\//i.test(answer.url))
        window.location.assign(answer.url)
    },
  })
}
