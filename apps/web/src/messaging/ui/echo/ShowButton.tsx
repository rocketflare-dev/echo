import { api, ConfirmModal } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { type Message, messageSchema } from '@rocketflare/shared/messages/index'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { foldMessages } from '../messages/cache'
import { channelUrl } from '../messages/hooks/useMessages'

/** Lets everyone in the conversation read an answer that is this person's alone. */
export function ShowButton({ message, kind }: { message: Message; kind: Channel['kind'] }) {
  const client = useQueryClient()
  const [sure, setSure] = useState(false)
  const show = useMutation({
    mutationFn: () =>
      api.post(
        `${channelUrl(message.channelId)}/messages/${message.id}/show`,
        {},
        { schema: messageSchema }
      ),
    onSuccess: saved => foldMessages(client, message.channelId, [saved], () => true),
    onSettled: () => setSure(false),
  })
  const channel = kind === 'public' || kind === 'private'
  const words = channel ? 'Show to channel' : 'Show to everyone here'
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-xs text-link pointer-coarse:min-h-11"
        onClick={() => setSure(true)}
      >
        {words}
      </button>
      <ConfirmModal
        isOpen={sure}
        title={`${words}?`}
        message={`Everyone who can read this ${channel ? 'channel' : 'conversation'} will see this answer. You cannot make it private again.`}
        confirmText={words}
        isLoading={show.isPending}
        onCancel={() => setSure(false)}
        onConfirm={() => show.mutate()}
      />
    </>
  )
}
