/** An owners' record as the messages it is of, so it is drawn as the conversation was. Pure. */
import type { Person } from '@rocketflare/shared/channels/index'
import type { EchoRecordThread } from '@rocketflare/shared/echo-oversight/index'
import type { Message } from '@rocketflare/shared/messages/index'

export interface Recorded {
  message: Message
  /** What it said before each change, oldest first: a change must not hide it from the owners. */
  before: string[]
}
export interface RecordedThread {
  id: string
  /** `null`: asked before owners could read it. */
  root: Recorded | null
  replies: Recorded[]
  startedAt: Date
}

export function asThread({ id, entries }: EchoRecordThread, person: Person): RecordedThread {
  const found = new Map<string, Recorded>()
  for (const { messageId, kind, body, mentions, at } of entries) {
    const known = found.get(messageId)
    if (known) {
      known.before.push(known.message.body)
      known.message = { ...known.message, body, mentions, editedAt: at }
      continue
    }
    const seq = found.size + 1
    const message: Message = {
      id: messageId,
      channelId: id,
      clientId: messageId,
      rootId: messageId === id ? null : id,
      seq,
      rev: seq,
      author: kind === 'answer' ? null : person,
      echo: kind === 'answer' ? { state: 'answered', sources: [] } : null,
      body,
      mentions,
      createdAt: at,
      editedAt: null,
      deletedAt: null,
      thread: null,
      reactions: [],
      files: [],
    }
    found.set(messageId, { message, before: [] })
  }
  const all = [...found.values()]
  const root = all.find(one => one.message.id === id) ?? null
  const replies = all.filter(one => one !== root)
  const last = replies.at(-1)?.message
  if (root && last) {
    const theirs = replies.some(one => one.message.author)
    const echos = replies.some(one => one.message.echo)
    root.message.thread = {
      replyCount: replies.length,
      lastSeq: last.seq,
      lastReplyAt: last.createdAt,
      repliers: theirs ? [person] : [],
      ...(echos && { echoAt: last.echo || !theirs ? 0 : 1 }),
      unread: false,
    }
  }
  return { id, root, replies, startedAt: entries[0]?.at ?? new Date(0) }
}
