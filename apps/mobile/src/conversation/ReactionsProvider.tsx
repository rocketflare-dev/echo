/** The reactions the person signed in has just tapped, in every conversation. They go with them. */
import { messageOf, useMobile, useQueryClient, useSession } from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import { patchMessage } from '@rocketflare/shared/messaging/cache'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import { messageReader } from '../server/read'
import { routes } from '../server/routes'
import { heldMessage } from './feed'
import { createReactor, type Reactor, reactionsShown } from './reactor'
import { say } from './say'

const Context = createContext<Reactor | null>(null)

/** The query library tells its screens on the next turn: only then may the tap stop being drawn. */
const nextTurn = () => new Promise<void>(resolve => setTimeout(resolve, 0))

export function ReactionsProvider({ children }: { children: ReactNode }) {
  const { api } = useMobile()
  const queries = useQueryClient()
  // Whoever signs in next has a tree of their own, and so another of these.
  const [reactor] = useState(() =>
    createReactor({
      put: async ({ channelId, id }, want) =>
        messageReader.parse(
          await api.ask(routes.react, { params: { id: channelId, messageId: id }, body: want })
        ),
      isMine: ({ channelId, id }, emoji) =>
        heldMessage(queries, channelId, id)?.reactions.some(r => r.emoji === emoji && r.mine) ??
        false,
      saved(saved) {
        patchMessage(queries, saved.channelId, saved.id, held =>
          saved.rev >= held.rev ? saved : held
        )
        return nextTurn()
      },
      refused({ channelId }, error, missed) {
        // With no answer it may have been done, and a refusal can mean the message is gone.
        void queries.invalidateQueries({ queryKey: messageKeys.changes(channelId) })
        if (missed) say(missed.on ? 'Reaction not added' : 'Reaction not removed', messageOf(error))
      },
    })
  )
  return <Context value={reactor}>{children}</Context>
}

export function useReactor(): Reactor {
  const reactor = useContext(Context)
  if (!reactor) throw new Error('This belongs inside <ReactionsProvider>')
  return reactor
}

/** A message's reactions as this person means them to be. */
export function useReactions({ id, reactions }: Pick<Message, 'id' | 'reactions'>) {
  const reactor = useReactor()
  const { user } = useSession()
  const wants = useSyncExternalStore(reactor.subscribe, () => reactor.wants(id))
  return useMemo(
    () => reactionsShown(reactions, wants, user.name ?? 'You'),
    [reactions, wants, user.name]
  )
}
