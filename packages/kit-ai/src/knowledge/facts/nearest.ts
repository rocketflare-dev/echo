/**
 * App edit (Echo). Facts found by meaning: "who runs Tessel?" finds "Tessel, chief executive: Nora Field".
 *
 * - A fact's vector is of its words as a sentence: what it is about, the kind of thing that is, the key, the
 *   value, and the quote it was read from
 * - They are made after a document's facts are read (`indexFacts`), and before a search for whatever has none
 *   yet: facts from before this existed, a value a person typed, a renamed entity, a changed model. An admin
 *   has them all made again in Settings → Facts, by the `knowledge.reindex-facts` job
 * - A search answers the nearest and never says they are near enough: whoever asked judges that. It reads
 *   through `visibleFactsWhere`, as every fact read does, and with no embedder it finds nothing
 */
import { ANSWERABLE_FACT_STATES, type FactState } from '@rocketflare/kit-contracts/ai/knowledge-facts'
import { KNOWLEDGE_USAGE_FEATURES } from '@rocketflare/kit-contracts/ai/usage'
import type { AccessScope } from '@rocketflare/kit-core/permissions/internal/access'
import type { Platform } from '@rocketflare/kit-core/platform/types'
import { and, count, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import type { AiConfig } from '../../config'
import { AiNotConfiguredError } from '../../models/internal/errors'
import { type ResolvedEmbeddings, resolveEmbeddings } from '../../models/internal/resolve'
import { documents, knowledgeEntities, knowledgeFacts, knowledgeFactVectors } from '../../schema'
import { embedCounted, recordKnowledgeUsage } from '../../spend/usage'
import type { AiKnowledgeDatabase } from '../internal/database'
import { vectorLiteral } from '../internal/retrieval'
import { stateInViewSql } from './facts-sql'
import { entityNames, type ReadFact, refKey, selectFacts, viewState, visibleFactsWhere } from './internal/facts-read'

/** Embedded in one go. A search waits for one such go at most. */
const BATCH = 100
/** After a reading: a long document's facts, and some from before facts were embedded. */
export const INDEX_MAX = 1000
const QUERY_MAX = 1000

/** `Tessel (partner), chief executive: Nora Field. Nora Field is the CEO of Tessel`. */
const wordsSql = sql<string>`left(concat(
  coalesce(${knowledgeEntities.name} || ' ', ''),
  '(', replace(regexp_replace(${knowledgeFacts.entityType}, '^.*[.]', ''), '_', ' '), '), ',
  replace(${knowledgeFacts.key}, '_', ' '), ': ', ${knowledgeFacts.valueText},
  case when ${knowledgeFacts.quote} = '' then '' else '. ' || ${knowledgeFacts.quote} end), 2000)`

const itsEntity = and(
  eq(knowledgeEntities.tenantId, knowledgeFacts.tenantId),
  sql`${knowledgeEntities.id} = (case when ${knowledgeFacts.entityKind} = 'staging' then ${knowledgeFacts.entityId}::uuid end)`
)

async function embedderOf(
  db: AiKnowledgeDatabase,
  cfg: AiConfig,
  platform: Pick<Platform, 'ai'>,
  tenantId: string
): Promise<ResolvedEmbeddings | null> {
  try {
    return await resolveEmbeddings(db, cfg, platform, tenantId)
  } catch (err) {
    if (err instanceof AiNotConfiguredError) return null
    throw err
  }
}

async function embed(
  db: AiKnowledgeDatabase,
  embedder: ResolvedEmbeddings,
  tenantId: string,
  userId: string | null,
  texts: string[]
): Promise<number[][]> {
  const { vectors, inputTokens } = await embedCounted(embedder.client, texts)
  await recordKnowledgeUsage(db, [
    {
      tenantId,
      userId,
      feature: KNOWLEDGE_USAGE_FEATURES.embeddings,
      provider: embedder.provider,
      model: embedder.model,
      inputTokens,
    },
  ])
  return vectors
}

/** May answer something, and has no vector of its present words by this model. */
const stale = (tenantId: string, model: string) =>
  and(
    eq(knowledgeFacts.tenantId, tenantId),
    inArray(knowledgeFacts.state, [...ANSWERABLE_FACT_STATES]),
    or(
      isNull(knowledgeFactVectors.factId),
      ne(knowledgeFactVectors.embeddingModel, model),
      sql`${knowledgeFactVectors.wordsHash} <> md5(${wordsSql})`
    )
  )
const itsVector = and(
  eq(knowledgeFactVectors.factId, knowledgeFacts.id),
  eq(knowledgeFactVectors.tenantId, knowledgeFacts.tenantId)
)

/** For Settings → Facts: how many facts may answer something, and how many of them meaning does not find yet. */
export async function countIndexedFacts(
  db: AiKnowledgeDatabase,
  tenantId: string,
  model: string | null
): Promise<{ total: number; stale: number }> {
  const [[all], [late]] = await Promise.all([
    db
      .select({ n: count() })
      .from(knowledgeFacts)
      .where(
        and(
          eq(knowledgeFacts.tenantId, tenantId),
          inArray(knowledgeFacts.state, [...ANSWERABLE_FACT_STATES])
        )
      ),
    model === null
      ? []
      : db
          .select({ n: count() })
          .from(knowledgeFacts)
          .leftJoin(knowledgeEntities, itsEntity)
          .leftJoin(knowledgeFactVectors, itsVector)
          .where(stale(tenantId, model)),
  ])
  return { total: all?.n ?? 0, stale: late?.n ?? 0 }
}

/** Every fact is to be embedded again. Until it is, its old vector still finds it. */
export async function forgetIndexedWords(db: AiKnowledgeDatabase, tenantId: string): Promise<void> {
  await db
    .update(knowledgeFactVectors)
    .set({ wordsHash: '' })
    .where(eq(knowledgeFactVectors.tenantId, tenantId))
}

/** Embeds up to `max` of the organisation's facts that have no vector of their present words. `false`: more are left. */
async function catchUp(
  db: AiKnowledgeDatabase,
  embedder: ResolvedEmbeddings,
  tenantId: string,
  max: number
): Promise<boolean> {
  const v = knowledgeFactVectors
  for (let left = max; left > 0; left -= BATCH) {
    const missing = await db
      .select({ id: knowledgeFacts.id, words: wordsSql, hash: sql<string>`md5(${wordsSql})` })
      .from(knowledgeFacts)
      .leftJoin(knowledgeEntities, itsEntity)
      .leftJoin(v, itsVector)
      .where(stale(tenantId, embedder.model))
      .limit(Math.min(BATCH, left))
    if (!missing.length) return true
    const vectors = await embed(
      db,
      embedder,
      tenantId,
      null,
      missing.map(one => one.words)
    )
    const rows = missing.flatMap(({ id, hash }, i) => {
      const embedding = vectors[i]
      return embedding
        ? [{ factId: id, tenantId, wordsHash: hash, embedding, embeddingModel: embedder.model }]
        : []
    })
    // The model gave nothing for any of them: asking again would not end.
    if (!rows.length) return true
    await db
      .insert(v)
      .values(rows)
      .onConflictDoUpdate({
        target: v.factId,
        set: {
          wordsHash: sql`excluded.words_hash`,
          embedding: sql`excluded.embedding`,
          embeddingModel: sql`excluded.embedding_model`,
        },
      })
    if (missing.length < BATCH) return true
  }
  return false
}

/** One `knowledge.reindex-facts` message's worth. Throws, so that the queue tries again. */
export async function reindexFacts(
  db: AiKnowledgeDatabase,
  cfg: AiConfig,
  platform: Pick<Platform, 'ai'>,
  tenantId: string,
  max = INDEX_MAX
): Promise<'done' | 'more'> {
  const embedder = await embedderOf(db, cfg, platform, tenantId)
  return !embedder || (await catchUp(db, embedder, tenantId, max)) ? 'done' : 'more'
}

/** Best effort: what fails here is embedded before the next search. */
export async function indexFacts(
  db: AiKnowledgeDatabase,
  cfg: AiConfig,
  platform: Pick<Platform, 'ai'>,
  tenantId: string,
  max = INDEX_MAX
): Promise<void> {
  try {
    const embedder = await embedderOf(db, cfg, platform, tenantId)
    if (embedder) await catchUp(db, embedder, tenantId, max)
  } catch (err) {
    // The kind of failure alone: a message could carry a fact's words.
    console.warn(
      JSON.stringify({
        msg: 'knowledge facts not embedded',
        tenantId,
        error: err instanceof Error ? err.name : 'unknown',
      })
    )
  }
}

/** The facts nearest in meaning that this reader may see and that may answer, nearest first. */
export async function nearestFacts(
  db: AiKnowledgeDatabase,
  cfg: AiConfig,
  platform: Pick<Platform, 'ai'>,
  scope: AccessScope,
  query: string,
  { limit, minScore = 0 }: { limit: number; minScore?: number }
): Promise<{ fact: ReadFact; score: number }[]> {
  const { tenantId } = scope
  const text = query.trim().slice(0, QUERY_MAX)
  if (!text) return []
  const embedder = await embedderOf(db, cfg, platform, tenantId)
  if (!embedder) return []
  const [[vector]] = await Promise.all([
    embed(db, embedder, tenantId, scope.userId, [text]),
    indexFacts(db, cfg, platform, tenantId, BATCH),
  ])
  if (!vector) return []
  const v = knowledgeFactVectors
  const literal = vectorLiteral(vector)
  const near = await db.transaction(async tx => {
    await tx.execute(sql`set local hnsw.iterative_scan = relaxed_order`)
    return tx
      .select({
        id: v.factId,
        score: sql<number>`(1 - (${v.embedding} <=> ${literal}::vector))::float8`,
      })
      .from(v)
      .innerJoin(knowledgeFacts, eq(knowledgeFacts.id, v.factId))
      .innerJoin(
        documents,
        and(eq(documents.id, knowledgeFacts.documentId), eq(documents.tenantId, tenantId))
      )
      .where(
        and(
          eq(v.tenantId, tenantId),
          eq(v.embeddingModel, embedder.model),
          visibleFactsWhere(scope),
          stateInViewSql(scope, ANSWERABLE_FACT_STATES)
        )
      )
      .orderBy(sql`${v.embedding} <=> ${literal}::vector`)
      .limit(limit)
  })
  const wanted = near.filter(one => Number(one.score) >= minScore)
  if (!wanted.length) return []
  const facts = await selectFacts(
    db,
    scope,
    inArray(
      knowledgeFacts.id,
      wanted.map(one => one.id)
    )
  )
  const byId = new Map(facts.map(fact => [fact.row.id, fact]))
  return wanted.flatMap(({ id, score }) => {
    const fact = byId.get(id)
    return fact ? [{ fact, score: Number(score) }] : []
  })
}

/** A fact as the app shows one: named, and in this reader's view. */
export interface NamedFact {
  id: string
  about: { type: string; id: string; name: string }
  key: string
  valueText: string
  quote: string
  state: FactState
  /** `chat`: read from what people said, and `documentId` is then no document anybody opens. */
  sourceKind: string
  documentId: string
  charStart: number | null
  at: Date
}

async function named(
  db: AiKnowledgeDatabase,
  scope: AccessScope,
  facts: readonly ReadFact[]
): Promise<NamedFact[]> {
  const refOf = ({ row }: ReadFact) => ({
    kind: row.entityKind,
    type: row.entityType,
    id: row.entityId,
  })
  const names = await entityNames(db, [], scope, facts.map(refOf))
  return facts.flatMap(fact => {
    const { row } = fact
    const name = names.get(refKey(refOf(fact)))
    if (!name) return []
    return {
      id: row.id,
      about: { type: row.entityType, id: row.entityId, name },
      key: row.key,
      valueText: row.valueText,
      quote: row.quote,
      state: viewState(fact),
      sourceKind: row.sourceKind,
      documentId: row.documentId,
      charStart: row.charStart,
      at: row.observedAt,
    }
  })
}

/** {@link nearestFacts} for code outside the kit. */
export const findFacts = async (
  db: AiKnowledgeDatabase,
  cfg: AiConfig,
  platform: Pick<Platform, 'ai'>,
  scope: AccessScope,
  query: string,
  options: { limit: number; minScore?: number }
): Promise<NamedFact[]> =>
  named(
    db,
    scope,
    (await nearestFacts(db, cfg, platform, scope, query, options)).map(one => one.fact)
  )

/** Those of `ids` this reader may see, in whatever state they are in now. */
export const factsById = async (
  db: AiKnowledgeDatabase,
  scope: AccessScope,
  ids: readonly string[]
): Promise<NamedFact[]> =>
  ids.length
    ? named(db, scope, await selectFacts(db, scope, inArray(knowledgeFacts.id, [...ids])))
    : []
