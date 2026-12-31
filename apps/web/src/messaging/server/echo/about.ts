/**
 * The one message a question to Echo is about (`@rocketflare/shared/ask-about`): checked when it is
 * asked, shown above the question, and what a follow-up is still about.
 */
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import { ABOUT_TEXT_MAX, type About } from '@rocketflare/shared/ask-about/index'
import { ECHO_MENTION } from '@rocketflare/shared/at-echo/index'
import { authorName } from '@rocketflare/shared/messages/words'
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import { messagingMessages } from '../../db/schema'
import { plainText } from '../search/text'
import { type Db, inChannel } from '../store'

const m = messagingMessages

/** Is this message in this thread, and still there? */
export async function isInThread(
  tx: Db,
  ctx: PersonCtx,
  channelId: string,
  { id, rootId }: { id: string; rootId: string }
): Promise<boolean> {
  const [found] = await tx
    .select({ id: m.id })
    .from(m)
    .where(
      and(
        inChannel(ctx.tenantId, channelId),
        eq(m.id, id),
        or(eq(m.id, rootId), eq(m.rootId, rootId)),
        isNull(m.deletedAt)
      )
    )
  return Boolean(found)
}

/** In place of the words of a private message of somebody else's. */
const PRIVATE_ELSEWHERE = 'A private reply'

/** The questions about this message are to be read again: it changed, and they show its words. True when there are any. */
export async function touchQuestionsAbout(
  tx: Db,
  ctx: Pick<RequestCtx, 'tenantId'>,
  channelId: string,
  id: string,
  rev: number
): Promise<boolean> {
  const touched = await tx
    .update(m)
    .set({ rev })
    .where(and(inChannel(ctx.tenantId, channelId), eq(m.echoAboutId, id)))
    .returning({ id: m.id })
  return touched.length > 0
}

/** What questions of these ids are about, by the id asked about. The caller reads the questions already. */
export async function aboutsOf(db: Db, ctx: PersonCtx, ids: string[]): Promise<Map<string, About>> {
  if (!ids.length) return new Map()
  const found = await db
    .select({
      id: m.id,
      rootId: m.rootId,
      seq: m.seq,
      body: m.body,
      deletedAt: m.deletedAt,
      echo: m.echoState,
      privateTo: m.privateToUserId,
      author: { name: users.name },
      authorId: m.authorUserId,
    })
    .from(m)
    .leftJoin(users, eq(users.id, m.authorUserId))
    .where(and(eq(m.tenantId, ctx.tenantId), inArray(m.id, ids)))
  const asText = await plainText(
    db,
    ctx.tenantId,
    found.map(row => row.body)
  )
  return new Map(
    found.map(({ id, rootId, seq, body, deletedAt, echo, author, privateTo, authorId }) => [
      id,
      {
        id,
        rootId,
        seq,
        author: authorName({ author, echo: echo ? {} : null }),
        authorId,
        text:
          privateTo && privateTo !== ctx.userId
            ? PRIVATE_ELSEWHERE
            : asText(body).slice(0, ABOUT_TEXT_MAX),
        deleted: deletedAt !== null,
      },
    ])
  )
}

/**
 * What a question is about: what it names or, for a follow-up that does not mention Echo, what the
 * asker's last question in the thread named.
 */
export async function aboutIdOf(
  db: Db,
  tenantId: string,
  question: {
    channelId: string
    rootId: string | null
    seq: number
    body: string
    userId: string
    echoAboutId: string | null
  }
): Promise<string | null> {
  const { channelId, rootId, seq, body, userId, echoAboutId } = question
  if (echoAboutId || !rootId || body.includes(ECHO_MENTION)) return echoAboutId
  const [last] = await db
    .select({ aboutId: m.echoAboutId })
    .from(m)
    .where(
      and(
        inChannel(tenantId, channelId),
        eq(m.rootId, rootId),
        eq(m.authorUserId, userId),
        lt(m.seq, seq),
        isNull(m.deletedAt),
        or(isNotNull(m.echoAboutId), sql`position(${ECHO_MENTION} in ${m.body}) > 0`)
      )
    )
    .orderBy(desc(m.seq))
    .limit(1)
  return last?.aboutId ?? null
}
