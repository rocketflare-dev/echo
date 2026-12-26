import { api } from '@rocketflare/kit-sdk/ui-kit'
import type { AnswerAsk, EchoAsk } from '@rocketflare/shared/echo-tools/index'
import { type Message, messageSchema } from '@rocketflare/shared/messages/index'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { foldMessages } from '../messages/cache'
import { channelUrl } from '../messages/hooks/useMessages'

/** What Echo wants to do, and the asker's yes or no to it. */
export function AskCard({ message, ask }: { message: Message; ask: EchoAsk }) {
  const client = useQueryClient()
  const answer = useMutation({
    mutationFn: (approve: boolean) =>
      api.post(
        `${channelUrl(message.channelId)}/messages/${message.id}/answer`,
        { askId: ask.id, approve } satisfies AnswerAsk,
        { schema: messageSchema }
      ),
    onSuccess: saved => foldMessages(client, message.channelId, [saved], () => true),
  })
  return (
    <section
      aria-label="Echo needs your approval"
      className="mt-1 ml-9 max-w-xl rounded-lg border border-base-300 bg-base-100 p-3 text-sm"
    >
      <p className="break-words font-medium">{ask.question}</p>
      {ask.details.length > 0 && (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {ask.details.map(({ name, value }) => (
            <div key={name} className="contents">
              <dt className="text-muted">{name}</dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="btn btn-primary btn-sm pointer-coarse:min-h-11"
          disabled={answer.isPending}
          onClick={() => answer.mutate(true)}
        >
          Approve
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm pointer-coarse:min-h-11"
          disabled={answer.isPending}
          onClick={() => answer.mutate(false)}
        >
          Cancel
        </button>
      </div>
    </section>
  )
}
