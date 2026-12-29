/** A community channel's page (`@rocketflare/shared/joining-page`): what it reads, and what it sends. */
import { api } from '@rocketflare/kit-ui/api/api-client'
import {
  type JoinCommunity,
  joinedCommunitySchema,
  joiningPageSchema,
  joiningStandingSchema,
} from '@rocketflare/shared/joining-page/index'
import { useMutation, useQuery } from '@tanstack/react-query'

const PUBLIC = '/api/hooks/messaging/community'
const SIGNED_IN = '/api/messaging/community'

export const joiningKeys = {
  page: (slug: string) => ['joining-page', slug] as const,
  standing: (slug: string, tenantId: string) => ['joining-page', slug, tenantId] as const,
}

/** What anyone sees. A null `slug` asks for nothing. */
export function useJoiningPage(slug: string | null) {
  return useQuery({
    queryKey: joiningKeys.page(slug ?? ''),
    queryFn: () =>
      api.get(`${PUBLIC}/${slug}`, { schema: joiningPageSchema, showErrorToast: false }),
    enabled: slug !== null,
    retry: false,
  })
}

/** Where the signed-in person stands, in the workspace they are in: 404 when it is another's. */
export function useJoiningStanding(slug: string, tenantId: string | null) {
  return useQuery({
    queryKey: joiningKeys.standing(slug, tenantId ?? ''),
    queryFn: () =>
      api.get(`${SIGNED_IN}/${slug}`, { schema: joiningStandingSchema, showErrorToast: false }),
    enabled: tenantId !== null,
    retry: false,
  })
}

export function useJoinCommunity(slug: string) {
  return useMutation({
    mutationFn: (body: JoinCommunity) =>
      api.post(`${SIGNED_IN}/${slug}/join`, body, {
        schema: joinedCommunitySchema,
        showErrorToast: false,
      }),
  })
}
