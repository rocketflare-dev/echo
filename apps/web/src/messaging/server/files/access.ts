/**
 * Who may read a shared file: whoever may read its channel now, by the rules of `../access.ts`.
 * The kit asks this for `GET /api/files/:id`. `scope.bypass` is deliberately not read: an owner,
 * admin or platform admin outside a private channel gets the 404 an absent file gives.
 */

import { files, tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import type { PluginFileOwner } from '@rocketflare/kit-sdk/uploads'
import { and, eq, isNotNull, ne, or } from 'drizzle-orm'
import { messagingChannelMembers, messagingChannels, messagingFiles } from '../../db/schema'
import { belongsToWorkspace } from '../access'
import { isOpenToMembers } from '../community/open'
import { readsPublicChannels } from '../guests/rules'

export const messageFileOwner: PluginFileOwner = {
  async canRead(db, { tenantId, userId }, fileId) {
    if (!userId) return false
    const [row] = await db
      .select({ fileId: messagingFiles.fileId })
      .from(messagingFiles)
      .innerJoin(
        files,
        and(eq(files.id, messagingFiles.fileId), eq(files.tenantId, messagingFiles.tenantId))
      )
      .innerJoin(
        messagingChannels,
        and(
          eq(messagingChannels.tenantId, messagingFiles.tenantId),
          eq(messagingChannels.id, messagingFiles.channelId)
        )
      )
      .innerJoin(
        tenantUsers,
        and(
          eq(tenantUsers.tenantId, messagingFiles.tenantId),
          eq(tenantUsers.userId, userId),
          belongsToWorkspace
        )
      )
      .leftJoin(
        messagingChannelMembers,
        and(
          eq(messagingChannelMembers.tenantId, messagingFiles.tenantId),
          eq(messagingChannelMembers.channelId, messagingFiles.channelId),
          eq(messagingChannelMembers.userId, userId)
        )
      )
      .where(
        and(
          eq(messagingFiles.tenantId, tenantId),
          eq(messagingFiles.fileId, fileId),
          or(
            and(isOpenToMembers, readsPublicChannels),
            and(ne(messagingChannels.kind, 'public'), isNotNull(messagingChannelMembers.userId))
          ),
          // Not yet in a message: its uploader's alone.
          or(isNotNull(messagingFiles.messageId), eq(files.ownerUserId, userId))
        )
      )
      .limit(1)
    return Boolean(row)
  },
  deleteRefusal: {
    message: 'Delete the message this file is in instead',
    code: 'owned_by_message',
  },
}
