/** What a report is called, who may make one, and who will see it. Pure. */
import type { Message } from '@rocketflare/shared/messages/index'

/** Anyone's but one's own, Echo's included, while there is something to report. */
export const mayReport = (
  { author, echo, deletedAt }: Pick<Message, 'author' | 'echo' | 'deletedAt'>,
  me: string
) => deletedAt === null && echo?.state !== 'thinking' && (echo !== null || author?.id !== me)

export const reportTitle = ({ echo }: Pick<Message, 'echo'>) =>
  echo ? 'Report this answer' : 'Report message'

export function whoSees({ author, echo }: Pick<Message, 'author' | 'echo'>): string {
  const seen =
    'Your workspace’s owners and admins, and the people who run this Echo, will see this message and your note. They cannot see the rest of the conversation.'
  return !echo && author?.name ? `${seen} ${author.name} is not told.` : seen
}

export const REPORTED = 'Reported. We’ll email you when it has been looked at.'
