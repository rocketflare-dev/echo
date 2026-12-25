/** Messages as plain text: each person a message mentions by name instead of by id. */
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { CHANNEL_MENTION, splitMentions } from '@rocketflare/shared/mentions/index'
import { and, eq, inArray } from 'drizzle-orm'
import { belongsToWorkspace } from '../access'
import { mentionsIn } from '../mentions/parse'
import type { Db } from '../store'

/** Answers a function giving a body's text. An id that is nobody in this workspace is left out. */
export async function plainText(
  db: Db,
  tenantId: string,
  bodies: string[]
): Promise<(body: string) => string> {
  const ids = [...new Set(bodies.flatMap(body => mentionsIn(body).people))]
  const people = ids.length
    ? await db
        .select({ id: users.id, name: users.name })
        .from(tenantUsers)
        .innerJoin(users, eq(users.id, tenantUsers.userId))
        .where(
          and(
            eq(tenantUsers.tenantId, tenantId),
            inArray(tenantUsers.userId, ids),
            belongsToWorkspace
          )
        )
    : []
  const names = new Map(people.map(person => [person.id, person.name]))
  return body =>
    splitMentions(body)
      .map(part => {
        if (part.kind === 'text') return part.text
        if (part.kind === 'channel') return CHANNEL_MENTION.slice(1, -1)
        if (part.kind === 'echo') return ''
        const name = names.get(part.userId)
        return name ? `@${name}` : ''
      })
      .join('')
      .trim()
}
