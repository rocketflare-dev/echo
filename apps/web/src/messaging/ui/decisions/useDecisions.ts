/** A channel's decisions: what was recorded, and what Echo noticed and nobody has answered. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  type ChangeDecision,
  changeDecisionSchema,
  type Decision,
  type DecisionList,
  type DecisionMark,
  decisionListSchema,
  decisionMarksSchema,
  decisionSchema,
  type RecordDecision,
  recordDecisionSchema,
} from '@rocketflare/shared/decisions/index'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { decisionKeys } from '../query-keys'

export const DECISIONS_PAGE_SIZE = 20
/** How many are asked for at once, where nobody pages: suggestions, and what one can replace. */
export const DECISIONS_AT_ONCE = 100

const base = (channelId: string) => `/api/messaging/channels/${channelId}/decisions`

export function useDecisionList(
  channelId: string,
  page: number,
  size = DECISIONS_PAGE_SIZE,
  /** Those replaced or over too. */
  past = false,
  /** This one alone, whatever became of it. */
  only?: string
) {
  return useQuery({
    queryKey: only
      ? decisionKeys.one(channelId, only)
      : decisionKeys.list(channelId, page, size, past),
    queryFn: () =>
      api.get(
        only
          ? `${base(channelId)}?state=recorded&id=${only}`
          : `${base(channelId)}?state=${past ? 'recorded' : 'holding'}&page=${page}&pageSize=${size}`,
        {
          schema: decisionListSchema,
        }
      ),
    placeholderData: only ? undefined : keepPreviousData,
    meta: { refetchOnSocketOpen: true },
  })
}

const NONE: ReadonlyMap<string, Decision> = new Map()

/**
 * What Echo noticed in the open channel, by message id. One query for the channel and its threads,
 * so a row never asks. Asked again only on the channel's nudge.
 */
export function useSuggestions(channelId: string, enabled: boolean) {
  const { data } = useQuery({
    queryKey: decisionKeys.suggested(channelId),
    queryFn: () =>
      api.get(`${base(channelId)}?state=suggested&pageSize=${DECISIONS_AT_ONCE}`, {
        schema: decisionListSchema,
      }),
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    meta: { refetchOnSocketOpen: true },
  })
  return useMemo(
    () => (enabled && data ? new Map(data.items.map(one => [one.message.id, one])) : NONE),
    [enabled, data]
  )
}

const UNMARKED: ReadonlyMap<string, DecisionMark> = new Map()

/** The recorded decisions of the open channel, by message id. One query for it and its threads, as above. */
export function useDecisionMarks(channelId: string, enabled: boolean) {
  const { data } = useQuery({
    queryKey: decisionKeys.marks(channelId),
    queryFn: () =>
      api.get(`${base(channelId)}/marks`, { schema: decisionMarksSchema, showErrorToast: false }),
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    meta: { refetchOnSocketOpen: true },
  })
  return useMemo(
    () => (enabled && data ? new Map(data.items.map(one => [one.messageId, one])) : UNMARKED),
    [enabled, data]
  )
}

/** Takes a suggestion off the page at once; the nudge and the refetch follow. */
function useForgetSuggestion(channelId: string) {
  const client = useQueryClient()
  return async (match: (one: Decision) => boolean) => {
    const key = decisionKeys.suggested(channelId)
    await client.cancelQueries({ queryKey: key })
    client.setQueryData<DecisionList>(
      key,
      list => list && { ...list, items: list.items.filter(one => !match(one)) }
    )
  }
}

export function useRecordDecision(channelId: string) {
  const client = useQueryClient()
  const forget = useForgetSuggestion(channelId)
  return useMutation({
    mutationFn: (input: RecordDecision) =>
      api.post(base(channelId), recordDecisionSchema.parse(input), { schema: decisionSchema }),
    onSuccess: async made => {
      await forget(one => one.message.id === made.message.id)
      await client.invalidateQueries({ queryKey: decisionKeys.all(channelId) })
    },
  })
}

export function useChangeDecision(channelId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: ChangeDecision & { id: string }) =>
      api.patch(`${base(channelId)}/${id}`, changeDecisionSchema.parse(input), {
        schema: decisionSchema,
      }),
    onSettled: () => client.invalidateQueries({ queryKey: decisionKeys.all(channelId) }),
  })
}

/** Removes a recorded decision, or says no to a suggested one. */
export function useRemoveDecision(channelId: string) {
  const client = useQueryClient()
  const forget = useForgetSuggestion(channelId)
  return useMutation({
    mutationFn: async (id: string) => {
      await forget(one => one.id === id)
      await api.delete(`${base(channelId)}/${id}`)
    },
    onSettled: () => client.invalidateQueries({ queryKey: decisionKeys.all(channelId) }),
  })
}
