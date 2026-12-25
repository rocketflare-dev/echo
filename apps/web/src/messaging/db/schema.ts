/**
 * Channels, who is in them, and their messages. Imported relatively: drizzle-kit resolves no
 * tsconfig path.
 *
 * `last_seq` and `last_rev` are counters on the channel, taken by
 * `UPDATE … SET last_seq = last_seq + 1 … RETURNING` in the transaction that writes the message. The
 * row lock makes them commit in order, so "everything after N" never misses a message still being
 * written. Unread is `last_seq > last_read_seq`, with nothing to count.
 *
 * Threads (Stage 2) add a nullable parent to `messaging_messages`; replies share both counters.
 */
import {
  tenantIsolation,
  tenantRef,
  tenants,
  tenantUsers,
  timestamps,
  users,
} from '@rocketflare/kit-sdk/schema-symbols'
import { sql } from 'drizzle-orm'
import {
  bigint,
  check,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

export const messagingChannelKind = pgEnum('messaging_channel_kind', ['public', 'private', 'dm'])

export const messagingChannels = pgTable(
  'messaging_channels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    kind: messagingChannelKind('kind').notNull(),
    name: text('name'),
    /** A direct message's people, as sorted user ids joined by commas: one conversation per set. */
    dmKey: text('dm_key'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0),
    lastRev: bigint('last_rev', { mode: 'number' }).notNull().default(0),
    ...timestamps(),
  },
  table => [
    unique('messaging_channels_tenant_id_key').on(table.tenantId, table.id),
    // Public names only: a clash with a private channel would give its name away.
    uniqueIndex('messaging_channels_public_name_key')
      .on(table.tenantId, table.name)
      .where(sql`${table.kind} = 'public'`),
    uniqueIndex('messaging_channels_dm_key').on(table.tenantId, table.dmKey),
    check(
      'messaging_channels_kind_fields',
      sql`(${table.kind} = 'dm') = (${table.name} is null) and (${table.kind} = 'dm') = (${table.dmKey} is not null)`
    ),
    tenantIsolation('messaging_channels'),
  ]
)

export const messagingChannelMembers = pgTable(
  'messaging_channel_members',
  {
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    userId: uuid('user_id').notNull(),
    lastReadSeq: bigint('last_read_seq', { mode: 'number' }).notNull().default(0),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.channelId, table.userId] }),
    // The sidebar: every channel one person is in.
    index('messaging_channel_members_user_idx').on(table.tenantId, table.userId),
    foreignKey({
      name: 'messaging_channel_members_channel_fk',
      columns: [table.tenantId, table.channelId],
      foreignColumns: [messagingChannels.tenantId, messagingChannels.id],
    }).onDelete('cascade'),
    // Leaving the workspace leaves every channel, so coming back opens no private one.
    foreignKey({
      name: 'messaging_channel_members_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    tenantIsolation('messaging_channel_members'),
  ]
)

export const messagingMessages = pgTable(
  'messaging_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    authorUserId: uuid('author_user_id').references(() => users.id, { onDelete: 'set null' }),
    clientId: uuid('client_id').notNull(),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    rev: bigint('rev', { mode: 'number' }).notNull(),
    body: text('body').notNull(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...timestamps(),
  },
  table => [
    // A page of the channel, read from either end.
    unique('messaging_messages_seq_key').on(table.tenantId, table.channelId, table.seq),
    // What changed since a `rev`.
    index('messaging_messages_rev_idx').on(table.tenantId, table.channelId, table.rev),
    // A retried send finds the message it already made.
    unique('messaging_messages_client_key').on(
      table.tenantId,
      table.channelId,
      table.authorUserId,
      table.clientId
    ),
    foreignKey({
      name: 'messaging_messages_channel_fk',
      columns: [table.tenantId, table.channelId],
      foreignColumns: [messagingChannels.tenantId, messagingChannels.id],
    }).onDelete('cascade'),
    check(
      'messaging_messages_deleted_empty',
      sql`${table.deletedAt} is null or ${table.body} = ''`
    ),
    tenantIsolation('messaging_messages'),
  ]
)

export type MessagingChannelRow = typeof messagingChannels.$inferSelect
export type MessagingMemberRow = typeof messagingChannelMembers.$inferSelect
export type MessagingMessageRow = typeof messagingMessages.$inferSelect
