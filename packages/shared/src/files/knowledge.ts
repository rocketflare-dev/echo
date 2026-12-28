/**
 * A file sent in a message, in the Knowledge base: contracts (docs/app/knowledge.md).
 *
 * - `GET` `/api/messaging/files/:id/knowledge` says whether it is there, `POST` adds it, `DELETE` takes it out
 * - Whoever may read the file may add it, and may add documents at all. Pictures and unsent files are refused
 * - Nobody chooses who may read it: from a public channel, the whole workspace; from a private channel or a
 *   direct message, the people in it at that moment, and no owner or admin beyond them
 * - Whoever added it or sent the file may take it out. It goes when its message is deleted
 */
import {
  DOCUMENT_UPLOAD_MAX_BYTES,
  resolveDocumentUploadType,
} from '@rocketflare/kit-contracts/ai/embeddings'
import { z } from 'zod'
import { isInlineImage, type MessageFile } from './index'

export const KNOWLEDGE_FILE_MAX_BYTES = DOCUMENT_UPLOAD_MAX_BYTES

/** The `source` of a public channel's file: an ordinary document of the workspace. */
export const PUBLIC_FILE_SOURCE = 'conversation-file'
/** Of a private conversation's, which only its members read. The kit knows it as `CONVERSATION_FILE_PREFIX`. */
const PRIVATE_FILE_PREFIX = 'messaging:shared-file:'
export const privateFileSource = (channelId: string) => `${PRIVATE_FILE_PREFIX}${channelId}`
export const isPrivateFileSource = (source: string | null) =>
  Boolean(source?.startsWith(PRIVATE_FILE_PREFIX))

export const isKnowledgeFile = ({ name, contentType }: Pick<MessageFile, 'name' | 'contentType'>) =>
  !isInlineImage(contentType) && resolveDocumentUploadType(name, contentType) !== null

export const fileKnowledgeSchema = z.object({
  /** Who may read it there: the workspace, or the people in this conversation. */
  readers: z.enum(['workspace', 'conversation']),
  added: z.boolean(),
  /** When it is there and this reader may open it. */
  documentId: z.uuid().nullable(),
  mayRemove: z.boolean(),
})
export type FileKnowledge = z.infer<typeof fileKnowledgeSchema>

export const fileKnowledgeUrl = (fileId: string) => `/api/messaging/files/${fileId}/knowledge`
