/** What is under the messages: the box, or why there is none. The same for a conversation and for a thread. */
import type { About } from '@rocketflare/shared/ask-about/index'
import type { Channel, Person } from '@rocketflare/shared/channels/index'
import { OWNERS_READ } from '@rocketflare/shared/echo-oversight/index'
import type { Named } from '@rocketflare/shared/mentions/draft'
import type { Message } from '@rocketflare/shared/messages/index'
import { BlockedBar } from '../blocking/BlockedBar'
import type { SendingFile } from '../files/sending'
import { Composer } from './Composer'
import { EditBox } from './EditBox'
import { JoinBar } from './JoinBar'
import { Quiet } from './Lines'
import { OutsiderNotice } from './OutsiderNotice'
import { TypingLine } from './TypingLine'

export function Writing({
  channel,
  rootId,
  messages,
  editing,
  blocked,
  onSend,
  onSave,
  onEdited,
}: {
  channel: Channel
  rootId: string | null
  messages: readonly Message[]
  /** The message being changed. */
  editing: Message | null
  /** Whom the reader has blocked, in the direct message of just those two. */
  blocked: Person | undefined
  onSend: (
    body: string,
    mentions: Named[],
    files: SendingFile[],
    about?: About
  ) => Promise<void> | null
  onSave: (id: string, body: string) => Promise<unknown>
  onEdited: () => void
}) {
  if (!channel.isMember) return <JoinBar channel={channel} />
  if (blocked) return <BlockedBar person={blocked} />
  return (
    <>
      <OutsiderNotice channel={channel} rootId={rootId} />
      {channel.withEcho ? null : (
        <TypingLine place={{ channelId: channel.id, rootId }} messages={messages} />
      )}
      {channel.ownersRead ? <Quiet text={OWNERS_READ} /> : null}
      {editing ? (
        <EditBox
          key={editing.id}
          channel={channel}
          message={editing}
          onSave={onSave}
          onDone={onEdited}
        />
      ) : (
        <Composer channel={channel} rootId={rootId} onSend={onSend} />
      )}
    </>
  )
}
