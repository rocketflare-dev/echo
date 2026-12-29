/**
 * Settings → Knowledge (`/api/ai/knowledge`, `manage AiConfig`). Turning facts on or off changes the
 * session's features, so the session is asked again too.
 */
import type {
  ReadStoredDocumentsRequest,
  ReindexFactsRequest,
  UpdateKnowledgeFactsRequest,
} from '@rocketflare/kit-contracts/ai/knowledge-settings'
import {
  knowledgeSettingsRoute,
  readStoredDocumentsRoute,
  reindexFactsRoute,
  updateKnowledgeFactsRoute,
} from '@rocketflare/kit-contracts/routes/ai'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../api/query-keys'
import { callRoute } from '../api/route-call'

const WAITING_POLL_MS = 5_000

/** Asked again every few seconds while stored documents wait to be read, or (`reindexing`) facts to be indexed. */
export function useKnowledgeSettings({ reindexing = false }: { reindexing?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.ai.knowledge,
    queryFn: () => callRoute(knowledgeSettingsRoute, {}),
    refetchInterval: query =>
      (query.state.data?.facts.documents.waiting ?? 0) > 0 ||
      (reindexing && (query.state.data?.facts.index.stale ?? 0) > 0)
        ? WAITING_POLL_MS
        : false,
  })
}

export function useUpdateKnowledgeFacts() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateKnowledgeFactsRequest) =>
      callRoute(updateKnowledgeFactsRoute, { body }),
    onSuccess: settings => {
      queryClient.setQueryData(queryKeys.ai.knowledge, settings)
      void queryClient.invalidateQueries({ queryKey: queryKeys.auth.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.features.all })
    },
    // A 409: whoever runs the app decided meanwhile. Show what holds now.
    onError: () => void queryClient.invalidateQueries({ queryKey: queryKeys.ai.knowledge }),
  })
}

/** Read facts from the documents already stored; `again`, from those read before too. */
export function useReadStoredDocuments() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: ReadStoredDocumentsRequest = {}) =>
      callRoute(readStoredDocumentsRoute, { body }),
    onSuccess: settings => queryClient.setQueryData(queryKeys.ai.knowledge, settings),
  })
}

/** App edit (Echo). Index the facts meaning does not find yet; `again`, all of them. */
export function useReindexFacts() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: ReindexFactsRequest = {}) => callRoute(reindexFactsRoute, { body }),
    onSuccess: settings => queryClient.setQueryData(queryKeys.ai.knowledge, settings),
  })
}
