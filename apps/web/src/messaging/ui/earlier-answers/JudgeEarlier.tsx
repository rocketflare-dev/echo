/** Under an earlier answer Echo gave, for the person who asked: whether it helped. "Not helpful" deletes it. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  type JudgeEarlierAnswer,
  judgeEarlierAnswerSchema,
} from '@rocketflare/shared/answered-before/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { patchMessage } from '../messages/cache'

const BUTTON = 'btn btn-outline btn-xs pointer-coarse:min-h-11'

export function JudgeEarlier({ message }: { message: Message }) {
  const client = useQueryClient()
  const judge = useMutation({
    // An earlier answer's thread is under the question it answers.
    mutationFn: (said: JudgeEarlierAnswer) =>
      api.put(
        `/api/messaging/earlier-answers/${message.rootId}`,
        judgeEarlierAnswerSchema.parse(said)
      ),
    // What is held would offer it again when the thread is next opened.
    onSuccess: () =>
      patchMessage(client, message.channelId, message.id, held => ({
        ...held,
        echo: held.echo && { ...held.echo, mayJudge: undefined },
      })),
  })
  const say = (verdict: JudgeEarlierAnswer['verdict'], from: HTMLElement) => {
    // The buttons go: the focus stays on the answer.
    from.closest('li')?.focus()
    judge.mutate({ verdict })
  }
  return (
    <div className="flex flex-wrap gap-1 pt-1 pl-9">
      <button
        type="button"
        className={BUTTON}
        disabled={judge.isPending}
        onClick={e => say('helped', e.currentTarget)}
      >
        Helpful
      </button>
      <button
        type="button"
        className={BUTTON}
        disabled={judge.isPending}
        title="Deletes this answer"
        onClick={e => say('not_helpful', e.currentTarget)}
      >
        Not helpful
      </button>
    </div>
  )
}
