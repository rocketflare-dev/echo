/** One message. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { About } from '@rocketflare/shared/ask-about/index'
import { BLOCKED_MESSAGE_WORDS } from '@rocketflare/shared/blocking/index'
import { cardBody } from '@rocketflare/shared/cards/text'
import { PRIVATE_NOTE } from '@rocketflare/shared/echo-tools/index'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { plainText } from '@rocketflare/shared/messages/format'
import type { Message } from '@rocketflare/shared/messages/index'
import {
  authorName,
  ECHO_WORKING,
  echoSays,
  saidIn,
  usedWords,
} from '@rocketflare/shared/messages/words'
import { memo, useCallback } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { MessageCard } from '../apps/MessageCard'
import { MessageFiles } from '../files/MessageFiles'
import { UnderLinks } from '../gantry/UnderLinks'
import { isPartly, isUnknown } from '../server/read'
import { LINK } from '../theme'
import { AboutLine } from './AboutLine'
import { AskCard } from './AskCard'
import { EchoSteps } from './EchoSteps'
import { MENU, MessageText } from './MessageText'
import { NewerNote } from './NewerNote'
import { Picture } from './Picture'
import { Reactions } from './Reactions'
import { RowFrame } from './RowFrame'
import { SmallButton } from './SmallButton'
import { Sources } from './Sources'
import { StopButton } from './StopButton'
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
  /** Shows one that is covered. */
  onShow: (message: Message) => void
}

/** Who, by what, and when. */
function whoOf(message: Message): string {
  const { app, via, createdAt } = message
  return `${authorName(message)}${app ? ', app' : via ? ` via ${via}` : ''}, ${timeOf(createdAt)}: `
}

/** What a screen reader says of it, in one stop. */
function saidOf(message: Message): string {
  const { editedAt, deletedAt, echo } = message
  const text = deletedAt ? 'Message deleted' : echo ? echoSays(message) : saidIn(message)
  return `${whoOf(message)}${aloud(text)}${editedAt && !deletedAt ? ' (edited)' : ''}`
}

export const MessageRow = memo(function MessageRow({
  message,
  grouped,
  target,
  canReact,
  covered,
  aboutCovered,
  onThread,
  onPicture,
  onMenu,
  onWho,
  onAbout,
  onShow,
}: RowActs & {
  message: Message
  grouped: boolean
  /** The message a link points at. */
  target: boolean
  canReact: boolean
  /** From someone the reader has blocked, and not shown yet. */
  covered: boolean
  /** The one it asks about is. */
  aboutCovered: boolean
}) {
  const { author, echo, files, thread } = message
  const c = useColors()
  const deleted = message.deletedAt !== null
  const unknown = isUnknown(message)
  const menu = deleted || unknown || echo?.state === 'thinking' ? undefined : () => onMenu(message)
  const used = deleted ? '' : usedWords(echo?.services)
  const small = { fontSize: 13, color: c.muted }
  const onOpen = useCallback((file: MessageFile) => onPicture(message, file), [onPicture, message])
  const replies =
    onThread && thread && thread.replyCount > 0 ? (
      <Replies thread={thread} onOpen={() => onThread(message)} />
    ) : null
  // Others may have replied to it, and those are not covered.
  if (covered)
    return (
      <View style={{ paddingLeft: 60, paddingRight: 14, paddingVertical: 2 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
          <Text style={{ fontSize: 15, fontStyle: 'italic', color: c.muted }}>
            {BLOCKED_MESSAGE_WORDS}
          </Text>
          <SmallButton
            quiet
            label="Show"
            said={`Show the message, ${timeOf(message.createdAt)}`}
            onPress={() => onShow(message)}
          />
        </View>
        {replies}
      </View>
    )
  return (
    <RowFrame
      author={author}
      echo={echo}
      app={message.app}
      via={message.via}
      at={message.createdAt}
      // Each answer has its own cost, so its own first line.
      grouped={grouped && !echo}
      spentOn={echo && !deleted ? message : undefined}
      target={target}
      onLongPress={menu}
    >
      {message.about && !deleted ? (
        <AboutLine about={message.about} covered={aboutCovered} onPress={onAbout} />
      ) : null}
      {echo?.privateTo?.mine && echo.state !== 'thinking' && !deleted ? (
        <Text style={small}>{PRIVATE_NOTE}</Text>
      ) : null}
      {unknown ? <NewerNote said={saidOf(message)} /> : <Words message={message} onMenu={menu} />}
      {deleted || unknown ? null : <UnderLinks message={message} />}
      {deleted || files.length === 0 ? null : (
        <MessageFiles files={files} onPicture={onOpen} onLongPress={menu} />
      )}
      {echo?.ask && !deleted ? (
        <AskCard key={echo.ask.id} message={message} ask={echo.ask} />
      ) : null}
      {used ? <Text style={small}>{used}</Text> : null}
      {echo?.state === 'answered' && !deleted ? <Sources sources={echo.sources} /> : null}
      {isPartly(message) ? <NewerNote /> : null}
      {deleted || unknown ? null : (
        <Reactions message={message} canReact={canReact} onWho={onWho} />
      )}
      {replies}
    </RowFrame>
  )
})

/** Selecting part of it is in the menu: here, holding it down opens that. */
function Words({ message, onMenu }: { message: Message; onMenu?: () => void }) {
  const c = useColors()
  const { body, card, mentions, echo, editedAt, deletedAt } = message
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
      <View style={{ gap: 2 }}>
        <View
          accessible
          accessibilityLabel={said}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <ActivityIndicator size="small" color={c.brand} />
          <Text style={{ ...style, flex: 1, color: c.muted }}>{ECHO_WORKING}</Text>
        </View>
        <EchoSteps messageId={message.id} />
        {echo.mayStop ? <StopButton message={message} /> : null}
      </View>
    )
  // No "(edited)": keeping its card up to date is what an app is for.
  if (card)
    return (
      <MessageCard
        card={card}
        mentions={mentions}
        who={whoOf(message)}
        picture={message.app && message.author?.avatarUrl}
        said={aloud(plainText(cardBody({ ...card, above: undefined }), mentions).slice(0, 300))}
        onMenu={onMenu}
      />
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
      color={c.text}
      said={said}
      before={whoOf(message)}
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
        // The faces stand under the words; the rest of the height is for the finger.
        minHeight: 44,
        alignSelf: 'flex-start',
        paddingRight: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderRadius: 10,
        overflow: 'hidden',
      }}
    >
      {faces.slice(0, 3)}
      <Text style={{ fontSize: 15, fontWeight: thread.unread ? '700' : '500', color: LINK }}>
        {count}
      </Text>
      {/* A dot and a word: never colour alone. */}
      {thread.unread ? (
        <>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.brand }} />
          <Text style={{ fontSize: 14, color: c.text }}>New</Text>
        </>
      ) : null}
    </Pressable>
  )
}
