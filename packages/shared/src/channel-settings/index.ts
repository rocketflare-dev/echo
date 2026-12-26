/**
 * A channel's settings: its name, what Echo should know about it, whether it is a starting channel, and
 * its picture. Served under `/api/messaging`:
 *
 *   GET    /channels/:id/settings   → `channelSettingsSchema`
 *   PATCH  /channels/:id            `updateChannelSchema` → `channelSettingsSchema`; 409 `channel_name_taken`
 *   GET    /channels/:id/picture    the picture's bytes (`channelPictureUrl`)
 *   DELETE /channels/:id/picture    → 204
 *
 * The picture is uploaded through the kit (`POST /api/uploads`, target `CHANNEL_PICTURE_TARGET`, `fields`
 * `channelPictureFieldsSchema`); the confirmed upload answers `channelPictureSchema`.
 *
 * - A direct message has none of these: 403 `direct_message_fixed`
 * - Whoever may read a channel reads its settings and sees its picture. Anyone else gets the 404 an absent
 *   channel gives, owners and admins included
 * - Name and text (`canEdit`): in a public channel, its creator and the workspace's owners and admins; in a
 *   private one, whoever may remove people from it (`canRemoveMembers`). Else 403 `cannot_edit_channel`
 * - Picture (`canChangePicture`): the same people and, in a private channel, an owner who is in it. Else the same 403
 * - Starting channel (`canSetStarting`): owners and admins, and public channels only. Else 403
 *   `cannot_set_starting` or 409 `starting_needs_public`
 * - Everyone who joins the workspace from then on is put in its starting channels, once: leaving one is final.
 *   People already in the workspace are not moved
 * - Echo is given the text when it is asked in that channel, and nowhere else. It widens nothing Echo may read
 */
import { z } from 'zod'
import { channelNameSchema } from '../channels/index'

export const ECHO_CONTEXT_MAX = 2000

export const channelSettingsSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** Empty when nobody has written any. */
  echoContext: z.string(),
  isStarting: z.boolean(),
  pictureUrl: z.string().nullable(),
  canEdit: z.boolean(),
  canChangePicture: z.boolean(),
  canSetStarting: z.boolean(),
})
export type ChannelSettings = z.infer<typeof channelSettingsSchema>

/** What is left out stays as it is. */
export const updateChannelSchema = z
  .object({
    name: channelNameSchema.optional(),
    echoContext: z.string().trim().max(ECHO_CONTEXT_MAX).optional(),
    isStarting: z.boolean().optional(),
  })
  .refine(change => Object.values(change).some(value => value !== undefined), 'Nothing to change')
export type UpdateChannel = z.infer<typeof updateChannelSchema>

/** The upload target, and the `scope` of the kit's `files` rows. */
export const CHANNEL_PICTURE_TARGET = 'messaging.channel-picture'
export const CHANNEL_PICTURE_MAX_BYTES = 5 * 1024 * 1024
/** Its types are the ones shown in a message: `INLINE_IMAGE_TYPES`. */
export const channelPictureFieldsSchema = z.object({ channelId: z.uuid() })
export type ChannelPictureFields = z.infer<typeof channelPictureFieldsSchema>
export const channelPictureSchema = z.object({ pictureUrl: z.string() })
export type ChannelPicture = z.infer<typeof channelPictureSchema>

/** Another picture has another address, so a browser never shows the old one. */
export const channelPictureUrl = (channelId: string, fileId: string) =>
  `/api/messaging/channels/${channelId}/picture?v=${fileId}`
