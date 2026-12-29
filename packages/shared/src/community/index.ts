/**
 * Community channels: channels of ours that anyone on the internet may join (docs/app/community.md). Contracts.
 * Their public page, where people sign up and sign in, is `../joining-page`. Served under `/api/messaging`:
 *
 *   GET    /channels/:id/community                    → `communitySettingsSchema`
 *   PATCH  /channels/:id/community                    `updateCommunitySchema` → `communitySettingsSchema`
 *   GET    /channels/:id/community/people             its guests, and who was removed → `communityPeopleSchema`
 *   PUT    /channels/:id/community/people/:userId/files   `allowFilesSchema` → 204
 *   DELETE /channels/:id/community/removed/:userId    → 204: they may join again, from the page
 *
 * One is made with `POST /channels` (`community` in `createChannelSchema`). A guest is taken out with
 * `DELETE /channels/:id/members/:userId`, as anyone is.
 *
 * Who may do what:
 * - Owners and admins create one, write what its page says, and close it to new people: else 403
 *   `community_owners_and_admins`. A channel never becomes one, or stops being one
 * - To the workspace's members it is a public channel (`kind: 'public'`, `community: true`): they find it, read
 *   it, and join to write. A guest reads only those they joined
 * - Echo welcomes each new guest in the channel, once: a message, and no notification
 * - Any member in it removes a guest, for good, and lets one back in. A colleague is removed by nobody, as in
 *   any public channel
 * - A guest sends files there once a member in it allows it: else 403 `community_files_not_allowed`. Being
 *   removed forgets that
 * - A guest cannot use `@channel` there, ask Echo, or write directly to anyone they share only such channels with
 * - A guest is told only the name and picture of someone they share only such channels with: no address, role,
 *   status or whether they are active
 * - Nobody is invited or added to one as a guest: 409 `community_has_a_page`
 * - Echo, asked there by a member, knows that conversation alone and uses the member's connected services, as where
 *   any guest reads: such an answer is theirs until they show it. A tool that changes something always asks them
 *   first there, whatever they always allow elsewhere: strangers' words are in front of it
 *
 * A guest becomes a member of the workspace as anyone does: made one, or invited as one. None of this holds them then.
 */
import { z } from 'zod'

export const COMMUNITY_OWNERS_AND_ADMINS = 'community_owners_and_admins'
export const COMMUNITY_FILES_NOT_ALLOWED = 'community_files_not_allowed'
export const COMMUNITY_HAS_A_PAGE = 'community_has_a_page'
export const COMMUNITY_ADDRESS_TAKEN = 'community_address_taken'
/** The caller was removed from it. */
export const COMMUNITY_REMOVED = 'community_removed'
export const COMMUNITY_CLOSED = 'community_closed'
export const COMMUNITY_FULL = 'community_full'

/** People in one, colleagues included. Settings shows it. */
export const COMMUNITY_MAX_PEOPLE = 500
export const COMMUNITY_ABOUT_MAX = 300
/** Messages a guest may send in a minute, in all their community channels together. */
export const COMMUNITY_MESSAGES_A_MINUTE = 20

/** Query-key root, and the entity nudged to a channel's members when its guests or settings change. */
export const MESSAGING_COMMUNITY_ENTITY = 'messaging:community'

/** The last part of its page's address. Chosen once: the address is on other people's websites. */
export const communitySlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z
      .string()
      .min(3, 'Use at least 3 characters')
      .max(40, 'Use at most 40 characters')
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use letters, numbers and single hyphens')
  )

const about = z.string().trim().max(COMMUNITY_ABOUT_MAX)

/** In `createChannelSchema`. */
export const newCommunitySchema = z.object({ slug: communitySlugSchema, about: about.default('') })
export type NewCommunity = z.infer<typeof newCommunitySchema>

export const communitySettingsSchema = z.object({
  slug: z.string(),
  /** The page's whole address, to put on a website. */
  pageUrl: z.string(),
  about: z.string(),
  /** It takes new people. Closed, those already in it still sign in from its page. */
  open: z.boolean(),
  people: z.number().int(),
  maxPeople: z.number().int(),
  /** The caller may change it. */
  canEdit: z.boolean(),
})
export type CommunitySettings = z.infer<typeof communitySettingsSchema>

/** What is left out stays as it is. */
export const updateCommunitySchema = z
  .object({ about: about.optional(), open: z.boolean().optional() })
  .refine(change => Object.values(change).some(value => value !== undefined), 'Nothing to change')
export type UpdateCommunity = z.infer<typeof updateCommunitySchema>

export const allowFilesSchema = z.object({ allowed: z.boolean() })
export type AllowFiles = z.infer<typeof allowFilesSchema>

export const communityPeopleSchema = z.object({
  /** The guests in it who may send files. */
  filesAllowed: z.array(z.uuid()),
  removed: z.array(
    z.object({
      userId: z.uuid(),
      name: z.string().nullable(),
      removedByName: z.string().nullable(),
      removedAt: z.coerce.date(),
    })
  ),
})
export type CommunityPeople = z.infer<typeof communityPeopleSchema>
