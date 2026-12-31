/**
 * Fling in Echo (docs/app/fling.md): contracts. Fling publishes sites, "flings". A workspace uses one Fling,
 * whose address an admin enters in Settings, and each person connects their own account to it. Everything here
 * is asked of Fling as the person asking, so two readers of one message may see different cards. Echo stores
 * nothing of a fling.
 *
 *   GET    /api/fling/me                          → `flingStatusSchema`
 *   GET    /api/fling/sites?list=&q=&cursor=      → `flingListSchema`
 *   GET    /api/fling/sites/:name                 → `flingCardSchema`; 404 for one that is not there or not theirs to open
 *   POST   /api/fling/cards                       `flingCardsRequestSchema` → `flingCardsSchema`
 *   GET    /api/fling/thumbnail?site=&at=         its picture, kept by that person's browser alone
 *   GET    /api/fling/frame?site=&path=&mode=     a page holding the fling in a frame, for `/flings/:name` alone
 *   GET    /api/fling/sites/:name/updates         → `flingUpdatesSchema`
 *   POST   /api/fling/sites/:name/updates         `addFlingUpdatesSchema` → 201 `flingUpdatesSchema`
 *   DELETE /api/fling/sites/:name/updates/:appId  → `flingUpdatesSchema`
 *
 * - Never a guest: 403
 * - With no usable connection every route but `/me` answers 409 `FLING_NOT_CONNECTED`; when Fling does not answer,
 *   502 `FLING_UNAVAILABLE`
 * - Updates: only the fling's owners, and only into a channel where they may add an app (`../apps`)
 */
import type { SharedDomain } from '@rocketflare/kit-contracts/plugins/types'
import { z } from 'zod'
import { APP_SERVICES, areEventsOf } from '../apps/services'

export const FLING_ID = 'fling'
/** `read`: everyone who works in the workspace, never a guest. */
export const FLING_SUBJECT = 'Fling'
/** The query-key root. */
export const FLING_ENTITY = 'fling:sites'

export const FLING_NOT_CONNECTED = 'fling_not_connected'
export const FLING_UNAVAILABLE = 'fling_unavailable'

/** What search calls the flings it finds. */
export const FLING_SEARCH_KIND = `${FLING_ID}.sites`

export const flingShared = {
  id: FLING_ID,
  label: 'Fling',
  subjects: [FLING_SUBJECT],
} as const satisfies SharedDomain

/** A fling's name, as Fling allows it: one label of a web address. */
export const flingNameSchema = z
  .string()
  .max(63)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/)

/** A page of a fling: a path on it, never another address. */
export const flingPathSchema = z
  .string()
  .max(2048)
  .regex(/^\/(?![/\\])[^\\]*$/)

/** An address Fling sent that a page may link to. */
const webAddress = z.url({ protocol: /^https?$/ })

export const flingStatusSchema = z.object({
  /** `off`: not set up in this workspace. `reconnect`: their sign-in to Fling has ended. */
  state: z.enum(['off', 'not_connected', 'reconnect', 'connected']),
  /** The workspace's Fling, `https://fling.example.com`. */
  address: z.string().nullable(),
  /** Where its flings are, `flings.example.com`: how a link is told to be one. Null while Fling does not answer. */
  sitesDomain: z.string().nullable(),
  /** What that Fling can do; an older one lacks some. */
  can: z.object({ list: z.boolean(), open: z.boolean(), updates: z.boolean() }),
})
export type FlingStatus = z.infer<typeof flingStatusSchema>

export const flingListQuerySchema = z.object({
  list: z.enum(['mine', 'shared']),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().max(1000).optional(),
})
export type FlingListQuery = z.infer<typeof flingListQuerySchema>

export const flingSiteSchema = z.object({
  name: z.string(),
  url: webAddress,
  /** It can be reviewed. */
  review: z.boolean(),
  /** Who it is from, on a shared one. */
  owner: z.string().nullable(),
  updatedAt: z.coerce.date(),
  /** When its picture was taken: `flingThumbnailUrl`. */
  thumbnailAt: z.string().nullable(),
})
export type FlingSite = z.infer<typeof flingSiteSchema>

export const flingListSchema = z.object({
  items: z.array(flingSiteSchema),
  cursor: z.string().nullable(),
})
export type FlingList = z.infer<typeof flingListSchema>

export const FLING_CARDS_MAX = 20

export const flingCardsRequestSchema = z.object({
  urls: z.array(z.string().min(1).max(2048)).min(1).max(FLING_CARDS_MAX),
})
export type FlingCardsRequest = z.infer<typeof flingCardsRequestSchema>

/** A fling as somebody who can open it sees it. */
export const flingCardSchema = z.object({
  name: z.string(),
  title: z.string().nullable(),
  url: webAddress,
  reviewUrl: webAddress.nullable(),
  /** The page the address names, and whether it was of the review page. */
  path: z.string(),
  review: z.boolean(),
  /** Who can open it, in Fling's words: `public`, `private` and so on. */
  access: z.string(),
  publishedAt: z.coerce.date(),
  publishedBy: z.string().nullable(),
  thumbnailAt: z.string().nullable(),
})
export type FlingCard = z.infer<typeof flingCardSchema>

/** One for each address, in order. Null: no fling the reader can open, whichever way that is. */
export const flingCardsSchema = z.object({ cards: z.array(flingCardSchema.nullable()) })
export type FlingCards = z.infer<typeof flingCardsSchema>

export const flingThumbnailQuerySchema = z.object({
  site: flingNameSchema,
  /** Of another picture, another address. */
  at: z.string().max(40).optional(),
})
export const flingThumbnailUrl = (site: string, at: string) =>
  `/api/fling/thumbnail?${new URLSearchParams({ site, at })}`

export const flingModeSchema = z.enum(['site', 'review'])
export type FlingMode = z.infer<typeof flingModeSchema>

export const flingFrameQuerySchema = z.object({
  site: flingNameSchema,
  path: flingPathSchema.default('/'),
  mode: flingModeSchema,
})
export const flingFrameUrl = (site: string, path: string, mode: FlingMode) =>
  `/api/fling/frame?${new URLSearchParams({ site, path, mode })}`

/** What Fling's page in the frame tells the page around it when it has no sign-in: `{ type, state: 'signed_out' }`. */
export const FLING_FRAME_MESSAGE = 'fling:embed'

/** A fling in Echo. */
export const flingHref = (name: string, { path = '/', review = false } = {}) => {
  const query = new URLSearchParams({
    ...(path !== '/' && { path }),
    ...(review && { mode: 'review' }),
  }).toString()
  return `/flings/${name}${query && `?${query}`}`
}

/**
 * A link that may be a fling's of this workspace: on its sites' domain, or a page of Fling's own about one. Until
 * Fling has said where its sites are, they are taken to be under its own address, as they usually are.
 */
export function mayBeFling(
  href: string,
  { address, sitesDomain }: Pick<FlingStatus, 'address' | 'sitesDomain'>
): boolean {
  if (!URL.canParse(href)) return false
  const url = new URL(href)
  if (!/^https?:$/.test(url.protocol)) return false
  sitesDomain ??= address && new URL(address).host
  if (sitesDomain && url.host.endsWith(`.${sitesDomain}`)) return true
  return (
    address !== null && url.origin === address && /^\/(review|sites)\/[^/]+\/?$/.test(url.pathname)
  )
}

export const flingUpdatesSchema = z.object({
  /** They own the fling, and its Fling sends updates. */
  canAdd: z.boolean(),
  /** What Echo posts of it: its apps that the caller may see. */
  items: z.array(
    z.object({
      appId: z.uuid(),
      /** The channels they may read. */
      channels: z.array(z.object({ id: z.uuid(), name: z.string() })),
      events: z.array(z.string()),
      canRemove: z.boolean(),
      /** Fling stopped sending, as Echo kept refusing. */
      stopped: z.boolean(),
    })
  ),
})
export type FlingUpdates = z.infer<typeof flingUpdatesSchema>

export const addFlingUpdatesSchema = z.object({
  channelId: z.uuid(),
  events: z
    .array(z.string().max(40))
    .min(1, 'Choose at least one')
    .max(APP_SERVICES.fling.events.length)
    .refine(ids => new Set(ids).size === ids.length, 'Each once')
    .refine(ids => areEventsOf('fling', ids), 'Choose from the events of a fling'),
})
export type AddFlingUpdates = z.infer<typeof addFlingUpdatesSchema>
