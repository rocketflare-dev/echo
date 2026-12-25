/**
 * The files chosen for one channel's or thread's message box. Kept in the query cache beside the
 * draft, so they and their uploads outlast a move to another channel.
 */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  isInlineImage,
  MESSAGE_FILE_MAX_BYTES,
  MESSAGE_FILE_TARGET,
  MESSAGE_FILES_MAX,
  type MessageFile,
  messageFileFieldsSchema,
  messageFileSchema,
} from '@rocketflare/shared/files/index'
import { MESSAGING_MESSAGES_ENTITY } from '@rocketflare/shared/messaging/index'
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'

export interface Attachment {
  key: string
  source: File
  /** An image's own bytes, shown while it is in the box. */
  preview?: string
  status: 'uploading' | 'done' | 'failed'
  /** Once uploaded. */
  file?: MessageFile
  reason?: string
}

export interface Attachments {
  items: Attachment[]
  /** Why the last files chosen were not all taken, a line each. */
  refused: string[]
}

const NONE: Attachments = { items: [], refused: [] }
const LIMIT = `${MESSAGE_FILE_MAX_BYTES / (1024 * 1024)} MB`

/** The name sent with the upload: some sources give a file none. */
const nameOf = (file: File) => file.name.trim() || 'file'
const namedWell = (file: File) => messageFileFieldsSchema.shape.name.safeParse(nameOf(file)).success

const keyOf = (channelId: string, rootId: string | null) =>
  [MESSAGING_MESSAGES_ENTITY, 'attachments', channelId, rootId ?? 'channel'] as const

/** One message box. */
export interface Box {
  client: QueryClient
  channelId: string
  rootId: string | null
}

export const attachmentsOf = ({ client, channelId, rootId }: Box) =>
  client.getQueryData<Attachments>(keyOf(channelId, rootId)) ?? NONE

const change = (box: Box, next: (held: Attachments) => Attachments) =>
  box.client.setQueryData<Attachments>(keyOf(box.channelId, box.rootId), held => next(held ?? NONE))

/** Nothing happens for a file that has since been removed. */
const changeOne = (box: Box, key: string, patch: Partial<Attachment>) =>
  change(box, held => ({
    ...held,
    items: held.items.map(one => (one.key === key ? { ...one, ...patch } : one)),
  }))

/** An image's size in pixels, so the list can hold its place. */
async function pixelsOf(file: File) {
  if (!isInlineImage(file.type) || typeof createImageBitmap !== 'function') return {}
  try {
    const image = await createImageBitmap(file)
    const { width, height } = image
    image.close()
    const fits = (n: number) => n >= 1 && n <= 50_000
    return fits(width) && fits(height) ? { width, height } : {}
  } catch {
    return {}
  }
}

async function upload(box: Box, { key, source }: Attachment) {
  changeOne(box, key, { status: 'uploading', reason: undefined })
  try {
    const fields = {
      channelId: box.channelId,
      name: nameOf(source),
      ...(await pixelsOf(source)),
    }
    const file = await api.upload(MESSAGE_FILE_TARGET, source, {
      fields,
      schema: messageFileSchema,
      // Said on the file itself.
      showErrorToast: false,
    })
    changeOne(box, key, { status: 'done', file })
  } catch (error) {
    changeOne(box, key, { status: 'failed', reason: (error as Error).message })
  }
}

/** Take what fits and refuse the rest by name; each one taken starts uploading at once. */
export function addFiles(box: Box, files: Iterable<File>) {
  const refused: string[] = []
  const taken: Attachment[] = []
  let count = attachmentsOf(box).items.length
  for (const source of files) {
    if (source.size > MESSAGE_FILE_MAX_BYTES)
      refused.push(`${source.name} is too large. A file can be up to ${LIMIT}.`)
    else if (source.size === 0) refused.push(`${source.name} is empty.`)
    else if (!namedWell(source))
      refused.push(
        `${source.name} was not added. Rename it: a file name can be up to 255 characters, with no slashes.`
      )
    else if (count >= MESSAGE_FILES_MAX)
      refused.push(`${source.name} was not added. A message holds ${MESSAGE_FILES_MAX} files.`)
    else {
      count += 1
      const preview =
        isInlineImage(source.type) && typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(source)
          : undefined
      taken.push({ key: crypto.randomUUID(), source, preview, status: 'uploading' })
    }
  }
  change(box, held => ({ items: [...held.items, ...taken], refused }))
  for (const one of taken) void upload(box, one)
}

export const retryUpload = (box: Box, one: Attachment) => void upload(box, one)

const release = (one: Attachment) => {
  if (one.preview) URL.revokeObjectURL(one.preview)
}

export function removeFile(box: Box, key: string) {
  const gone = attachmentsOf(box).items.find(one => one.key === key)
  if (gone) release(gone)
  change(box, held => ({ items: held.items.filter(one => one.key !== key), refused: [] }))
}

/** Sent: the box is empty again. */
export function clearFiles(box: Box) {
  attachmentsOf(box).items.forEach(release)
  change(box, () => NONE)
}

export function useAttachments(channelId: string, rootId: string | null) {
  const client = useQueryClient()
  const box: Box = { client, channelId, rootId }
  const { items, refused } = useQuery({
    queryKey: keyOf(channelId, rootId),
    queryFn: () => attachmentsOf(box),
    initialData: NONE,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    refetchOnMount: false,
    refetchOnReconnect: false,
  }).data
  return { box, items, refused }
}
