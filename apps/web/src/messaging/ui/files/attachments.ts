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
  /** A small copy of an image, shown while it is in the box: a moment after it is chosen. */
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

const THUMB = 120

/** Its middle, small, as a `data:` address: the page's security policy refuses a `blob:` one. */
function thumbnail(image: ImageBitmap): string | undefined {
  const canvas = document.createElement('canvas')
  canvas.width = THUMB
  canvas.height = THUMB
  const side = Math.min(image.width, image.height)
  const [x, y] = [(image.width - side) / 2, (image.height - side) / 2]
  const context = canvas.getContext('2d')
  if (!context) return undefined
  context.drawImage(image, x, y, side, side, 0, 0, THUMB, THUMB)
  return canvas.toDataURL()
}

/** An image's size in pixels, so the list can hold its place, and its thumbnail. */
async function look(file: File) {
  if (!isInlineImage(file.type) || typeof createImageBitmap !== 'function') return {}
  try {
    const image = await createImageBitmap(file)
    const { width, height } = image
    const preview = thumbnail(image)
    image.close()
    const fits = (n: number) => n >= 1 && n <= 50_000
    return { preview, pixels: fits(width) && fits(height) ? { width, height } : undefined }
  } catch {
    return {}
  }
}

async function upload(box: Box, { key, source }: Attachment) {
  changeOne(box, key, { status: 'uploading', reason: undefined })
  try {
    const { preview, pixels } = await look(source)
    if (preview) changeOne(box, key, { preview })
    const fields = {
      channelId: box.channelId,
      name: nameOf(source),
      ...pixels,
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
      taken.push({ key: crypto.randomUUID(), source, status: 'uploading' })
    }
  }
  change(box, held => ({ items: [...held.items, ...taken], refused }))
  for (const one of taken) void upload(box, one)
}

export const retryUpload = (box: Box, one: Attachment) => void upload(box, one)

export function removeFile(box: Box, key: string) {
  change(box, held => ({ items: held.items.filter(one => one.key !== key), refused: [] }))
}

/** Sent: the box is empty again. */
export function clearFiles(box: Box) {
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
