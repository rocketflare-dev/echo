/**
 * Channels and direct messages: contracts. A direct message is a channel of kind `dm`
 * (docs/design/03-glossary.md). Served under `/api/messaging`:
 *
 *   GET    /channels                      my channels and direct messages → `channelListResponseSchema`
 *   GET    /channels/browse               public channels → `browseChannelsResponseSchema`
 *   POST   /channels                      `createChannelSchema` → 201 `channelSchema`; 409 `channel_name_taken`
 *   GET    /channels/:id                  → `channelSchema`
 *   GET    /channels/:id/members          → `channelMembersResponseSchema`
 *   POST   /channels/:id/members          `addChannelMembersSchema` → `channelMembersResponseSchema`
 *   DELETE /channels/:id/members/:userId  → 204
 *   POST   /channels/:id/join             → `channelSchema`
 *   POST   /channels/:id/leave            → 204
 *   POST   /direct-messages               `startDirectMessageSchema` → `channelSchema` (200 when it exists, else 201)
 *   GET    /people                        people to add → `peopleResponseSchema`
 *
 * Who may do what:
 * - Someone who may not see a channel gets the 404 an absent one gives. Owners, admins and platform
 *   admins have no exception, and the error for a taken name only ever speaks of public channels
 * - A public channel is readable by every member of the workspace; posting needs joining
 * - Anyone in a public or private channel may add people. Only a private channel's creator removes
 *   people or, once the creator has left it, whoever has been in it longest. Nobody removes
 *   themselves that way: they leave
 * - A channel's name, picture and what Echo knows of it are changed in `../channel-settings`
 * - The conversation with Echo is served by its own two routes (`../at-echo`)
 * - Guests, and what they may not do: `../guests`. A community channel, which outsiders join: `../community`
 * - A direct message has a fixed set of people: nobody is added, removed, or leaves
 */
import { paginatedResponse, paginationQuerySchema } from '@rocketflare/kit-contracts/pagination'
import { z } from 'zod'
import { newCommunitySchema } from '../community/index'
import { notifyLevelSchema } from '../notifications/index'

export const CHANNEL_NAME_MAX = 60
/** People in one direct message, the person starting it included. */
export const DIRECT_MESSAGE_MAX_PEOPLE = 9
export const ADD_MEMBERS_MAX = 100

export const channelKindSchema = z.enum(['public', 'private', 'dm'])
export type ChannelKind = z.infer<typeof channelKindSchema>

/** Lower-cased, spaces turned to hyphens: `Team News` is saved as `team-news`. */
export const channelNameSchema = z
  .string()
  .trim()
  .transform(name => name.toLowerCase().replace(/\s+/g, '-'))
  .pipe(
    z
      .string()
      .min(1, 'Give the channel a name')
      .max(CHANNEL_NAME_MAX)
      .regex(/^[\p{L}\p{N}_-]+$/u, 'Use letters, numbers, hyphens and underscores')
  )

export const personSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  /** Empty for a guest who reads it (`../guests`). */
  email: z.string(),
  avatarUrl: z.string().nullable(),
})
export type Person = z.infer<typeof personSchema>

export const channelSchema = z.object({
  id: z.uuid(),
  kind: channelKindSchema,
  /** `null` for a direct message, which is named by its `people`. */
  name: z.string().nullable(),
  createdByUserId: z.uuid().nullable(),
  createdAt: z.coerce.date(),
  isMember: z.boolean(),
  /** The caller may take people out: a private channel's creator or, once they left, its longest member. */
  canRemoveMembers: z.boolean(),
  /** The newest message's position; 0 before the first. */
  lastSeq: z.number().int(),
  /** How far the caller has read; 0 for someone who has not joined. */
  lastReadSeq: z.number().int(),
  /** `isMember` and `lastSeq > lastReadSeq`: compared, never counted. */
  unread: z.boolean(),
  /** Unread mentions of the caller here, those in its threads included. */
  unreadMentions: z.number().int(),
  /** The caller may use `@channel` here (`../mentions`). */
  canMentionChannel: z.boolean(),
  /** What notifies the caller here; `mentions` until they change it, and for someone not in it. */
  notify: notifyLevelSchema,
  /** The caller's own conversation with Echo (`../at-echo`): a direct message with nobody in `people`. */
  withEcho: z.boolean(),
  /** On the conversation with Echo: say that the workspace's owners can read what is asked here (`../echo-oversight`). */
  ownersRead: z.boolean().optional(),
  /** The other people in a direct message; empty for a channel. */
  people: z.array(personSchema),
  /** Its picture (`../channel-settings`); absent when it has none. */
  pictureUrl: z.string().optional(),
  /** Who in it is a guest (`../guests`), the caller included; absent when nobody is. */
  guestIds: z.array(z.uuid()).optional(),
  /**
   * In a community channel, who in it is of the workspace. Said, and never worked out from `guestIds`: a guest who
   * has left or was removed is in neither.
   */
  teamIds: z.array(z.uuid()).optional(),
  /** Anyone on the internet may join it (`../community`): of kind `public`, and in a list of its own. */
  community: z.boolean().optional(),
  /**
   * On a public or community channel: the caller may remove its guests. In a community one, also let them back in
   * and say who sends files.
   */
  canRemoveGuests: z.boolean().optional(),
  /** `false`: the caller may not send files here until a member allows it. */
  mayUpload: z.boolean().optional(),
})
export type Channel = z.infer<typeof channelSchema>

/** Every channel and direct message the caller is in: a bounded list, so it has no pages. */
export const channelListResponseSchema = z.object({ items: z.array(channelSchema) })
export type ChannelListResponse = z.infer<typeof channelListResponseSchema>

export const browseChannelsQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(CHANNEL_NAME_MAX).optional(),
})
export type BrowseChannelsQuery = z.infer<typeof browseChannelsQuerySchema>

export const browseChannelSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  memberCount: z.number().int(),
  isMember: z.boolean(),
  /** Its picture (`../channel-settings`); absent when it has none. */
  pictureUrl: z.string().optional(),
  /** As in `channelSchema`. */
  community: z.boolean().optional(),
})
export type BrowseChannel = z.infer<typeof browseChannelSchema>
export const browseChannelsResponseSchema = paginatedResponse(browseChannelSchema)
export type BrowseChannelsResponse = z.infer<typeof browseChannelsResponseSchema>

/** An ordinary channel, which may be made with something else, as an app is (`../apps`). */
export const newChannelSchema = z.object({
  kind: z.enum(['public', 'private']),
  name: channelNameSchema,
  /** People to add at once, the creator aside. */
  userIds: z.array(z.uuid()).max(ADD_MEMBERS_MAX).default([]),
})
export const createChannelSchema = newChannelSchema
  .extend({
    /** Makes it a community channel: owners and admins only. 409 `community_address_taken`. */
    community: newCommunitySchema.optional(),
  })
  .refine(input => !input.community || input.kind === 'public', {
    path: ['kind'],
    message: 'A community channel is a public one',
  })
export type CreateChannel = z.infer<typeof createChannelSchema>

export const addChannelMembersSchema = z.object({
  userIds: z.array(z.uuid()).min(1).max(ADD_MEMBERS_MAX),
})
export type AddChannelMembers = z.infer<typeof addChannelMembersSchema>

/** The other people. The same set of people always gets the same conversation. */
export const startDirectMessageSchema = z.object({
  userIds: z
    .array(z.uuid())
    .min(1)
    .max(DIRECT_MESSAGE_MAX_PEOPLE - 1),
})
export type StartDirectMessage = z.infer<typeof startDirectMessageSchema>

export const channelMembersResponseSchema = z.object({
  items: z.array(personSchema.extend({ isCreator: z.boolean() })),
})
export type ChannelMembersResponse = z.infer<typeof channelMembersResponseSchema>

export const peopleQuerySchema = z.object({ q: z.string().trim().max(200).optional() })
export type PeopleQuery = z.infer<typeof peopleQuerySchema>
/** Members of this workspace, the caller aside: the first 50 that match. */
export const peopleResponseSchema = z.object({ items: z.array(personSchema) })
export type PeopleResponse = z.infer<typeof peopleResponseSchema>
