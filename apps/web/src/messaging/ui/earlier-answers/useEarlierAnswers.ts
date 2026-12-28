/** The reader's own questions that a colleague answered before. A failure shows nothing. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  type EarlierAnswer,
  type EarlierAnswers,
  earlierAnswersSchema,
  type JudgeEarlierAnswer,
  judgeEarlierAnswerSchema,
} from '@rocketflare/shared/answered-before/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { earlierAnswerKeys } from '../query-keys'

const NONE: ReadonlyMap<string, EarlierAnswer> = new Map()

/** By the question's message id. Asked when the channel opens and on the nudge, never by a row. */
export function useEarlierAnswers(channelId: string, enabled: boolean) {
  const { data, isError } = useQuery({
    queryKey: earlierAnswerKeys.in(channelId),
    queryFn: () =>
      api.get(`/api/messaging/channels/${channelId}/earlier-answers`, {
        schema: earlierAnswersSchema,
      }),
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnMount: 'always',
    retry: false,
    meta: { refetchOnSocketOpen: true },
  })
  return useMemo(
    () =>
      enabled && data && !isError ? new Map(data.items.map(one => [one.messageId, one])) : NONE,
    [enabled, data, isError]
  )
}

export function useJudgeEarlierAnswer(channelId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ messageId, ...verdict }: JudgeEarlierAnswer & { messageId: string }) => {
      const key = earlierAnswerKeys.in(channelId)
      // Gone at once, whatever the server says.
      await client.cancelQueries({ queryKey: key })
      client.setQueryData<EarlierAnswers>(
        key,
        held => held && { items: held.items.filter(one => one.messageId !== messageId) }
      )
      await api.put(
        `/api/messaging/earlier-answers/${messageId}`,
        judgeEarlierAnswerSchema.parse(verdict),
        { showErrorToast: false }
      )
    },
  })
}
