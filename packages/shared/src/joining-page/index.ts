/**
 * A community channel's page, `/community/<slug>`: where people outside sign up, and sign in again. It is public
 * and permanent, and linked from websites; nobody is sent its address. The channel's rules are `../community`.
 *
 * Signed out, under `/api/hooks/messaging`:
 *
 *   GET   /community/:slug           → `joiningPageSchema`; 404 when there is none, or its workspace is suspended
 *   GET   /community/:slug/picture   the channel's picture
 *
 * Signed in, under `/api/messaging`, in the channel's workspace:
 *
 *   GET   /community/:slug           → `joiningStandingSchema`; the same 404 from another workspace
 *   POST  /community/:slug/join      `joinCommunitySchema` → `joinedCommunitySchema`; 403 `community_removed`,
 *                                    409 `community_closed` or `community_full`
 *
 * - The form asks for an email address and sends the kit's sign-in link, with this page as where to return. It
 *   answers the same whoever the address is
 * - Opening that link puts someone new in the workspace as a guest (`../guests`), in no channel yet. The page
 *   then asks what to call them, and they join. Someone who is in the channel already goes straight to it
 * - Only an emailed link does this: Google brings nobody in from here
 * - The return path is the one kept with the link, never one the browser sends when it is used
 * - Someone in the workspace already keeps the role they have. Someone removed from the workspace, or who left it,
 *   is not put back
 * - Closed to new people: a link goes only to an address already in the workspace, and nobody is added
 */
import { z } from 'zod'
import { communitySlugSchema } from '../community/index'

export const JOINING_PAGE_PATH = '/community'
export const joiningPagePath = (slug: string) => `${JOINING_PAGE_PATH}/${slug}`

/** The slug of a path that is exactly one of these pages, else null. */
export function slugOfPath(path: string | null | undefined): string | null {
  const last = path?.startsWith(`${JOINING_PAGE_PATH}/`)
    ? path.slice(JOINING_PAGE_PATH.length + 1)
    : null
  // As it is written, so an address has one form.
  return last && communitySlugSchema.safeParse(last).data === last ? last : null
}

export const joiningPageSchema = z.object({
  slug: z.string(),
  name: z.string(),
  about: z.string(),
  workspaceName: z.string(),
  people: z.number().int(),
  /** `closed` and `full`: people already in it still sign in here. */
  state: z.enum(['open', 'closed', 'full']),
  pictureUrl: z.string().nullable(),
})
export type JoiningPage = z.infer<typeof joiningPageSchema>

export const joiningStandingSchema = z.object({
  channelId: z.uuid(),
  standing: z.enum(['in', 'may_join', 'removed', 'closed', 'full']),
  /** They are new, so the page asks what to call them. */
  askName: z.boolean(),
})
export type JoiningStanding = z.infer<typeof joiningStandingSchema>

/** `name`: taken only from someone who has not joined a channel yet. */
export const joinCommunitySchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100).optional(),
})
export type JoinCommunity = z.infer<typeof joinCommunitySchema>
export const joinedCommunitySchema = z.object({ channelId: z.uuid() })
export type JoinedCommunity = z.infer<typeof joinedCommunitySchema>

/** Another picture has another address, so a browser never shows the old one. */
export const joiningPagePictureUrl = (slug: string, fileId: string) =>
  `/api/hooks/messaging/community/${slug}/picture?v=${fileId}`
