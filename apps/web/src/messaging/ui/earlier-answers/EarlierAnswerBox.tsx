/** Under the reader's own question, for them only: what a colleague already said. */
import { XMarkIcon } from '@heroicons/react/24/outline'
import { formatDate } from '@rocketflare/kit-sdk/ui-kit'
import type { EarlierAnswer, JudgeEarlierAnswer } from '@rocketflare/shared/answered-before/index'
import { messageHref } from '@rocketflare/shared/search/index'
import { Link } from 'react-router'
import { useChannel, useChannelList } from '../channels/hooks/useChannels'
import { useJudgeEarlierAnswer } from './useEarlierAnswers'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/** A public channel the reader has not joined is not in their list: asked for by itself. */
function OtherChannel({ id }: { id: string }) {
  const channel = useChannel(id).data
  return channel?.name ? `#${channel.name}` : 'another channel'
}

function ChannelName({ id }: { id: string }) {
  const listed = useChannelList().data?.items.find(one => one.id === id)
  return listed?.name ? `#${listed.name}` : <OtherChannel id={id} />
}

export function EarlierAnswerBox({
  channelId,
  earlier,
}: {
  /** Where the question was asked. */
  channelId: string
  earlier: EarlierAnswer
}) {
  const judge = useJudgeEarlierAnswer(channelId)
  const { answer } = earlier
  const say = (verdict: JudgeEarlierAnswer['verdict'], from: HTMLElement) => {
    // The box goes: the focus stays on the question.
    from.closest('li')?.focus()
    judge.mutate({ messageId: earlier.messageId, verdict })
  }
  return (
    <aside
      aria-label="This was answered before. Only you see this."
      className="surface-inset relative my-1 ml-9 max-w-xl space-y-2 rounded-lg p-3 text-sm"
    >
      <p className="pr-8">
        <span className="font-semibold">This was answered before.</span>{' '}
        <span className="text-muted">Only you see this.</span>
      </p>
      <p className="text-muted text-xs">
        {answer.author?.name ?? 'Someone who has left'}, {formatDate(answer.sentAt)},{' '}
        <ChannelName id={answer.channelId} />
      </p>
      <blockquote className="line-clamp-4 whitespace-pre-wrap break-words">
        {answer.text}
      </blockquote>
      <div className="flex flex-wrap gap-1">
        <Link
          className={`${BUTTON} btn-outline`}
          to={messageHref(answer)}
          aria-label="Open the earlier answer"
        >
          Open
        </Link>
        <button
          type="button"
          className={`${BUTTON} btn-ghost`}
          onClick={e => say('helped', e.currentTarget)}
        >
          Helped
        </button>
        <button
          type="button"
          className={`${BUTTON} btn-ghost`}
          onClick={e => say('not_helpful', e.currentTarget)}
        >
          Not helpful
        </button>
      </div>
      <button
        type="button"
        className={`${BUTTON} btn-ghost btn-square absolute top-0 right-1`}
        aria-label="Close earlier answer"
        title="Close"
        onClick={e => say('closed', e.currentTarget)}
      >
        <XMarkIcon aria-hidden="true" className="size-4" />
      </button>
    </aside>
  )
}
