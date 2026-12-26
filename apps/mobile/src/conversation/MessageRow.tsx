/** One message. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { About } from '@rocketflare/shared/ask-about/index'
import type { MessageFile } from '@rocketflare/shared/files/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { authorName, ECHO_WORKING, echoSays, saidIn } from '@rocketflare/shared/messages/words'
import { memo, useCallback } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { MessageFiles } from '../files/MessageFiles'
import { isPartly, isUnknown } from '../server/read'
import { SymbolView } from '../symbol'
import { LINK, THREAD } from '../theme'
import { AboutLine } from './AboutLine'
import { MENU, MessageText } from './MessageText'
import { NewerNote } from './NewerNote'
import { Picture } from './Picture'
import { Reactions } from './Reactions'
import { RowFrame } from './RowFrame'
import { Sources } from './Sources'
import { aloud } from './spoken'
import { shortWhen, timeOf } from './when'

export interface RowActs {
  /** Absent inside a thread, where there is nothing further to open. */
  onThread?: (message: Message) => void
  onPicture: (message: Message, file: MessageFile) => void
  /** Held down: what can be done with it. */
  onMenu: (message: Message) => void
  onWho: (message: Message) => void
  /** Shows the message a question was asked about. */
  onAbout: (about: About) => void
}

/** What a screen reader says of it, in one stop. */
function saidOf(message: Message): string {
  const { createdAt, editedAt, deletedAt, echo } = message
  const text = deletedAt ? 'Message deleted' : echo ? echoSays(message) : saidIn(message)
  return `${authorName(message)}, ${timeOf(createdAt)}: ${aloud(text)}${editedAt && !deletedAt ? ' (edited)' : ''}`
}

export const MessageRow = memo(function MessageRow({
  message,
  grouped,
  target,
  canReact,
  onThread,
  onPicture,
  onMenu,
  onWho,
  onAbout,
}: RowActs & {
  message: Message
  grouped: boolean
  /** The message a link points at. */
  target: boolean
  canReact: boolean
}) {
  const { author, echo, files, thread } = message
  const deleted = message.deletedAt !== null
  const unknown = isUnknown(message)
  const menu = deleted || unknown || echo?.state === 'thinking' ? undefined : () => onMenu(message)
  const onOpen = useCallback((file: MessageFile) => onPicture(message, file), [onPicture, message])
  return (
    <RowFrame
      author={author}
      echo={echo}
      at={message.createdAt}
      grouped={grouped}
      target={target}
      onLongPress={menu}
    >
      {message.about && !deleted ? <AboutLine about={message.about} onPress={onAbout} /> : null}
      {unknown ? <NewerNote said={saidOf(message)} /> : <Words message={message} onMenu={menu} />}
      {deleted || files.length === 0 ? null : (
        <MessageFiles files={files} onPicture={onOpen} onLongPress={menu} />
      )}
      {echo?.state === 'answered' && !deleted ? <Sources sources={echo.sources} /> : null}
      {isPartly(message) ? <NewerNote /> : null}
      {deleted || unknown ? null : (
        <Reactions message={message} canReact={canReact} onWho={onWho} />
      )}
      {onThread && thread && thread.replyCount > 0 ? (
        <Replies thread={thread} onOpen={() => onThread(message)} />
      ) : null}
    </RowFrame>
  )
})

/** Selecting part of it is in the menu: here, holding it down opens that. */
function Words({ message, onMenu }: { message: Message; onMenu?: () => void }) {
  const c = useColors()
  const { body, mentions, echo, createdAt, editedAt, deletedAt } = message
  const style = { fontSize: 16, lineHeight: 23, color: c.text }
  const said = saidOf(message)
  if (deletedAt)
    return (
      <Text accessibilityLabel={said} style={{ ...style, fontStyle: 'italic', color: c.muted }}>
        Message deleted
      </Text>
    )
  if (echo?.state === 'thinking')
    return (
      <View
        accessible
        accessibilityLabel={said}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <ActivityIndicator size="small" color={c.brand} />
        <Text style={{ ...style, flex: 1, color: c.muted }}>{ECHO_WORKING}</Text>
      </View>
    )
  const edited = editedAt ? '(edited)' : ''
  // A message of files alone has no words, but is still from someone, at some time.
  if (!body)
    return (
      <Text
        accessibilityLabel={said}
        accessibilityActions={onMenu ? MENU : undefined}
        onAccessibilityAction={onMenu}
        style={edited ? { fontSize: 13, color: c.muted } : { height: 1, opacity: 0 }}
      >
        {edited}
      </Text>
    )
  return (
    <MessageText
      body={body}
      mentions={mentions}
      plain={echo !== null}
      color={c.text}
      said={said}
      before={`${authorName(message)}, ${timeOf(createdAt)}: `}
      after={edited}
      onMenu={onMenu}
    />
  )
}

const ECHO_FACE: Message['echo'] = { state: 'answered', sources: [] }

function Replies({
  thread,
  onOpen,
}: {
  thread: NonNullable<Message['thread']>
  onOpen: () => void
}) {
  const c = useColors()
  const faces = thread.repliers.map(person => <Picture key={person.id} author={person} size={22} />)
  if (thread.echoAt !== undefined)
    faces.splice(thread.echoAt, 0, <Picture key="echo" author={null} echo={ECHO_FACE} size={22} />)
  const count = `${thread.replyCount} ${thread.replyCount === 1 ? 'reply' : 'replies'}`
  const last = `Last reply ${shortWhen(thread.lastReplyAt)}`
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[count, last, thread.unread && 'new'].filter(Boolean).join(', ')}
      onPress={onOpen}
      android_ripple={{ color: '#00000014' }}
      style={{
        minHeight: 44,
        marginVertical: 6,
        paddingHorizontal: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: 10,
        overflow: 'hidden',
        backgroundColor: THREAD,
      }}
    >
      {faces}
      <Text style={{ fontSize: 15, fontWeight: thread.unread ? '700' : '500', color: LINK }}>
        {count}
      </Text>
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: c.muted }}>
        {last}
      </Text>
      {/* A dot and a word: never colour alone. */}
      {thread.unread ? (
        <>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.brand }} />
          <Text style={{ fontSize: 14, color: c.text }}>New</Text>
        </>
      ) : null}
      <SymbolView
        name={{ android: 'chevron_right', ios: 'chevron.right' }}
        size={18}
        tintColor={c.muted}
      />
    </Pressable>
  )
}
