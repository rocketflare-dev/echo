/** Messages as plain text: no marks, and each person a message mentions by name instead of by id. */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { CHANNEL_MENTION } from '@rocketflare/shared/mentions/index'
import { plainWords } from '@rocketflare/shared/messages/format'
import { and, eq, inArray } from 'drizzle-orm'
import { belongsToWorkspace } from '../access'
import { knownTo } from '../guests/rules'
import { mentionsIn } from '../mentions/parse'
import type { Db } from '../store'

/**
 * Answers a function giving a body's text. An id that is nobody in this workspace is left out, and with a
 * `reader` who is a guest, anyone they share no conversation with. Where a link with words of its own leads is
 * said beside them, unless `addresses` is off.
 */
export async function plainText(
  db: Db,
  tenantId: string,
  bodies: string[],
  reader?: Pick<RequestCtx, 'db' | 'tenantId' | 'userId'>,
  addresses = true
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
            belongsToWorkspace,
            reader ? knownTo(reader, tenantUsers.userId) : undefined
          )
        )
    : []
  const names = new Map(people.map(person => [person.id, person.name]))
  return body =>
    plainWords(
      body,
      mention => {
        if (mention.kind === 'channel') return CHANNEL_MENTION.slice(1, -1)
        if (mention.kind === 'echo') return ''
        const name = names.get(mention.userId)
        return name ? `@${name}` : ''
      },
      addresses
    ).trim()
}
