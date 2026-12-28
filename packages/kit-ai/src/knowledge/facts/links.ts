/**
 * App edit (Echo). A key whose value may name an entity of several types (`EntityTypeDeclaration.linksTo`):
 * a person's organisation is a customer, a partner or a competitor. Unlike `refs`, no model is told and no
 * entity is made for it. The value links to the one entity of those types with exactly its name, and stays
 * text where there is none, or more than one.
 */
import type { EntityTypeDeclaration } from '@rocketflare/kit-contracts/ai/knowledge-facts'
import { and, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm'
import { knowledgeEntities, knowledgeFacts } from '../../schema'
import type { AiKnowledgeDatabase } from '../internal/database'
import { valueRefOf } from './values'

type Linking = Pick<EntityTypeDeclaration, 'type' | 'linksTo'>

const linkTypes = (reg: Linking, key: string): readonly string[] =>
  (reg.linksTo as Record<string, readonly string[]> | undefined)?.[key] ?? []

const e = knowledgeEntities
/** Those with exactly this name: never one merged into another, or that became a row of the app's. */
const called = (tenantId: string, types: readonly string[], name: SQL) =>
  and(
    eq(e.tenantId, tenantId),
    inArray(e.type, [...types]),
    isNull(e.mergedInto),
    isNull(e.promotedId),
    sql`(lower(${e.name}) = lower(${name}) or exists (select 1 from unnest(${e.aliases}) a where lower(a) = lower(${name})))`
  )

/** What a value of this key links to, as `value_ref`; null for none. */
export async function linkOf(
  db: AiKnowledgeDatabase,
  tenantId: string,
  reg: Linking | undefined,
  key: string,
  value: unknown
): Promise<string | null> {
  const types = reg ? linkTypes(reg, key) : []
  if (!types.length || typeof value !== 'string') return null
  const found = await db
    .select({ id: e.id, type: e.type })
    .from(e)
    .where(called(tenantId, types, sql`${value.trim()}`))
    .limit(2)
  const [one] = found
  return one && found.length === 1 ? valueRefOf({ kind: 'staging', ...one }) : null
}

/** Links the facts already held that name an entity known only since. Answers each one's new link, by its id. */
export async function linkHeldFacts(
  db: AiKnowledgeDatabase,
  tenantId: string,
  regs: readonly Linking[]
): Promise<Map<string, string>> {
  const linked = new Map<string, string>()
  const f = knowledgeFacts
  for (const reg of regs)
    for (const key of Object.keys(reg.linksTo ?? {})) {
      const theirs = called(tenantId, linkTypes(reg, key), sql`btrim(${f.valueText})`)
      const rows = await db
        .update(f)
        .set({
          valueRef: sql`(select 'staging:' || ${e.type} || ':' || ${e.id} from ${e} where ${theirs})`,
          updatedAt: sql`${f.updatedAt}`,
        })
        .where(
          and(
            eq(f.tenantId, tenantId),
            eq(f.entityType, reg.type),
            eq(f.key, key),
            isNull(f.valueRef),
            sql`(select count(*) from ${e} where ${theirs}) = 1`
          )
        )
        .returning({ id: f.id, valueRef: f.valueRef })
      for (const { id, valueRef } of rows) if (valueRef) linked.set(id, valueRef)
    }
  return linked
}
