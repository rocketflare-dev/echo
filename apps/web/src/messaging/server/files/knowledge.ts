/**
 * A file sent in a message, added to the Knowledge base (docs/app/knowledge.md): a copy, indexed by the kit.
 *
 * From a public channel it is an ordinary document of the workspace. From a private conversation it joins
 * messaging's own collection, shared with the conversation's hidden group, so the rule that guards threads
 * guards it too: only the people in it now, whatever anyone's role, and not whoever added it once they leave.
 */
import { ApiError } from '@rocketflare/kit-sdk/errors'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { deleteIngestedDocument, ingestDocumentFile } from '@rocketflare/kit-sdk/knowledge'
import { documents, files } from '@rocketflare/kit-sdk/schema-symbols'
import type { PluginContext } from '@rocketflare/kit-sdk/types'
import {
  type FileKnowledge,
  isKnowledgeFile,
  KNOWLEDGE_FILE_MAX_BYTES,
  PUBLIC_FILE_SOURCE,
  privateFileSource,
} from '@rocketflare/shared/files/knowledge'
import { MESSAGING_CHANNEL_SUBJECT, MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { messagingChannels, messagingFiles } from '../../db/schema'
import { joinedChannel } from '../access'
import { ensureAccessGroup } from '../access-group'
import { openDocuments } from '../echo/documents'
import { refuseGuest } from '../guests/rules'
import type { Db } from '../store'
import { messageFileOwner } from './access'

/** The file, for someone who may read it, once it is in a message; else the 404 an absent one gives. */
async function sentFile(ctx: RequestCtx) {
  ctx.guard('read', MESSAGING_CHANNEL_SUBJECT)
  refuseGuest(ctx, 'The Knowledge base belongs to the workspace’s own people')
  const id = ctx.uuid('id')
  const [allowed, [file]] = await Promise.all([
    messageFileOwner.canRead(ctx.db, ctx.scope, id),
    ctx.db
      .select({
        id: files.id,
        key: files.key,
        name: messagingFiles.name,
        contentType: files.contentType,
        sizeBytes: files.sizeBytes,
        senderId: files.ownerUserId,
        channelId: messagingFiles.channelId,
        kind: messagingChannels.kind,
        isCommunity: messagingChannels.isCommunity,
      })
      .from(messagingFiles)
      .innerJoin(files, and(eq(files.id, messagingFiles.fileId), eq(files.tenantId, ctx.tenantId)))
      .innerJoin(
        messagingChannels,
        and(
          eq(messagingChannels.tenantId, messagingFiles.tenantId),
          eq(messagingChannels.id, messagingFiles.channelId)
        )
      )
      .where(
        and(
          eq(messagingFiles.tenantId, ctx.tenantId),
          eq(messagingFiles.fileId, id),
          isNotNull(messagingFiles.messageId)
        )
      )
      .limit(1),
  ])
  if (!allowed || !file) ctx.notFound('File not found')
  return file
}
type SentFile = Awaited<ReturnType<typeof sentFile>>

/** A community channel's file is read without joining; only those in it change what Echo knows from it. */
async function requireInCommunity(ctx: RequestCtx, file: SentFile) {
  if (file.isCommunity) await joinedChannel(ctx, file.channelId)
}

const sourceOf = (file: Pick<SentFile, 'kind' | 'channelId'>) =>
  file.kind === 'public' ? PUBLIC_FILE_SOURCE : privateFileSource(file.channelId)

async function stateOf(ctx: RequestCtx, file: SentFile): Promise<FileKnowledge> {
  const [document] = await ctx.db
    .select({ id: documents.id, addedBy: documents.ownerUserId })
    .from(documents)
    .where(
      and(
        eq(documents.tenantId, ctx.tenantId),
        eq(documents.source, sourceOf(file)),
        eq(documents.externalId, file.id)
      )
    )
    .limit(1)
  const { open } = await openDocuments(
    ctx.db,
    { ...ctx.scope, conversationFiles: true },
    document ? [document.id] : []
  )
  return {
    readers: file.kind === 'public' ? 'workspace' : 'conversation',
    added: Boolean(document),
    documentId: open[0]?.id ?? null,
    mayRemove: Boolean(document) && [document?.addedBy, file.senderId].includes(ctx.userId),
  }
}

export const readFileKnowledge = async (ctx: RequestCtx) => stateOf(ctx, await sentFile(ctx))

export async function addFileKnowledge(ctx: RequestCtx): Promise<FileKnowledge> {
  const file = await sentFile(ctx)
  await requireInCommunity(ctx, file)
  ctx.guard('create', 'Document')
  if (!isKnowledgeFile(file))
    throw new ApiError(
      415,
      'The Knowledge base cannot read this kind of file',
      'unsupported_media_type'
    )
  if (file.sizeBytes > KNOWLEDGE_FILE_MAX_BYTES)
    throw new ApiError(413, 'This file is too large for the Knowledge base', 'file_too_large')
  const before = await stateOf(ctx, file)
  if (before.added) return before
  const original = await ctx.storage().get(file.key)
  if (!original) ctx.notFound('File not found')
  const source = sourceOf(file)
  const readers =
    file.kind === 'public'
      ? { visibility: 'tenant' as const }
      : {
          domain: MESSAGING_ID,
          visibility: 'groups' as const,
          groupIds: [
            await ctx.db.transaction(tx => ensureAccessGroup(tx, ctx.tenantId, file.channelId)),
          ],
        }
  await ingestDocumentFile(ctx, {
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    source,
    externalId: file.id,
    title: file.name.replace(/(.)\.[^.]+$/, '$1').slice(0, 200),
    filename: file.name,
    file: new Blob([await new Response(original.body).arrayBuffer()], { type: file.contentType }),
    ...readers,
  })
  // Its message was deleted meanwhile: that deletion ran before there was a document to find.
  const [still] = await ctx.db
    .select({ id: messagingFiles.fileId })
    .from(messagingFiles)
    .where(and(eq(messagingFiles.tenantId, ctx.tenantId), eq(messagingFiles.fileId, file.id)))
  if (!still) {
    await deleteIngestedDocument(ctx, { tenantId: ctx.tenantId, source, externalId: file.id })
    ctx.notFound('File not found')
  }
  return stateOf(ctx, file)
}

export async function removeFileKnowledge(ctx: RequestCtx): Promise<FileKnowledge> {
  const file = await sentFile(ctx)
  await requireInCommunity(ctx, file)
  const { added, mayRemove } = await stateOf(ctx, file)
  if (added && !mayRemove)
    throw new ApiError(403, 'Only who added or sent this file may take it out', 'forbidden')
  await deleteIngestedDocument(ctx, {
    tenantId: ctx.tenantId,
    source: sourceOf(file),
    externalId: file.id,
  })
  return stateOf(ctx, file)
}

/** The files' message is going, and what was added from it goes too. In the transaction that deletes it. */
export async function forgetFiles(
  tx: Db,
  ctx: PluginContext & Pick<RequestCtx, 'tenantId'>,
  fileIds: string[]
): Promise<void> {
  if (!fileIds.length) return
  const { tenantId } = ctx
  const channels = await tx
    .select({ id: messagingFiles.fileId, channelId: messagingFiles.channelId })
    .from(messagingFiles)
    .where(and(eq(messagingFiles.tenantId, tenantId), inArray(messagingFiles.fileId, fileIds)))
  const sources = new Set([
    PUBLIC_FILE_SOURCE,
    ...channels.map(({ channelId }) => privateFileSource(channelId)),
  ])
  const added = await tx
    .select({ source: documents.source, externalId: documents.externalId })
    .from(documents)
    .where(
      and(
        eq(documents.tenantId, tenantId),
        inArray(documents.source, [...sources]),
        inArray(documents.externalId, fileIds)
      )
    )
  for (const { source, externalId } of added)
    if (source && externalId)
      await deleteIngestedDocument({ ...ctx, db: tx }, { tenantId, source, externalId })
}
