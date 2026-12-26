import { StopIcon } from '@heroicons/react/24/solid'
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { type Message, messageSchema } from '@rocketflare/shared/messages/index'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { foldMessages } from '../messages/cache'
import { channelUrl } from '../messages/hooks/useMessages'

/** Ends Echo's work on this person's question. */
export function StopButton({ message }: { message: Message }) {
  const client = useQueryClient()
  const stop = useMutation({
    mutationFn: () =>
      api.post(
        `${channelUrl(message.channelId)}/messages/${message.id}/stop`,
        {},
        { schema: messageSchema }
      ),
    onSuccess: saved => foldMessages(client, message.channelId, [saved], () => true),
  })
  return (
    <button
      type="button"
      aria-label="Stop Echo"
      className="btn btn-outline btn-xs pointer-coarse:min-h-11"
      disabled={stop.isPending}
      onClick={() => stop.mutate()}
    >
      <StopIcon aria-hidden="true" className="size-3" />
      {stop.isPending ? 'Stopping…' : 'Stop'}
    </button>
  )
}
