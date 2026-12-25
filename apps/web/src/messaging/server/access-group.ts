/**
 * The kit group behind each private channel and direct message: what its threads are shared with in
 * the knowledge index (docs/design/02-shape.md, "Private conversations and search"). The channel's
 * member list is the truth. Every change to it changes the group in the same transaction, so someone
 * removed finds nothing from then on. Leaving the workspace empties both through their foreign keys.
 *
 * The groups are written here and nowhere else. Their type's name starts with `system:`, which keeps
 * them out of the kit's groups API and out of every list of a person's groups.
 */
import { groupMembers, groups, groupTypes } from '@rocketflare/kit-sdk/schema-symbols'
import { and, eq } from 'drizzle-orm'
import { messagingChannelMembers, messagingChannels } from '../db/schema'
import type { Db } from './store'

export const ACCESS_GROUP_TYPE = 'system:messaging'

/** The channel, locked as a message is written: two calls at once take turns, and so do a call and a member change. */
async function lockedChannel(tx: Db, tenantId: string, channelId: string) {
  const [channel] = await tx
    .select({ kind: messagingChannels.kind, groupId: messagingChannels.accessGroupId })
    .from(messagingChannels)
    .where(and(eq(messagingChannels.tenantId, tenantId), eq(messagingChannels.id, channelId)))
    .for('no key update')
  return channel
}

async function accessGroupType(tx: Db, tenantId: string): Promise<string> {
  const find = () =>
    tx
      .select({ id: groupTypes.id })
      .from(groupTypes)
      .where(and(eq(groupTypes.tenantId, tenantId), eq(groupTypes.name, ACCESS_GROUP_TYPE)))
  const [existing] = await find()
  if (existing) return existing.id
  // Another channel's transaction may be making it: this waits for that one, then reads its row.
  await tx.insert(groupTypes).values({ tenantId, name: ACCESS_GROUP_TYPE }).onConflictDoNothing()
  const [made] = await find()
  if (!made) throw new Error('ensureAccessGroup: no group type')
  return made.id
}

/**
 * The kit group of a private channel or direct message, made and filled from the member list when it
 * has none. `tx` is a transaction. A public channel has no group, and asking for one throws.
 */
export async function ensureAccessGroup(
  tx: Db,
  tenantId: string,
  channelId: string
): Promise<string> {
  const channel = await lockedChannel(tx, tenantId, channelId)
  if (!channel) throw new Error('ensureAccessGroup: no such channel')
  if (channel.kind === 'public') throw new Error('ensureAccessGroup: a public channel has no group')
  if (channel.groupId) return channel.groupId
  const [group] = await tx
    .insert(groups)
    // The name says nothing of the channel or its people.
    .values({
      tenantId,
      groupTypeId: await accessGroupType(tx, tenantId),
      name: crypto.randomUUID(),
    })
    .returning({ id: groups.id })
  if (!group) throw new Error('ensureAccessGroup: insert returned no row')
  await tx
    .update(messagingChannels)
    .set({ accessGroupId: group.id })
    .where(and(eq(messagingChannels.tenantId, tenantId), eq(messagingChannels.id, channelId)))
  const members = await tx
    .select({ userId: messagingChannelMembers.userId })
    .from(messagingChannelMembers)
    .where(
      and(
        eq(messagingChannelMembers.tenantId, tenantId),
        eq(messagingChannelMembers.channelId, channelId)
      )
    )
  await addToGroup(
    tx,
    tenantId,
    group.id,
    members.map(member => member.userId)
  )
  return group.id
}

async function addToGroup(tx: Db, tenantId: string, groupId: string, userIds: string[]) {
  if (!userIds.length) return
  await tx
    .insert(groupMembers)
    .values(userIds.map(userId => ({ tenantId, groupId, userId })))
    .onConflictDoNothing()
}

/** These people are now in the channel: call it in the transaction that added them. */
export async function joinAccessGroup(
  tx: Db,
  tenantId: string,
  channel: { id: string; kind: string },
  userIds: string[]
): Promise<void> {
  if (channel.kind === 'public') return
  await addToGroup(tx, tenantId, await ensureAccessGroup(tx, tenantId, channel.id), userIds)
}

/** Take one person out of the channel and its group, together. False when they were not in it. */
export async function removeFromChannel(
  db: Db,
  tenantId: string,
  channelId: string,
  userId: string
): Promise<boolean> {
  return db.transaction(async tx => {
    // Locked first, so an indexing run cannot fill a new group from a list this is about to change.
    const channel = await lockedChannel(tx, tenantId, channelId)
    const gone = await tx
      .delete(messagingChannelMembers)
      .where(
        and(
          eq(messagingChannelMembers.tenantId, tenantId),
          eq(messagingChannelMembers.channelId, channelId),
          eq(messagingChannelMembers.userId, userId)
        )
      )
      .returning({ userId: messagingChannelMembers.userId })
    if (channel?.groupId)
      await tx
        .delete(groupMembers)
        .where(
          and(
            eq(groupMembers.tenantId, tenantId),
            eq(groupMembers.groupId, channel.groupId),
            eq(groupMembers.userId, userId)
          )
        )
    return gone.length > 0
  })
}
