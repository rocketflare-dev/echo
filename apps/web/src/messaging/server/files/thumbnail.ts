/**
 * The small copy of a picture that a conversation shows (docs/app/images.md). It is made once, after the upload or
 * by the first person to see an older picture, and kept beside the original in storage. Whoever may read
 * the original may read it, and nobody else.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { files } from '@rocketflare/kit-sdk/schema-symbols'
import type { StorageService } from '@rocketflare/kit-sdk/types'
import { hasThumbnail } from '@rocketflare/shared/files/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { messageFileOwner } from './access'

/** Twice the room a picture takes in a conversation (`imageBox`), for sharp screens. */
const BOX = { width: 720, height: 512, fit: 'scale-down' } as const
const TYPE = 'image/webp'

/** Never reused for another size: change the ending with `BOX`. */
const thumbnailKey = (key: string) => `${key}.thumb-720.webp`

/** A channel picture's small square (`../channels/picture`). */
export const squareKey = (key: string) => `${key}.square-256.webp`

/** What storage deletes in one call. */
const DELETE_MAX = 1000

/** Delete stored files with their small copies, whichever they have. */
export async function deleteStored(storage: StorageService, keys: string[]): Promise<void> {
  const all = keys.flatMap(key => [key, thumbnailKey(key), squareKey(key)])
  for (let at = 0; at < all.length; at += DELETE_MAX)
    await storage.deleteMany(all.slice(at, at + DELETE_MAX))
}

type Picture = { id: string; key: string; contentType: string; sizeBytes: number }
type Maker = Pick<RequestCtx, 'db' | 'tenantId' | 'env' | 'logger'>

const storedPicture = async (ctx: Maker, id: string): Promise<Picture | undefined> => {
  const [row] = await ctx.db
    .select({
      id: files.id,
      key: files.key,
      contentType: files.contentType,
      sizeBytes: files.sizeBytes,
    })
    .from(files)
    .where(and(eq(files.id, id), eq(files.tenantId, ctx.tenantId)))
    .limit(1)
  return row
}

/** Make and keep the small copy. `null`: it could not be made, so the original is shown. */
export async function makeThumbnail(
  ctx: Maker,
  storage: StorageService,
  picture: Picture
): Promise<{ bytes: ArrayBuffer; etag: string } | null> {
  const images = ctx.env.IMAGES as ImagesBinding | undefined
  if (!images || !hasThumbnail(picture)) return null
  try {
    const original = await storage.get(picture.key)
    if (!original) return null
    const result = await images
      .input(original.body)
      .transform(BOX)
      // Without `anim` a moving picture comes back still.
      .output({ format: TYPE, quality: 80, anim: true })
    const bytes = await result.response().arrayBuffer()
    const key = thumbnailKey(picture.key)
    const { etag } = await storage.put(key, bytes, { contentType: TYPE })
    // Deleted while this was being made: its deletion may have run already, and would not find this.
    if (!(await storedPicture(ctx, picture.id))) await storage.delete(key)
    return { bytes, etag }
  } catch (err) {
    ctx.logger.warn({ err, fileId: picture.id }, 'messaging: a thumbnail could not be made')
    return null
  }
}

export interface Shown {
  body: ReadableStream<Uint8Array> | ArrayBuffer
  etag: string
  contentType: string
}

/** The small copy, for someone who may read the original; else the 404 an absent file gives. */
export async function openThumbnail(ctx: RequestCtx): Promise<Shown> {
  ctx.guard('read', MESSAGING_CHANNEL_SUBJECT)
  const id = ctx.uuid('id')
  const [allowed, picture] = await Promise.all([
    messageFileOwner.canRead(ctx.db, ctx.scope, id),
    storedPicture(ctx, id),
  ])
  if (!allowed || !picture || !hasThumbnail(picture)) ctx.notFound('File not found')
  const storage = ctx.storage()
  const kept = await storage.get(thumbnailKey(picture.key))
  if (kept) return { body: kept.body, etag: kept.etag, contentType: TYPE }
  const made = await makeThumbnail(ctx, storage, picture)
  if (made) return { body: made.bytes, etag: made.etag, contentType: TYPE }
  const original = await storage.get(picture.key)
  if (!original) ctx.notFound('File not found')
  return { body: original.body, etag: original.etag, contentType: picture.contentType }
}
