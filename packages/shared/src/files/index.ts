/**
 * Files shared in messages: contracts.
 *
 * 1. The browser uploads through the kit (`POST /api/uploads`, target `MESSAGE_FILE_TARGET`, `fields`
 *    `messageFileFieldsSchema`); the confirmed upload answers `messageFileSchema`
 * 2. `POST /api/messaging/channels/:id/messages` names the uploads in `fileIds`, which attaches them
 * 3. The bytes are read at the kit's `GET /api/files/:id` (`fileUrl`). A conversation shows a picture's small copy,
 *    `GET /api/messaging/files/:id/thumbnail` (`shownUrl`), which the same people may read
 *
 * - Only people in the channel upload to it, and only the uploader may attach a file: once, to a message in the
 *   channel it was uploaded to
 * - An attached file is read by whoever may read its channel now, and by nobody else, whatever their
 *   role: anyone else gets the 404 an absent file gives. Not yet attached, only its uploader reads it
 * - Deleting the message deletes its files for good: rows and bytes. An upload never attached is
 *   deleted after `UNSENT_FILE_HOURS`
 * - A deleted file's link stops working at once, in a browser that has opened it before too
 * - Files are found by name. The text inside one is indexed once a person adds it to the Knowledge base (`knowledge.ts`)
 */
import { z } from 'zod'

/** The upload target, and the `scope` of the kit's `files` rows. */
export const MESSAGE_FILE_TARGET = 'messaging.file'
/** 100 MB. Above 10 MB an upload needs the R2 key pair (`docs/DEPLOY.md`). */
export const MESSAGE_FILE_MAX_BYTES = 100 * 1024 * 1024
export const MESSAGE_FILES_MAX = 10
export const UNSENT_FILE_HOURS = 24

/** Shown in the message. Every other type downloads: SVG and HTML can carry scripts. */
export const INLINE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const
export const isInlineImage = (contentType: string) =>
  (INLINE_IMAGE_TYPES as readonly string[]).includes(contentType)

const pixels = z.number().int().min(1).max(50_000)

/** As the person named it: the kit's own `files.filename` keeps ASCII letters only. */
const fileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine(name => !/[\p{Cc}/\\]/u.test(name), 'A file name has no slashes or control characters')

/** `width` and `height`: an image's, read by the browser, so the list keeps its place while it loads. */
export const messageFileFieldsSchema = z.object({
  channelId: z.uuid(),
  name: fileNameSchema,
  width: pixels.optional(),
  height: pixels.optional(),
})
export type MessageFileFields = z.infer<typeof messageFileFieldsSchema>

export const messageFileSchema = z.object({
  /** The kit's `files` id. */
  id: z.uuid(),
  name: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
})
export type MessageFile = z.infer<typeof messageFileSchema>

export const fileUrl = (id: string) => `/api/files/${id}`

/** Cloudflare Images takes nothing larger. Such a picture is a file to download, not shown in the message. */
export const SHOWN_IMAGE_MAX_BYTES = 20_000_000
/** Below this the original is as quick to load as a small copy of it. */
export const THUMBNAIL_MIN_BYTES = 100_000

type Sized = Pick<MessageFile, 'contentType' | 'sizeBytes'>
export const isShownImage = ({ contentType, sizeBytes }: Sized) =>
  isInlineImage(contentType) && sizeBytes <= SHOWN_IMAGE_MAX_BYTES
export const hasThumbnail = (file: Sized) =>
  isShownImage(file) && file.sizeBytes >= THUMBNAIL_MIN_BYTES

/** What a conversation loads to show a picture. */
export const shownUrl = (file: Sized & Pick<MessageFile, 'id'>) =>
  hasThumbnail(file) ? `/api/messaging/files/${file.id}/thumbnail` : fileUrl(file.id)
