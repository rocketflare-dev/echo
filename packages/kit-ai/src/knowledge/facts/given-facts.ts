/**
 * App edit (Echo). Facts already found, on a stretch of chat already stored: each goes through the checks a
 * reading's do (its type, key and value, and its quote found in the text), asking no model for them. What
 * fails a check is not kept.
 */
import { tenantFeatures } from '@rocketflare/kit-core/features/internal/features'
import type { HostSlice } from '@rocketflare/kit-core/platform/host'
import type { Platform } from '@rocketflare/kit-core/platform/types'
import type { Realtime } from '@rocketflare/kit-core/realtime/internal/realtime'
import { and, eq, gt, inArray, lt, ne } from 'drizzle-orm'
import type { AiConfig } from '../../config'
import { documents, knowledgeFacts } from '../../schema'
import type { AiKnowledgeDatabase } from '../internal/database'
import { type ExtractionReport, extractDocumentFacts, type FactCandidate, KNOWLEDGE_FACTS_FEATURE } from './internal/extract'
import { deleteDocumentsWithFacts, removeFacts } from './remove'

/** Whether the organisation keeps facts at all, asked where there is no person's session to read it from. */
export async function factsAreKept(
  db: AiKnowledgeDatabase,
  cfg: AiConfig,
  host: HostSlice<'features'>,
  tenantId: string
): Promise<boolean> {
  return (await tenantFeatures(db, cfg, host, tenantId)).includes(KNOWLEDGE_FACTS_FEATURE)
}

export type GivenFact = Omit<FactCandidate, 'confidence'>

export async function keepGivenFacts(
  db: AiKnowledgeDatabase,
  cfg: AiConfig,
  platform: Pick<Platform, 'ai'>,
  host: HostSlice<'features'>,
  input: { tenantId: string; documentId: string; facts: readonly GivenFact[] },
  realtime?: Realtime
): Promise<Pick<ExtractionReport, 'status' | 'reason' | 'factIds'>> {
  const { tenantId, documentId } = input
  const given = input.facts.map(fact => ({ ...fact, confidence: 1 }))
  const { status, reason, factIds } = await extractDocumentFacts(
    db,
    cfg,
    platform,
    host,
    { tenantId, documentId, given },
    { realtime }
  )
  return { status, reason, factIds }
}

const ofDocument = (tenantId: string, documentId: string) =>
  and(eq(knowledgeFacts.tenantId, tenantId), eq(knowledgeFacts.documentId, documentId))

/** The facts whose quote touches these characters of a stretch, and what they had set aside put right. */
export const removeFactsReadAt = (
  db: AiKnowledgeDatabase,
  tenantId: string,
  documentId: string,
  { start, end }: { start: number; end: number }
): Promise<number> =>
  removeFacts(
    db,
    tenantId,
    and(
      ofDocument(tenantId, documentId),
      lt(knowledgeFacts.charStart, end),
      gt(knowledgeFacts.charEnd, start)
    )
  )

/** After a stretch's text was written again: a fact keeps its place in it, or goes where nobody says it now. */
export async function keepFactsStillSaid(
  db: AiKnowledgeDatabase,
  tenantId: string,
  documentId: string,
  text: string
): Promise<void> {
  const facts = await db
    .select({ id: knowledgeFacts.id, quote: knowledgeFacts.quote })
    .from(knowledgeFacts)
    .where(and(ofDocument(tenantId, documentId), ne(knowledgeFacts.sourceKind, 'person')))
  for (const { id, quote } of facts) {
    const at = quote ? text.indexOf(quote) : -1
    if (at < 0) await removeFacts(db, tenantId, eq(knowledgeFacts.id, id))
    else
      await db
        .update(knowledgeFacts)
        .set({ charStart: at, charEnd: at + quote.length })
        .where(and(eq(knowledgeFacts.tenantId, tenantId), eq(knowledgeFacts.id, id)))
  }
}

export async function deleteStretchDocuments(
  db: AiKnowledgeDatabase,
  tenantId: string,
  ids: readonly string[]
): Promise<void> {
  await deleteDocumentsWithFacts(db, tenantId, inArray(documents.id, [...ids]))
}
