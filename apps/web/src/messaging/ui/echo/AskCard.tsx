import { api } from '@rocketflare/kit-sdk/ui-kit'
import type { AnswerAsk, EchoAsk } from '@rocketflare/shared/echo-tools/index'
import { type Message, messageSchema } from '@rocketflare/shared/messages/index'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { foldMessages } from '../messages/cache'
import { channelUrl } from '../messages/hooks/useMessages'

/** What Echo wants to do, or what a service asks before it does it, and the asker's answer. */
export function AskCard({ message, ask }: { message: Message; ask: EchoAsk }) {
  const client = useQueryClient()
  const answer = useMutation({
    mutationFn: (said: Omit<AnswerAsk, 'askId'>) =>
      api.post(
        `${channelUrl(message.channelId)}/messages/${message.id}/answer`,
        { askId: ask.id, ...said } satisfies AnswerAsk,
        { schema: messageSchema }
      ),
    onSuccess: saved => foldMessages(client, message.channelId, [saved], () => true),
  })
  const yes = ask.choices ?? [{ value: undefined, label: 'Approve' }]
  return (
    <section
      aria-label="Echo needs your approval"
      className="mt-1 ml-9 max-w-xl rounded-lg border border-base-300 bg-base-100 p-3 text-sm"
    >
      <p className="whitespace-pre-line break-words font-medium">{ask.question}</p>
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
      {ask.why && <p className="mt-2 text-muted text-xs">{ask.why}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {yes.map(({ value, label }, i) => (
          <button
            key={label}
            type="button"
            className={`btn btn-sm h-auto min-h-8 whitespace-normal pointer-coarse:min-h-11 ${i ? 'btn-outline' : 'btn-primary'}`}
            disabled={answer.isPending}
            onClick={() =>
              answer.mutate({ approve: true, ...(value !== undefined && { choice: value }) })
            }
          >
            {label}
          </button>
        ))}
        {ask.always && (
          <button
            type="button"
            className="btn btn-outline btn-sm pointer-coarse:min-h-11"
            disabled={answer.isPending}
            onClick={() => answer.mutate({ approve: true, always: true })}
          >
            Always allow
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm pointer-coarse:min-h-11"
          disabled={answer.isPending}
          onClick={() => answer.mutate({ approve: false })}
        >
          {ask.decline ?? 'Cancel'}
        </button>
      </div>
      {ask.alwaysWarning && <p className="mt-2 text-sm text-warning">{ask.alwaysWarning}</p>}
      {ask.always && (
        <p className="mt-2 text-muted text-xs">
          Always allow: Echo does this for you from now on without asking. You can change it{' '}
          {ask.always === 'connection' ? 'under My connections' : 'on your account page'}.
        </p>
      )}
    </section>
  )
}
