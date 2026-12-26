/** What the reader may do to a message, by the server's rules. It decides; this is which buttons to show. */
import type { Channel } from '../channels/index'
import type { Message } from './index'

export interface Reader {
  id: string | undefined
  /** Their role in the workspace. */
  role: string | undefined
}

/** The author's own while they are in the channel; an owner or admin deletes anyone's in a public one. */
export function rightsOver(
  message: Pick<Message, 'author'>,
  { kind, isMember }: Pick<Channel, 'kind' | 'isMember'>,
  { id, role }: Reader
) {
  const mine = message.author?.id === id && isMember
  const moderates = kind === 'public' && (role === 'owner' || role === 'admin')
  return { edit: mine, delete: mine || moderates }
}

export const deleteWarning = (message: Pick<Message, 'files'>) =>
  message.files.length
    ? 'Its text and files are removed for everyone, and links to the files stop working. This cannot be undone.'
    : 'Its text is removed for everyone. This cannot be undone.'
