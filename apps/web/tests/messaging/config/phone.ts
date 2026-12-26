/** Messages, a server and a phone's store, for the tests of the phone app's conversations. */
import type { Channel } from '@rocketflare/shared/channels/index'
import type { Message, MessagePage } from '@rocketflare/shared/messages/index'

export const ME = '00000000-0000-4000-8000-000000000001'
export const ANN = '00000000-0000-4000-8000-000000000002'
export const CHANNEL = '00000000-0000-4000-8000-0000000000c1'
export const idOf = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`

const START = new Date(2027, 0, 4, 9, 0)

/** The message at `seq`, a minute after the one before it. */
export const message = (seq: number, part: Partial<Message> = {}): Message => ({
  id: idOf(seq),
  channelId: CHANNEL,
  clientId: idOf(seq),
  rootId: null,
  seq,
  rev: seq,
  author: { id: ANN, name: 'Ann', avatarUrl: null },
  echo: null,
  body: `message ${seq}`,
  createdAt: new Date(START.getTime() + seq * 60_000),
  editedAt: null,
  deletedAt: null,
  thread: null,
  reactions: [],
  files: [],
  mentions: [],
  ...part,
})

export const channel = (part: Partial<Channel> = {}): Channel => ({
  id: CHANNEL,
  kind: 'public',
  name: 'general',
  createdByUserId: null,
  createdAt: START,
  isMember: true,
  canRemoveMembers: false,
  lastSeq: 0,
  lastReadSeq: 0,
  unread: false,
  unreadMentions: 0,
  canMentionChannel: true,
  notify: 'mentions',
  withEcho: false,
  people: [],
  ...part,
})

export class Refused extends Error {
  constructor(readonly status: number) {
    super(`${status}`)
  }
}

/** A channel's messages and its threads' behind the routes the phone reads, as JSON. `down`: nothing answers. */
export function fakeServer(count: number) {
  const messages = Array.from({ length: count }, (_, i) => message(i + 1))
  const replies: Message[] = []
  const server = {
    messages,
    replies,
    down: false,
    gone: false,
    changesMax: 200,
    asked: [] as string[],
    rev: () => Math.max(0, ...[...messages, ...replies].map(m => m.rev)),
    say: (part: Partial<Message> = {}) => {
      const next = message(messages.length + 1, { rev: server.rev() + 1, ...part })
      messages.push(next)
      return next
    },
    change(seq: number, part: Partial<Message>) {
      messages[seq - 1] = { ...(messages[seq - 1] as Message), rev: server.rev() + 1, ...part }
    },
    /** A reply to the message at `rootSeq`, which counts it and changes with it, as the server has it. */
    reply(rootSeq: number, part: Partial<Message> = {}, readTo: number | null = null) {
      const root = messages[rootSeq - 1] as Message
      const seq = (root.thread?.lastSeq ?? 0) + 1
      const id = idOf(rootSeq * 1000 + seq)
      const rev = server.rev() + 1
      const next = message(seq, { id, clientId: id, rootId: root.id, rev, ...part })
      replies.push(next)
      const lastReadSeq = root.thread?.lastReadSeq ?? readTo
      server.change(rootSeq, {
        rev,
        thread: {
          replyCount: (root.thread?.replyCount ?? 0) + 1,
          lastSeq: seq,
          lastReplyAt: next.createdAt,
          repliers: [],
          unread: lastReadSeq !== null && lastReadSeq < seq,
          lastReadSeq,
        },
      })
      return next
    },
    async get(path: string): Promise<unknown> {
      server.asked.push(path)
      if (server.down) throw new Error('offline')
      if (server.gone) throw new Refused(404)
      const url = new URL(path, 'https://echo.test')
      return JSON.parse(JSON.stringify(answer(url)))
    },
  }
  function answer(url: URL): unknown {
    const n = (name: string) =>
      url.searchParams.has(name) ? Number(url.searchParams.get(name)) : undefined
    if (url.pathname.endsWith('/changes')) {
      const items = [...messages, ...replies]
        .filter(m => m.rev > (n('since') ?? 0))
        .sort((a, b) => a.rev - b.rev)
      const reset = items.length > server.changesMax
      return { items: reset ? [] : items, rev: server.rev(), reset }
    }
    const rootId = url.pathname.match(/\/messages\/([^/]+)\/thread$/)?.[1]
    if (rootId) {
      const root = messages.find(m => m.id === rootId)
      if (!root) throw new Refused(404)
      return { ...page(replies.filter(m => m.rootId === rootId)), root }
    }
    if (!url.pathname.endsWith('/messages')) return channel({ lastSeq: messages.length })
    return page(messages)

    function page(messages: Message[]) {
      const [before, after, around] = [n('before'), n('after'), n('around')]
      const from =
        around !== undefined
          ? around - 26
          : after !== undefined
            ? after
            : (before ?? messages.length + 1) - 51
      const start = Math.max(0, from)
      const end =
        before !== undefined ? before - 1 : after !== undefined || around ? start + 50 : undefined
      const items = messages.slice(start, end)
      return {
        items,
        hasOlder: start > 0,
        hasNewer: (items.at(-1)?.seq ?? 0) < messages.length,
        rev: server.rev(),
      } satisfies MessagePage
    }
  }
  return server
}

/** The phone's disk, and a cipher that opens nothing sealed for another place. */
export function fakeDisk() {
  const disk = new Map<string, { text: string; at: number }>()
  const phone = {
    disk,
    clock: Date.UTC(2027, 0, 4),
    options: {
      maxAgeMs: 7 * 86_400_000,
      maxBytes: 10_000_000,
      now: () => phone.clock,
      files: {
        all: async () =>
          [...disk].map(([path, { text, at }]) => ({ path, size: text.length, changedAt: at })),
        read: async (path: string) =>
          disk.has(path) ? new TextEncoder().encode(disk.get(path)?.text) : null,
        write: async (path: string, bytes: Uint8Array) => {
          disk.set(path, { text: new TextDecoder().decode(bytes), at: phone.clock })
        },
        folders: async () => [],
        address: (folder: string, kind: string) => `file:///${kind}/${folder}`,
        remove: async (path: string) => {
          for (const name of [...disk.keys()])
            if (!path || name === path || name.startsWith(`${path}/`)) disk.delete(name)
        },
      },
      cipher: {
        seal: async (text: string, label: string) =>
          new TextEncoder().encode(JSON.stringify([label, text])),
        open: async (bytes: Uint8Array, label: string) => {
          const [its, text] = JSON.parse(new TextDecoder().decode(bytes))
          return its === label ? text : null
        },
        dropKey: async () => disk.clear(),
        hash: async (text: string) => Buffer.from(text).toString('hex'),
      },
    },
  }
  return phone
}
