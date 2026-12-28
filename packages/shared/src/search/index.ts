/**
 * Search: contracts. Results are served by the `global-search` plugin (`GET /api/global-search`), from
 * the providers the `messaging` domain declares under `extensions['global-search.providers']`.
 *
 * | Kind      | Matched on                                              | Opens                      |
 * |-----------|---------------------------------------------------------|----------------------------|
 * | `channel` | name, of public channels and those the caller is in     | the channel                |
 * | `person`  | name and email, of the workspace's members              | a direct message with them |
 * | `message` | words and meaning, through the kit's knowledge index    | the message itself         |
 * | `file`    | name                                                    | the message it is in       |
 *
 * - Nothing from a private channel or direct message reaches someone who is not in it now, whatever
 *   their role: not a result, a count, a name or a `degraded` note
 * - Each thread (an original message and its replies) is one document of the index, `domain: 'messaging'`,
 *   with no owner: `source` `threadSource(channelId)`, `externalId` the original's id. A public channel's
 *   is `visibility: 'tenant'`; any other's is `'groups'`, with the channel's own group
 * - `messaging_messages.index_due_rev` marks a thread whose document is behind; migrated rows start
 *   marked, so what was said before search existed is indexed too
 * - A result is checked against the messages themselves, so a deleted message is never shown, even
 *   before its document is rebuilt
 */
/** The domain's id, written out: a contract outside a domain's folder does not import the domain. */
const MESSAGING_ID = 'messaging'
/** What every thread's `source` starts with: the palette's document results leave these out. */
export const THREAD_SOURCE_PREFIX = `${MESSAGING_ID}:`

export const SEARCH_PROVIDERS = {
  channels: `${MESSAGING_ID}:channels`,
  people: `${MESSAGING_ID}:people`,
  messages: `${MESSAGING_ID}:messages`,
  files: `${MESSAGING_ID}:files`,
} as const

/** A plugin's kinds are one namespace, and `global-search` has its own `person`. */
export const SEARCH_KINDS = {
  channel: 'messaging-channel',
  person: 'messaging-person',
  message: 'messaging-message',
  file: 'messaging-file',
} as const

/** A channel's id begins with one of these. The files of private conversations are under the prefix too (`files/knowledge.ts`). */
export const THREAD_SOURCE_PREFIXES = [...'0123456789abcdef'].map(
  digit => `${THREAD_SOURCE_PREFIX}${digit}`
)

export const threadSource = (channelId: string) => `${THREAD_SOURCE_PREFIX}${channelId}`

export const channelHref = (channelId: string) => `/channels/${channelId}`

/** A message in its channel, or in its thread for a reply. */
export function messageHref(message: { channelId: string; rootId: string | null; seq: number }) {
  const query = new URLSearchParams({
    ...(message.rootId && { thread: message.rootId }),
    message: String(message.seq),
  })
  return `${channelHref(message.channelId)}?${query}`
}

/** Opens the direct message with this person, starting it if there is none. */
export const personHref = (userId: string) => `/channels?with=${userId}`
