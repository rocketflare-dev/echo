/** The one outbox of the person signed in, for every conversation. It goes with them. */
import { useMobile, useQueryClient } from '@rocketflare/plugin-mobile/native'
import type { About } from '@rocketflare/shared/ask-about/index'
import type { Named } from '@rocketflare/shared/mentions/draft'
import type { Message } from '@rocketflare/shared/messages/index'
import { foldMessages } from '@rocketflare/shared/messaging/cache'
import { openLists } from '@rocketflare/shared/messaging/live'
import { channelKeys, messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { randomUUID } from 'expo-crypto'
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { changeChannel } from '../conversations/list'
import { type Chosen, createChosen, type Found } from '../files/chosen'
import { useFiles } from '../files/FilesProvider'
import { bytesOf, type SendingFile } from '../files/sending'
import { uploadFile } from '../files/upload'
import { readSent } from '../server/read'
import { type Address, routes, to } from '../server/routes'
import { createOutbox, OUTBOX, type Outbox, type Place, savedSchema, unsentIn } from './outbox'
import { keepOutsiders } from './useOutsiders'

type OnSaved = (message: Message) => void
interface Held {
  outbox: Outbox
  chosen: Chosen
  onSaved: Set<OnSaved>
}
const Context = createContext<Held | null>(null)

export function OutboxProvider({ children }: { children: ReactNode }) {
  const { api, saved } = useMobile()
  const queries = useQueryClient()
  const { phone } = useFiles()
  // Whoever signs in next has a tree of their own, and so another of these.
  const [held] = useState((): Held => {
    const onSaved = new Set<OnSaved>()
    const post = (path: Address<'POST'>, body?: unknown) =>
      api.request(path, { method: 'POST', body })
    const outbox = createOutbox({
      newId: randomUUID,
      read: async () => (await saved?.read(OUTBOX, savedSchema))?.value,
      write: async all => (all.length ? saved?.write(OUTBOX, all) : saved?.remove(OUTBOX)),
      drop: phone.drop,
      keepOnly: files => phone.keepOnly(files).catch(() => {}),
      upload: (file, { channelId }, how) =>
        uploadFile({ has: phone.has, post, put: phone.put }, file, channelId, how),
      post: async ({ channelId, rootId, clientId, body, about }, fileIds) => {
        const answer = await post(to(routes.send, { id: channelId }), {
          clientId,
          body,
          ...(rootId && { rootId }),
          ...(about && { aboutId: about.id }),
          timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
          ...(fileIds.length > 0 && { fileIds }),
        })
        const { message, notInChannel } = readSent(answer)
        keepOutsiders(queries, { channelId, rootId }, notInChannel)
        return message
      },
      saved(message) {
        const { channelId, rootId } = message
        foldMessages(
          queries,
          channelId,
          [message],
          root => openLists.get(root ?? channelId)?.current ?? true
        )
        // The original's count of replies comes with the changes.
        if (rootId) void queries.invalidateQueries({ queryKey: messageKeys.changes(channelId) })
        for (const tell of onSaved) tell(message)
      },
      refused({ channelId }, cannot) {
        if (cannot === 'left')
          changeChannel(queries, channelId, held => ({ ...held, isMember: false, unread: false }))
        // The server says whether it is still open to this person.
        void queries.invalidateQueries({ queryKey: channelKeys.detail(channelId) })
      },
    })
    const chosen = createChosen({
      keep: phone.keep,
      drop: phone.drop,
      waiting: () => bytesOf(outbox.all().flatMap(one => one.files)),
    })
    return { outbox, chosen, onSaved }
  })
  useEffect(() => held.outbox.start(), [held])
  return <Context value={held}>{children}</Context>
}

function useHeld(): Held {
  const held = useContext(Context)
  if (!held) throw new Error('This belongs inside <OutboxProvider>')
  return held
}

/** What waits in one conversation, or in one thread. `onSaved` is told of each as the server has it. */
export function useOutbox({ channelId, rootId }: Place, onSaved?: OnSaved) {
  const { outbox, onSaved: tellers } = useHeld()
  const all = useSyncExternalStore(outbox.subscribe, outbox.all)
  const latest = useRef(onSaved)
  latest.current = onSaved
  useEffect(() => {
    const tell: OnSaved = message => {
      if (message.channelId === channelId && message.rootId === rootId) latest.current?.(message)
    }
    tellers.add(tell)
    return () => {
      tellers.delete(tell)
    }
  }, [tellers, channelId, rootId])
  return useMemo(
    () => ({
      unsent: unsentIn(all, { channelId, rootId }),
      send: (body: string, mentions: Named[], files: SendingFile[], about?: About) =>
        outbox.send({ channelId, rootId }, body, mentions, files, about),
      retry: outbox.retry,
      stop: outbox.stop,
      forget: outbox.forget,
    }),
    [all, outbox, channelId, rootId]
  )
}

/** The files in one message box, and what can be done with them. */
export function useChosen({ channelId, rootId }: Place) {
  const { chosen } = useHeld()
  const box = `${channelId}/${rootId ?? ''}`
  const now = () => chosen.inBox(box)
  const inBox = useSyncExternalStore(chosen.subscribe, now)
  const acts = useMemo(
    () => ({
      add: (found: readonly Found[]) => chosen.add(box, found),
      remove: (key: string) => chosen.remove(box, key),
      sent: () => chosen.sent(box),
      say: (problem: string) => chosen.say(box, problem),
    }),
    [chosen, box]
  )
  return { ...inBox, ...acts, now }
}

/** How much of a message's files has gone, 0 to 1, while they are going. */
export function useGone(clientId: string): number | undefined {
  const { outbox } = useHeld()
  // In hundredths: it is drawn no finer.
  const percent = useSyncExternalStore(outbox.watch, () => {
    const gone = outbox.gone(clientId)
    return gone === undefined ? undefined : Math.round(gone * 100)
  })
  return percent === undefined ? undefined : percent / 100
}

/** All that was not sent to a channel, in its threads too. */
export function useStranded(channelId: string) {
  const { outbox } = useHeld()
  const all = useSyncExternalStore(outbox.subscribe, outbox.all)
  return {
    unsent: useMemo(() => all.filter(one => one.channelId === channelId), [all, channelId]),
    forget: outbox.forget,
  }
}
