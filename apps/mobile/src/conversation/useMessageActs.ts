/** Edit and delete answer with the message; the nudge tells everyone else. */
import { messageOf, useMobile, useQueryClient } from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import { deleteWarning } from '@rocketflare/shared/messages/rights'
import { foldMessages } from '@rocketflare/shared/messaging/cache'
import { openLists } from '@rocketflare/shared/messaging/live'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { useMemo } from 'react'
import { messageReader, readSent } from '../server/read'
import { routes } from '../server/routes'
import { say } from './say'
import { keepOutsiders } from './useOutsiders'

export function useMessageActs(channelId: string) {
  const { api } = useMobile()
  const queries = useQueryClient()
  return useMemo(() => {
    const at = (messageId: string) => ({ params: { id: channelId, messageId } })
    const fold = (message: Message) =>
      foldMessages(
        queries,
        channelId,
        [message],
        root => openLists.get(root ?? channelId)?.current ?? true
      )
    const remove = (message: Message) =>
      api
        .ask(routes.remove, at(message.id))
        .then(answer => fold(messageReader.parse(answer)))
        .catch(error => say('Not deleted', messageOf(error)))
    return {
      async edit(id: string, body: string) {
        try {
          const answer = await api.ask(routes.edit, { ...at(id), body: { body } })
          const { message, notInChannel } = readSent(answer)
          fold(message)
          keepOutsiders(queries, { channelId, rootId: message.rootId }, notInChannel)
        } catch (error) {
          // Deleted while being edited: show the deletion rather than a failed edit.
          if ((error as { code?: string }).code === 'message_deleted')
            void queries.invalidateQueries({ queryKey: messageKeys.changes(channelId) })
          throw error
        }
      },
      /** Asks first. */
      remove(message: Message) {
        say('Delete this message?', deleteWarning(message), [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => void remove(message) },
        ])
      },
    }
  }, [api, queries, channelId])
}
