/**
 * App edit (Echo). `knowledge_fact_vectors` — each fact that may answer something, embedded, so it is found by
 * what it means and not only by the name of what it is about (`../facts/nearest.ts`).
 *
 * Apart from `knowledge_facts`, whose every read takes the whole row. `words_hash` is of the words that were
 * embedded: a fact whose words changed since, its entity's new name included, is embedded again.
 */
import { EMBEDDING_DIM } from '@rocketflare/kit-contracts/ai/config'
import { tenantRef, timestamps } from '@rocketflare/kit-core/db/internal/columns'
import { tenantIsolation } from '@rocketflare/kit-core/db/internal/rls'
import { tenants } from '@rocketflare/kit-core/org/tables/tenants'
import { index, pgTable, text, uuid, vector } from 'drizzle-orm/pg-core'
import { knowledgeFacts } from './knowledge-facts'

export const knowledgeFactVectors = pgTable(
  'knowledge_fact_vectors',
  {
    factId: uuid('fact_id')
      .primaryKey()
      .references(() => knowledgeFacts.id, { onDelete: 'cascade' }),
    tenantId: tenantRef(tenants),
    wordsHash: text('words_hash').notNull(),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIM }).notNull(),
    /** Another model's vectors are noise to this one's. */
    embeddingModel: text('embedding_model').notNull(),
    ...timestamps(),
  },
  table => [
    index('knowledge_fact_vectors_tenant_idx').on(table.tenantId),
    index('knowledge_fact_vectors_embedding_idx').using(
      'hnsw',
      table.embedding.op('vector_cosine_ops')
    ),
    tenantIsolation('knowledge_fact_vectors'),
  ]
)
