/**
 * The messages of one channel or direct message, or of one thread in it, and the box to write in. Give
 * it `key={channel.id}`; a thread has a screen of its own.
 */
import {
  Button,
  Loading,
  Message as Notice,
  openWeb,
  useColors,
  useCovered,
  useMobile,
  useQueryClient,
  useSession,
} from '@rocketflare/plugin-mobile/native'
import type { About } from '@rocketflare/shared/ask-about/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { MessageFile } from '@rocketflare/shared/files/index'
import type { Named } from '@rocketflare/shared/mentions/draft'
import { asksEcho } from '@rocketflare/shared/mentions/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { rightsOver } from '@rocketflare/shared/messages/rights'
import { messagesOf, openingAt } from '@rocketflare/shared/messages/window'
import { aboutOf } from '@rocketflare/shared/messages/words'
import { selectionAsync } from 'expo-haptics'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Keyboard, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { authorToBlock, blockedIn, isFromBlocked, nameOf } from '../blocking/blocked'
import { useBlocking, useBlocks } from '../blocking/useBlocks'
import { useAsksEcho } from '../conversations/useAsksEcho'
import type { SendingFile } from '../files/sending'
import { Viewer } from '../files/Viewer'
import { clearShown } from '../notifications/push'
import { ReportSheet } from '../reports/ReportSheet'
import { mayReport } from '../reports/words'
import { EchoStart } from './EchoStart'
import { heldMessage, isGone } from './feed'
import { Below, CatchingUp, Line, Quiet } from './Lines'
import { EndOfList, type ListHandle, MessageList } from './MessageList'
import { MessageMenu } from './MessageMenu'
import { MessageRow } from './MessageRow'
import { openThread } from './open'
import { pageOf } from './params'
import { isReplaced, openedTo } from './place'
import { problemOf } from './problem'
import { firstUnread, landingRow, type Row, rowsOf } from './rows'
import { isClosed, reaches, saysReplies, threadOpening, threadReadTo } from './thread'
import { UnsentRow } from './UnsentRow'
import { useAloud } from './useAloud'
import { useAsking } from './useAsking'
import { useFeed } from './useFeed'
import { useKeep } from './useKeep'
import { useLinked, type Visit } from './useLinked'
import { useMessageActs } from './useMessageActs'
import { useInFront, useRead } from './useRead'
import { useWaiting } from './useWaiting'
import { WhoReacted } from './WhoReacted'
import { Writing } from './Writing'
import { dayOf } from './when'

export function Conversation({
  channel,
  rootId,
  hidden,
  visit,
  onGone,
  change,
}: {
  channel: Channel
  /** The original, to show its thread in place of the conversation. */
  rootId: string | null
  hidden: boolean
  visit: Visit
  onGone: () => void
  change: (change: (channel: Channel) => Channel) => void
}) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { offline } = useMobile()
  const { user, tenant } = useSession()
  const { frame, covered } = useCovered()
  const queries = useQueryClient()
  const { id } = channel
  const atBottom = useRef(true)
  const [following, setFollowing] = useState(true)
  /** What the conversation behind a thread has of its original. */
  const [behind] = useState(() => (rootId ? heldMessage(queries, id, rootId) : undefined))
  const feed = useFeed(
    { channelId: id, rootId },
    rootId ? threadOpening(behind, visit.target) : openingAt(channel, visit.target),
    atBottom
  )
  const { data, root, newestLoaded, savedAt, arrived, jumpTo, loadNewest } = feed
  const loaded = data !== undefined
  useKeep(hidden || rootId ? null : channel, data)

  const gone = isGone(feed.error)
  useEffect(() => {
    if (gone) onGone()
  }, [gone, onGone])

  const messages = useMemo(() => messagesOf(data), [data])
  const hasOlder = feed.older.more
  /** Where the reader had got to when they opened it: the "New" line stays there. */
  const [readOnOpen, setReadOnOpen] = useState(() =>
    rootId ? undefined : channel.unread ? channel.lastReadSeq : null
  )
  if (readOnOpen === undefined && loaded) {
    const readTo = threadReadTo(root)
    setReadOnOpen(reaches(readTo, messages[0]?.seq, hasOlder) ? readTo : null)
  }
  const newFrom = firstUnread(messages, readOnOpen ?? null, user.id, root)

  // A question to Echo is answered in its thread, which opens over this. Inside one, it stays there.
  const front = useInFront()
  useEffect(() => {
    if (front) clearShown(channel.id)
  }, [front, channel.id])
  const echoOn = useAsksEcho()
  const { waiting, send, retry, stop, forget } = useWaiting(
    { channelId: id, rootId },
    messages,
    user.id,
    saved => {
      if (rootId || !front || !(channel.withEcho || (echoOn && asksEcho(saved.body)))) return
      Keyboard.dismiss()
      openThread(id, saved.id)
    }
  )
  const rows = useMemo(
    () =>
      rowsOf(messages, newFrom, newestLoaded ? waiting : [], user.id, root && { root, hasOlder }),
    [messages, newFrom, newestLoaded, waiting, user.id, root, hasOlder]
  )

  /** Counts the times the list was given another part of the conversation: it is then opened anew. */
  const [shown, setShown] = useState({ rows, part: 0 })
  if (rows !== shown.rows)
    setShown({ rows, part: shown.part + (isReplaced(shown.rows, rows) ? 1 : 0) })

  // Whom the reader has blocked.
  const { ids: blockedIds } = useBlocks()
  const { block, unblock } = useBlocking()
  const blocked = blockedIn(channel, blockedIds)
  const [uncovered, setUncovered] = useState<ReadonlySet<string>>(new Set())
  const onShow = useCallback(
    (message: Message) => setUncovered(shown => new Set(shown).add(message.id)),
    []
  )
  /** In the direct message of just those two, what was said stays as it was. */
  const isFrom = (message: Message) => !blocked && isFromBlocked(message, blockedIds)
  const isCovered = (message: Message) => isFrom(message) && !uncovered.has(message.id)
  const isAboutCovered = ({ about }: Message) =>
    Boolean(about?.authorId) &&
    !blocked &&
    !about?.deleted &&
    blockedIds.has(about?.authorId ?? '') &&
    !uncovered.has(about?.id ?? '')

  // Reading.
  const lastSeq = rootId ? (root?.thread?.lastSeq ?? 0) : channel.lastSeq
  const [openedAt, setOpenedAt] = useState<number>()
  if (openedAt === undefined && loaded)
    setOpenedAt(openedTo(lastSeq, savedAt !== null, messages.at(-1)?.seq ?? 0))
  const ready = loaded && !hidden && savedAt === null
  const show = useRead({ channel, rootId, root, ready, change })
  // Opening a conversation clears its unread mark, however long the backlog: the "New" line keeps the
  // reader's place. What arrives after that is read once it has been on screen.
  const onShown = useCallback((seq: number) => show(Math.max(seq, openedAt ?? 0)), [show, openedAt])

  // Going places.
  const list = useRef<ListHandle>(null)
  const goTo = useCallback((seq: number) => list.current?.toRow(landingRow(rows, seq)), [rows])
  const linked = useLinked({ visit, messages, loaded, jumpTo, goTo })
  const toEnd = useRef(false)
  const toNewest = async () => {
    if (newestLoaded) return list.current?.toBottom()
    toEnd.current = true
    await loadNewest().catch(() => {
      toEnd.current = false
    })
  }
  // The newest page may share messages with what was held, and the list then stays where it is.
  useEffect(() => {
    if (!newestLoaded || !toEnd.current) return
    toEnd.current = false
    list.current?.toBottom()
  }, [newestLoaded])
  const openAt = shown.part === 0 || linked.mark ? landingRow(rows, linked.mark) : -1

  /** The newest message there is, and the newest the reader has been at the bottom for. */
  const latest = Math.max(lastSeq, arrived.seq, messages.at(-1)?.seq ?? 0)
  const [followedTo, setFollowedTo] = useState(lastSeq)
  useEffect(() => {
    if (following) setFollowedTo(latest)
  }, [following, latest])
  const newBelow = !following && latest > followedTo

  useAloud({
    front: front && !hidden,
    me: user.id,
    arrived,
    messages,
    pointed: linked.mark ? linked.message : undefined,
    isCovered,
  })

  const onThread = useCallback((message: Message) => openThread(id, message.id), [id])
  const [viewing, setViewing] = useState<{ message: Message; file: MessageFile } | null>(null)
  const onPicture = useCallback((message: Message, file: MessageFile) => {
    Keyboard.dismiss()
    setViewing({ message, file })
  }, [])

  // Writing.
  const onSend = (body: string, mentions: Named[], files: SendingFile[], about?: About) => {
    const kept = send(body, mentions, files, about)
    if (kept) void toNewest()
    return kept
  }
  const { edit, remove } = useMessageActs(id)
  const [held, setHeld] = useState<Message | null>(null)
  const [who, setWho] = useState<Message | null>(null)
  const [reporting, setReporting] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  // Deleted elsewhere while it was being changed: there is nothing left to change.
  const isDeleted = ({ id }: Message) =>
    [root, ...messages].some(one => one?.id === id && one.deletedAt)
  if (editing && isDeleted(editing)) setEditing(null)
  if (viewing && isDeleted(viewing.message)) setViewing(null)
  const onMenu = useCallback((message: Message) => {
    void selectionAsync()
    Keyboard.dismiss()
    setHeld(message)
  }, [])
  const { set: setAsking } = useAsking({ channelId: id, rootId })
  // A question about a message is asked in its thread.
  const onAsk = (message: Message) => {
    const thread = message.rootId ?? message.id
    setEditing(null)
    setAsking({ about: aboutOf(message), asked: true }, thread)
    if (!rootId) openThread(id, thread)
  }
  const placeOf = useRef((_: About) => {})
  placeOf.current = about => {
    const at = rows.findIndex(
      row => (row.kind === 'root' || row.kind === 'message') && row.message.id === about.id
    )
    if (at >= 0) list.current?.toRow(at)
    else if (about.rootId) openThread(id, about.rootId, about.seq)
  }
  const onAbout = useCallback((about: About) => placeOf.current(about), [])
  const waitingBelow = !newestLoaded && waiting.some(one => one.failed)

  const rights = (message: Message) => {
    const may = rightsOver(message, channel, { id: user.id, role: tenant?.role })
    // There is no box to change it in, and a card is not words to change.
    return { react: channel.isMember, ...may, edit: may.edit && !blocked && !message.card }
  }
  const blockFor = (message: Message) => {
    const person = authorToBlock(message, user.id)
    if (!person) return undefined
    return blockedIds.has(person.id)
      ? { label: `Unblock ${nameOf(person)}`, onPress: () => void unblock(person) }
      : { label: `Block ${nameOf(person)}`, onPress: () => block(person) }
  }

  const renderRow = (row: Row) => {
    switch (row.kind) {
      case 'root':
      case 'message':
        return (
          <MessageRow
            message={row.message}
            // One that was covered says who it is from.
            grouped={row.kind === 'message' && row.grouped && !isFrom(row.message)}
            target={row.kind === 'message' && row.message.seq === linked.mark}
            canReact={channel.isMember}
            covered={isCovered(row.message)}
            aboutCovered={isAboutCovered(row.message)}
            onThread={rootId ? undefined : onThread}
            onPicture={onPicture}
            onMenu={onMenu}
            onWho={setWho}
            onAbout={onAbout}
            onShow={onShow}
          />
        )
      case 'unsent':
        return (
          <UnsentRow
            unsent={row.unsent}
            author={user}
            grouped={row.grouped}
            isMember={channel.isMember}
            onRetry={retry}
            onStop={stop}
            onForget={forget}
          />
        )
      case 'older':
        return <EndOfList end={feed.older} what="Older" />
      case 'replies':
        return <Line label={saysReplies(row.count)} />
      case 'new':
        return <Line strong label="New" said="New messages" />
      default:
        return <Line label={dayOf(row.at)} />
    }
  }

  if (feed.failed && !gone)
    return (
      <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
        {behind ? renderRow({ kind: 'root', key: behind.id, message: behind }) : null}
        <Notice
          title={rootId ? 'The replies did not load' : 'The messages did not load'}
          body={problemOf(feed.error, rootId ? 'Threads are' : undefined)}
        >
          <Button label="Try again" onPress={feed.retry} />
          <Button
            quiet
            label="Open the web page"
            onPress={() => openWeb(pageOf(id, { thread: rootId ?? undefined }))}
          />
        </Notice>
        {/* What they wrote here is on the phone, whatever else is not. */}
        {waiting.map(unsent => (
          <Fragment key={unsent.clientId}>
            {renderRow({ kind: 'unsent', key: unsent.clientId, unsent, grouped: false })}
          </Fragment>
        ))}
      </ScrollView>
    )
  if (!loaded || hidden) return <Loading style={{ backgroundColor: c.surface }} />

  return (
    <View
      ref={frame}
      style={{ flex: 1, paddingBottom: covered || insets.bottom, backgroundColor: c.surface }}
    >
      <View style={{ flex: 1 }}>
        <MessageList
          key={shown.part}
          ref={list}
          rows={rows}
          openAt={openAt}
          atBottom={atBottom}
          older={feed.older}
          newer={feed.newer}
          onFollowing={setFollowing}
          onShown={onShown}
          renderRow={renderRow}
          empty={
            channel.withEcho ? (
              <EchoStart onAsk={question => void onSend(question, [], [])} />
            ) : (
              <Notice
                style={{ backgroundColor: c.surface }}
                title="No messages yet"
                body={
                  channel.isMember ? 'Write the first one below.' : 'Join to write the first one.'
                }
              />
            )
          }
        />
        {waitingBelow || newBelow ? (
          <Below
            label={waitingBelow ? 'Not sent: show' : 'New messages'}
            onPress={() => void toNewest()}
          />
        ) : null}
      </View>
      {savedAt || offline || feed.changesFailed ? <CatchingUp savedAt={savedAt} /> : null}
      {isClosed(root) ? (
        <Quiet text="This message was deleted, so it takes no replies." />
      ) : (
        <Writing
          channel={channel}
          rootId={rootId}
          messages={messages}
          editing={editing}
          blocked={blocked}
          onSend={onSend}
          onSave={edit}
          onEdited={() => setEditing(null)}
        />
      )}
      {held ? (
        <MessageMenu
          message={held}
          may={rights(held)}
          onReply={rootId || !channel.isMember ? undefined : onThread}
          onAsk={echoOn && channel.isMember && !channel.withEcho ? onAsk : undefined}
          onEdit={setEditing}
          onDelete={remove}
          onReport={mayReport(held, user.id) ? setReporting : undefined}
          block={blockFor(held)}
          onClose={() => setHeld(null)}
        />
      ) : null}
      {viewing ? <Viewer file={viewing.file} onClose={() => setViewing(null)} /> : null}
      {reporting ? <ReportSheet message={reporting} onClose={() => setReporting(null)} /> : null}
      {who ? <WhoReacted message={who} onClose={() => setWho(null)} /> : null}
    </View>
  )
}
