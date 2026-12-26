/**
 * What a development server and the Preview app say to each other.
 *
 * Preview is one app for every project, so it trusts nothing here: what a project says of itself is
 * bounded, and none of it names an address, a scheme or a place in Preview.
 */
import { defineRoute } from '@rocketflare/kit-contracts/routes/contract'
import { z } from 'zod'
import { compatResponseSchema } from './client-api'

export const PREVIEW_SCHEME = 'rocketflare-preview'
export const PREVIEW_CODE_SECONDS = 60
export const PREVIEW_CODE_REFUSED = 'preview_code_refused'

/** No I, L, O or U, so that a person can read a code out and type it. 12 of them hold 60 bits. */
export const PREVIEW_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const PREVIEW_CODE_LENGTH = 12
const codeSchema = z
  .string()
  .regex(new RegExp(`^[${PREVIEW_CODE_ALPHABET}]{${PREVIEW_CODE_LENGTH}}$`), 'is not a code')

const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'must be a colour like #1a2b3c')
/** No control, invisible or right-to-left characters: a name must read as what it is. */
const words = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{C}\p{Zl}\p{Zp}]*$/u, 'holds a character that cannot be seen')
/** `/orders/:id`, in the shape both a web path and a screen of the app are written. */
const path = z
  .string()
  .max(200)
  .regex(/^\/(?!\/)[\w\-./:~%()]*$/, 'must be a path like /orders/:id')

export const previewProjectSchema = z.object({
  name: words(60),
  colors: z.object({
    background: color,
    surface: color,
    text: color,
    muted: color,
    line: color,
    brand: color,
    onBrand: color,
    danger: color,
  }),
  nativeRoutes: z.record(path, path).refine(routes => Object.keys(routes).length <= 50, {
    message: 'has more than 50 entries',
  }),
  pages: z.array(z.object({ label: words(60), path })).max(50),
  lockAfterSeconds: z.number().int().min(0).max(86_400).optional(),
  savedForDays: z.number().min(0).max(30).optional(),
})
/** What `mobile.config.ts` says that a shared app can use. */
export type PreviewProject = z.infer<typeof previewProjectSchema>

const BASE = '/api/hooks/mobile/preview'

/** Only a development server has this route. */
export const previewStatusRoute = defineRoute({
  id: 'mobile.preview',
  method: 'GET',
  path: BASE,
  auth: 'public',
  response: z.object({ development: z.literal(true) }),
})

/** Called by the CLI on the developer's own machine, never by a phone. */
export const startPreviewRoute = defineRoute({
  id: 'mobile.preview.start',
  method: 'POST',
  path: `${BASE}/start`,
  auth: 'public',
  /** The project, signed with a key only that machine has (`../preview.ts`). */
  body: z.object({ signed: z.string().max(40_000) }),
  response: z.object({
    code: codeSchema,
    /** Where a phone finds this server: its `APP_URL`, which a tunnel replaces. */
    address: z.url(),
    seconds: z.number(),
  }),
})

export const redeemPreviewRoute = defineRoute({
  id: 'mobile.preview.redeem',
  method: 'POST',
  path: `${BASE}/redeem`,
  auth: 'public',
  body: z.object({ code: codeSchema }),
  response: z.object({ project: previewProjectSchema, compat: compatResponseSchema }),
})

/**
 * What the QR code holds. The app's own scheme, so that a phone's camera hands it to Preview: a web
 * address would put the code in a browser's history and a server's log.
 */
export const pairingLink = (address: string, code: string) =>
  `${PREVIEW_SCHEME}://pair?${new URLSearchParams({ to: new URL(address).origin, code })}`

/** What a person typed, as the code it stands for. Null when it cannot be one. */
export function readCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1')
  return codeSchema.safeParse(code).success ? code : null
}

/** In fours, as it is printed. */
export const showCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-')
