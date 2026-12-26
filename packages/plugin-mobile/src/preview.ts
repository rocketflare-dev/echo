/**
 * Pairing the Preview app with this project, on a development server only.
 *
 * Starting is for the developer's own machine. Where a request came from cannot be told: behind
 * `pnpm dev:tunnel` a stranger's arrives from this machine too. So the CLI signs it with this
 * server's `OAUTH_ENCRYPTION_KEY`, read from `apps/web/.dev.vars`. That file never leaves the
 * machine, and signing in through the tunnel, even as an admin, does not show it.
 *
 * A code opens the project in Preview and does nothing else: no session, no person, no data. It is
 * kept as a hash, in the app's file store, which has the one write that two requests cannot both
 * win. That needs no table.
 */
import type { PublicCtx } from '@rocketflare/kit-sdk/public'
import { verifyState } from '@rocketflare/kit-sdk/secrets'
import type { StorageService } from '@rocketflare/kit-sdk/types'
import { z } from 'zod'
import { compatResponse } from './compat'
import {
  PREVIEW_CODE_ALPHABET,
  PREVIEW_CODE_LENGTH,
  PREVIEW_CODE_REFUSED,
  PREVIEW_CODE_SECONDS,
  previewProjectSchema,
  type previewStatusRoute,
  type redeemPreviewRoute,
  type startPreviewRoute,
} from './contracts/preview'
import { PREVIEW_PURPOSE } from './preview-proof'

type Answer<R extends { response: z.ZodType }> = z.infer<R['response']>

const FOLDER = 'mobile/preview/'
const USED = '.used'
const heldSchema = z.object({ project: previewProjectSchema, until: z.number() })

/**
 * Everything here starts with this. The binding is read beside the config because the kit's config
 * takes an unset `APP_ENV` for `development`: unset must not open this.
 */
export function developmentOnly(ctx: PublicCtx): void {
  const { APP_ENV: set } = ctx.env as { APP_ENV?: string }
  if (ctx.config.APP_ENV !== 'development' || set !== 'development') ctx.notFound()
}

function store(ctx: PublicCtx): StorageService {
  return ctx.platform.storage ?? ctx.notFound('This server has no file store for the code')
}

export function previewStatus(ctx: PublicCtx): Answer<typeof previewStatusRoute> {
  developmentOnly(ctx)
  return { development: true }
}

/** A new code. The one before it stops working. */
export async function startPreview(
  ctx: PublicCtx,
  { signed }: { signed: string },
  now = Date.now()
): Promise<Answer<typeof startPreviewRoute>> {
  developmentOnly(ctx)
  const project = previewProjectSchema.safeParse(
    await verifyState(ctx.config, PREVIEW_PURPOSE, signed)
  )
  if (!project.success) ctx.forbidden('Only this project’s own command can start a preview')
  const files = store(ctx)
  await sweep(files, now)
  const code = newCode()
  const held = { project: project.data, until: now + PREVIEW_CODE_SECONDS * 1000 }
  await files.put(FOLDER + (await hash(code)), JSON.stringify(held), {
    contentType: 'application/json',
  })
  return { code, address: new URL(ctx.appUrl).origin, seconds: PREVIEW_CODE_SECONDS }
}

/** One answer for a wrong, a used and an old code: which it was helps only somebody guessing. */
export async function redeemPreview(
  ctx: PublicCtx,
  { code }: { code: string },
  now = Date.now()
): Promise<Answer<typeof redeemPreviewRoute>> {
  developmentOnly(ctx)
  const files = store(ctx)
  const key = FOLDER + (await hash(code))
  const found = await files.get(key)
  const held = found ? heldSchema.parse(await new Response(found.body).json()) : null
  if (!held || now >= held.until || !(await claim(files, key))) {
    return ctx.forbidden(
      'That code has expired or was already used. Run the command again for a new one.',
      PREVIEW_CODE_REFUSED
    )
  }
  await files.delete(key)
  return { project: held.project, compat: compatResponse(ctx.config, ctx.logger) }
}

/** True for one caller only, however many ask at once. */
async function claim(files: StorageService, key: string): Promise<boolean> {
  try {
    await files.put(key + USED, '', { contentType: 'text/plain', ifAbsent: true })
    return true
  } catch (error) {
    if (error instanceof Error && error.name === 'StorageObjectExistsError') return false
    throw error
  }
}

/** Claims stay until no request that read their code can still be running. */
async function sweep(files: StorageService, now: number): Promise<void> {
  const all = await files.list(FOLDER)
  const old = now - PREVIEW_CODE_SECONDS * 2000
  const gone = all.filter(f => !f.key.endsWith(USED) || f.uploaded.getTime() < old)
  if (gone.length > 0) await files.deleteMany(gone.map(f => f.key))
}

/** 32 letters go into a byte's 256 values evenly, so none is likelier than another. */
const newCode = () =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(PREVIEW_CODE_LENGTH)),
    byte => PREVIEW_CODE_ALPHABET[byte % PREVIEW_CODE_ALPHABET.length]
  ).join('')

async function hash(code: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}
