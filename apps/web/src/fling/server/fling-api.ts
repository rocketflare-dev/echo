/**
 * What Echo reads of Fling's answers: only the fields it uses, so a later Fling may add to them. An
 * address that a page may link to must be a web one.
 */
import { z } from 'zod'

const webAddress = z.url({ protocol: /^https?$/ })
const stamp = z.object({ updatedAt: z.string() }).optional()

/** `GET /.well-known/fling`. An older Fling lacks some capabilities. */
export const metadataSchema = z.object({
  sitesDomain: z.string().min(1),
  capabilities: z.record(z.string(), z.boolean()).catch({}).default({}),
})

/** One of `GET /api/sites` or `GET /api/shared`; only a shared one says its owner and review page. */
export const listedSiteSchema = z.object({
  name: z.string(),
  url: webAddress,
  owner: z.string().optional(),
  reviewUrl: webAddress.optional(),
  updatedAt: z.coerce.date(),
  thumbnail: stamp,
})

export const siteListSchema = z.object({
  // One Fling sent oddly is left out, not the page it is on.
  sites: z.array(listedSiteSchema.nullable().catch(null)),
  cursor: z.string().nullish(),
})

const cardSchema = z.object({
  name: z.string(),
  title: z.string().optional(),
  url: webAddress,
  reviewUrl: webAddress.optional(),
  path: z.string(),
  review: z.boolean(),
  access: z.string(),
  publishedAt: z.coerce.date(),
  publishedBy: z.string().optional(),
  thumbnail: stamp,
})

export const cardsSchema = z.object({ cards: z.array(cardSchema.nullable().catch(null)) })

/** `POST /api/embed`: an address that works once, in a frame. */
export const embedSchema = z.object({ url: z.string() })
