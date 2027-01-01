/**
 * Channels, who is in them, and their messages. Imported relatively: drizzle-kit resolves no
 * tsconfig path.
 *
 * `last_seq` and `last_rev` are counters on the channel, taken by
 * `UPDATE … SET last_seq = last_seq + 1 … RETURNING` in the transaction that writes the message. The
 * row lock makes them commit in order, so "everything after N" never misses a message still being
 * written. Unread is `last_seq > last_read_seq`, with nothing to count.
 *
 * A reply takes the channel's next `rev` but its `seq` from its original message (`last_reply_seq`), so
 * it marks no channel unread. A thread is unread as a channel is: `last_reply_seq > last_read_seq`.
 */

import type { OwnChoice } from '@rocketflare/kit-sdk/integrations'
import {
  documents,
  files,
  groups,
  teamInvitations,
  tenantIsolation,
  tenantRef,
  tenants,
  tenantUsers,
  timestamps,
  users,
} from '@rocketflare/kit-sdk/schema-symbols'
import type { AppService } from '@rocketflare/shared/apps/services'
import type { Spent } from '@rocketflare/shared/at-echo/index'
import type { MessageCard } from '@rocketflare/shared/cards/index'
import type { EchoAsk } from '@rocketflare/shared/echo-tools/index'
import { HOME_KINDS } from '@rocketflare/shared/home/index'
import type { Report, ReportReason } from '@rocketflare/shared/reports/index'
import { ANSWER_SURENESS, ANSWERS_A_DAY_DEFAULT } from '@rocketflare/shared/signals-reading/index'
import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

/** Which tool a person always allows: its name, and the server an admin added that it is of, else ''. */
export interface AlwaysTool {
  tool: string
  serverId: string
  service: string | null
  /** It uses their own account: the choice is kept with that, where My connections shows it. */
  own?: OwnChoice
}
/** `tool`: what Always allow would remember. Never sent. */
export type StoredAsk = EchoAsk & { tool?: AlwaysTool }

/** The copy a report keeps. Never whether it can still be removed: that is asked when it is read. */
export type ReportedMessage = Omit<NonNullable<Report['message']>, 'removable' | 'sentAt'> & {
  sentAt: string
}

export const messagingChannelKind = pgEnum('messaging_channel_kind', ['public', 'private', 'dm'])

export const messagingNotifyLevel = pgEnum('messaging_notify_level', ['all', 'mentions', 'muted'])

export const messagingEchoState = pgEnum('messaging_echo_state', [
  'thinking',
  'asking',
  'answered',
  'failed',
  'limit',
])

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
    /** The kit group its threads are shared with in the index. It follows the member list. */
    accessGroupId: uuid('access_group_id').references(() => groups.id, { onDelete: 'set null' }),
    /** What its people want Echo to know when it is asked here. */
    echoContext: text('echo_context').notNull().default(''),
    /** Everyone new to the workspace is put in it: `messagingPlacedMembers`. */
    isStarting: boolean('is_starting').notNull().default(false),
    pictureFileId: uuid('picture_file_id').references(() => files.id, { onDelete: 'set null' }),
    /**
     * Anyone on the internet may join it (`@rocketflare/shared/community`). Its `kind` is `private`, so whatever
     * reads public channels leaves it alone; members are told it is public.
     */
    isCommunity: boolean('is_community').notNull().default(false),
    /** Its page's address, one across every workspace. Never changed. */
    communitySlug: text('community_slug'),
    communityAbout: text('community_about').notNull().default(''),
    /** It takes new people. */
    communityOpen: boolean('community_open').notNull().default(true),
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
    uniqueIndex('messaging_channels_community_slug_key').on(table.communitySlug),
    check(
      'messaging_channels_community',
      sql`${table.isCommunity} = (${table.communitySlug} is not null) and (not ${table.isCommunity} or ${table.kind} = 'private')`
    ),
    check('messaging_channels_starting', sql`not ${table.isStarting} or ${table.kind} = 'public'`),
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
    notify: messagingNotifyLevel('notify').notNull().default('mentions'),
    /** A guest in a community channel may send files there. Read for nobody else. */
    mayUpload: boolean('may_upload').notNull().default(false),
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

/**
 * Who has been put in the workspace's starting channels already, or was here before there were any. It is
 * done once, so leaving one is final. Leaving the workspace forgets it.
 */
export const messagingPlacedMembers = pgTable(
  'messaging_placed_members',
  {
    tenantId: tenantRef(tenants),
    userId: uuid('user_id').notNull(),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.userId] }),
    foreignKey({
      name: 'messaging_placed_members_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    tenantIsolation('messaging_placed_members'),
  ]
)

/** Who was removed from a community channel: they cannot join it again until a member lets them. */
export const messagingChannelBars = pgTable(
  'messaging_channel_bars',
  {
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    // Not tied to their membership: leaving the workspace must not lift it.
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    removedByUserId: uuid('removed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.channelId, table.userId] }),
    foreignKey({
      name: 'messaging_channel_bars_channel_fk',
      columns: [table.tenantId, table.channelId],
      foreignColumns: [messagingChannels.tenantId, messagingChannels.id],
    }).onDelete('cascade'),
    tenantIsolation('messaging_channel_bars'),
  ]
)

/** Which private channels an invited guest is put in once they accept (`@rocketflare/shared/guests`). */
export const messagingGuestInvitations = pgTable(
  'messaging_guest_invitations',
  {
    tenantId: tenantRef(tenants),
    invitationId: uuid('invitation_id')
      .notNull()
      .references(() => teamInvitations.id, { onDelete: 'cascade' }),
    channelId: uuid('channel_id').notNull(),
    invitedByUserId: uuid('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.invitationId, table.channelId] }),
    index('messaging_guest_invitations_channel_idx').on(table.tenantId, table.channelId),
    foreignKey({
      name: 'messaging_guest_invitations_channel_fk',
      columns: [table.tenantId, table.channelId],
      foreignColumns: [messagingChannels.tenantId, messagingChannels.id],
    }).onDelete('cascade'),
    tenantIsolation('messaging_guest_invitations'),
  ]
)

/**
 * An app that posts here (`@rocketflare/shared/apps`). Revoked and never deleted, so its messages keep its name. Its picture
 * is in storage, under the id. Of a key only the SHA-256 is kept.
 */
export const messagingApps = pgTable(
  'messaging_apps',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    name: text('name').notNull(),
    /** Null: no picture. Another for each picture, for its address. */
    pictureVersion: uuid('picture_version'),
    pictureType: text('picture_type'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    /** The service it is ready-made for, and what of it is posted (`@rocketflare/shared/apps/services`). */
    service: text('service').$type<AppService>(),
    events: jsonb('events').$type<string[]>().notNull().default([]),
    /** An urgent message of its counts as a mention of the whole channel. */
    mayNotify: boolean('may_notify').notNull().default(false),
    keyHash: text('key_hash').notNull(),
    keyHint: text('key_hint').notNull(),
    /** The key before it, while it still works. */
    oldKeyHash: text('old_key_hash'),
    oldKeyUntil: timestamp('old_key_until', { withTimezone: true }),
    /** To the minute, so that a busy app does not write this row with every message. */
    lastPostedAt: timestamp('last_posted_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps(),
  },
  table => [
    unique('messaging_apps_tenant_id_key').on(table.tenantId, table.id),
    // Across every workspace: the key is what says which one.
    uniqueIndex('messaging_apps_key_hash_key').on(table.keyHash),
    uniqueIndex('messaging_apps_old_key_hash_key').on(table.oldKeyHash),
    index('messaging_apps_created_by_idx').on(table.createdByUserId),
    check(
      'messaging_apps_old_key',
      sql`(${table.oldKeyHash} is null) = (${table.oldKeyUntil} is null)`
    ),
    check(
      'messaging_apps_picture',
      sql`(${table.pictureVersion} is null) = (${table.pictureType} is null)`
    ),
    tenantIsolation('messaging_apps'),
  ]
)

/** Where an app may post. */
export const messagingAppChannels = pgTable(
  'messaging_app_channels',
  {
    tenantId: tenantRef(tenants),
    appId: uuid('app_id').notNull(),
    channelId: uuid('channel_id').notNull(),
    addedByUserId: uuid('added_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.appId, table.channelId] }),
    index('messaging_app_channels_channel_idx').on(table.tenantId, table.channelId),
    index('messaging_app_channels_added_by_idx').on(table.addedByUserId),
    foreignKey({
      name: 'messaging_app_channels_app_fk',
      columns: [table.tenantId, table.appId],
      foreignColumns: [messagingApps.tenantId, messagingApps.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'messaging_app_channels_channel_fk',
      columns: [table.tenantId, table.channelId],
      foreignColumns: [messagingChannels.tenantId, messagingChannels.id],
    }).onDelete('cascade'),
    tenantIsolation('messaging_app_channels'),
  ]
)

/**
 * A card that needs somebody (`@rocketflare/shared/cards`). In words the partial index has too: Postgres uses it only
 * for a query that says the same.
 */
export const cardWaits = (card: AnyPgColumn) => sql`${card} ->> 'waiting' = 'true'`

export const messagingMessages = pgTable(
  'messaging_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    authorUserId: uuid('author_user_id').references(() => users.id, { onDelete: 'set null' }),
    clientId: uuid('client_id').notNull(),
    /** The message this one replies to. */
    rootId: uuid('root_id'),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    rev: bigint('rev', { mode: 'number' }).notNull(),
    body: text('body').notNull(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    /** The three below: on the original message of a thread. Deleted replies are not counted. */
    replyCount: integer('reply_count').notNull().default(0),
    lastReplySeq: bigint('last_reply_seq', { mode: 'number' }).notNull().default(0),
    lastReplyAt: timestamp('last_reply_at', { withTimezone: true }),
    /**
     * On an original: the channel's `rev` at the thread's last change the index has not taken in yet;
     * null when it has. The indexer clears it only if it still holds the value it read. Starts at 0, so
     * a thread is due from its first message, and every one from before search existed is too.
     */
    indexDueRev: bigint('index_due_rev', { mode: 'number' }).default(0),
    /** The three below: on a message Echo wrote, which has no author. Null on a person's. */
    echoState: messagingEchoState('echo_state'),
    /** The question it answers: one reply each. */
    echoQuestionId: uuid('echo_question_id'),
    /** The messages and Knowledge base documents the answer came from. Who may see each is asked when it is read. */
    echoSourceIds: uuid('echo_source_ids').array(),
    /** On a person's question to Echo: the message of the same thread that it is about. */
    echoAboutId: uuid('echo_about_id'),
    /**
     * On a message of Echo's that one person alone may read: them. Everyone else gets a line in place of
     * `body` (`toMessages`). It refers to nobody by design: a key that cleared it would show the text to all.
     */
    privateToUserId: uuid('private_to_user_id'),
    /** While `asking`: the run that waits, and what it asks, first to last. */
    echoAsk: jsonb('echo_ask').$type<{ runId: string; asks: StoredAsk[] }>(),
    /** The connected services an answer used, by name. */
    echoServices: text('echo_services').array(),
    /** The apps whose words it had read, by name: the answer may repeat them (`../server/echo/from-apps.ts`). Told to no reader. */
    echoApps: text('echo_apps').array(),
    /** What its run spent, written once the run has ended (`../server/echo/spent.ts`). */
    echoSpent: jsonb('echo_spent').$type<Spent>(),
    /** The app that wrote it, which then has no author. */
    appId: uuid('app_id'),
    /** The app's own name for it in this channel. Cleared when it is deleted, so the name may be used again. */
    appKey: text('app_key'),
    /** An app's, sent as urgent and let through: what `APP_URGENT_AN_HOUR` counts. */
    appUrgent: boolean('app_urgent').notNull().default(false),
    /** The connected AI app a person posted it through, as it names itself. */
    viaApp: text('via_app'),
    /** Drawn in place of `body`, which holds the same words. */
    card: jsonb('card').$type<MessageCard>(),
    /** Its author was a guest as they sent it, whatever they are now: nothing is learned from it (`../server/facts/stretch.ts`). */
    byGuest: boolean('by_guest').notNull().default(false),
    ...timestamps(),
  },
  table => [
    unique('messaging_messages_channel_id_key').on(table.tenantId, table.channelId, table.id),
    // A page of the channel, and one of a thread, read from either end.
    uniqueIndex('messaging_messages_channel_seq_key')
      .on(table.tenantId, table.channelId, table.seq)
      .where(sql`${table.rootId} is null`),
    uniqueIndex('messaging_messages_thread_seq_key')
      .on(table.tenantId, table.channelId, table.rootId, table.seq)
      .where(sql`${table.rootId} is not null`),
    foreignKey({
      name: 'messaging_messages_root_fk',
      columns: [table.tenantId, table.channelId, table.rootId],
      foreignColumns: [table.tenantId, table.channelId, table.id],
    }).onDelete('cascade'),
    index('messaging_messages_index_due_idx')
      .on(table.tenantId, table.id)
      .where(sql`${table.indexDueRev} is not null and ${table.rootId} is null`),
    // The hourly look for answers that never came, which is otherwise a read of every message.
    index('messaging_messages_thinking_idx')
      .on(table.tenantId, table.createdAt)
      .where(sql`${table.echoState} = 'thinking'`),
    // Deleting a person clears their name from what they wrote.
    index('messaging_messages_author_idx').on(table.authorUserId),
    unique('messaging_messages_echo_question_key').on(
      table.tenantId,
      table.channelId,
      table.echoQuestionId
    ),
    foreignKey({
      name: 'messaging_messages_echo_question_fk',
      columns: [table.tenantId, table.channelId, table.echoQuestionId],
      foreignColumns: [table.tenantId, table.channelId, table.id],
    }).onDelete('cascade'),
    // Deleting a conversation looks for what pointed at each of its messages.
    index('messaging_messages_echo_about_idx')
      .on(table.tenantId, table.channelId, table.echoAboutId)
      .where(sql`${table.echoAboutId} is not null`),
    foreignKey({
      name: 'messaging_messages_echo_about_fk',
      columns: [table.tenantId, table.channelId, table.echoAboutId],
      foreignColumns: [table.tenantId, table.channelId, table.id],
    }).onDelete('cascade'),
    check(
      'messaging_messages_echo_whole',
      sql`(${table.echoState} is null) = (${table.echoQuestionId} is null) and (${table.echoState} is null or ${table.authorUserId} is null)`
    ),
    check(
      'messaging_messages_private_echo',
      sql`${table.echoState} is not null or (${table.privateToUserId} is null and ${table.echoAsk} is null)`
    ),
    // An ask is one person's to see and to answer.
    check(
      'messaging_messages_ask_private',
      sql`${table.echoAsk} is null or ${table.privateToUserId} is not null`
    ),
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
      sql`${table.deletedAt} is null or (${table.body} = '' and ${table.card} is null)`
    ),
    // Two posts at once with one key make one message.
    uniqueIndex('messaging_messages_app_key')
      .on(table.tenantId, table.appId, table.channelId, table.appKey)
      .where(sql`${table.appKey} is not null`),
    index('messaging_messages_app_urgent_idx')
      .on(table.tenantId, table.appId, table.createdAt)
      .where(sql`${table.appUrgent}`),
    // What Home lists as waiting for someone: a few rows of a large table, and read at each visit.
    index('messaging_messages_waiting_idx')
      .on(table.tenantId, table.channelId, table.createdAt)
      .where(cardWaits(table.card)),
    // Whether a workspace has any: asked at each run of Echo's.
    index('messaging_messages_by_guest_idx').on(table.tenantId).where(sql`${table.byGuest}`),
    // Only a workspace being deleted takes an app away: one is revoked, and its messages stay.
    foreignKey({
      name: 'messaging_messages_app_fk',
      columns: [table.tenantId, table.appId],
      foreignColumns: [messagingApps.tenantId, messagingApps.id],
    }).onDelete('cascade'),
    // One writer: a person, Echo or an app.
    check(
      'messaging_messages_app_writes',
      sql`(${table.appId} is null and ${table.appKey} is null and not ${table.appUrgent})
        or (${table.appId} is not null and ${table.authorUserId} is null and ${table.echoState} is null and ${table.viaApp} is null)`
    ),
    tenantIsolation('messaging_messages'),
  ]
)

/** Who is in a thread, and how far each has read. Leaving the channel leaves its threads. */
export const messagingThreadMembers = pgTable(
  'messaging_thread_members',
  {
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    rootId: uuid('root_id').notNull(),
    userId: uuid('user_id').notNull(),
    lastReadSeq: bigint('last_read_seq', { mode: 'number' }).notNull().default(0),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.rootId, table.userId] }),
    index('messaging_thread_members_user_idx').on(table.tenantId, table.userId, table.channelId),
    foreignKey({
      name: 'messaging_thread_members_root_fk',
      columns: [table.tenantId, table.channelId, table.rootId],
      foreignColumns: [
        messagingMessages.tenantId,
        messagingMessages.channelId,
        messagingMessages.id,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'messaging_thread_members_member_fk',
      columns: [table.tenantId, table.channelId, table.userId],
      foreignColumns: [
        messagingChannelMembers.tenantId,
        messagingChannelMembers.channelId,
        messagingChannelMembers.userId,
      ],
    }).onDelete('cascade'),
    tenantIsolation('messaging_thread_members'),
  ]
)

/** A person's quiet hours in one workspace. No row: none. */
export const messagingNotificationSettings = pgTable(
  'messaging_notification_settings',
  {
    tenantId: tenantRef(tenants),
    userId: uuid('user_id').notNull(),
    /** `HH:MM` in `quiet_time_zone`; all three or none. */
    quietStart: text('quiet_start'),
    quietEnd: text('quiet_end'),
    quietTimeZone: text('quiet_time_zone'),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.userId] }),
    foreignKey({
      name: 'messaging_notification_settings_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    check(
      'messaging_notification_settings_quiet',
      sql`num_nulls(${table.quietStart}, ${table.quietEnd}, ${table.quietTimeZone}) in (0, 3)`
    ),
    tenantIsolation('messaging_notification_settings'),
  ]
)

/** Whether a person is active in one workspace, and their status (`../server/presence/`). No row: away, and none. */
export const messagingPresence = pgTable(
  'messaging_presence',
  {
    tenantId: tenantRef(tenants),
    userId: uuid('user_id').notNull(),
    activeUntil: timestamp('active_until', { withTimezone: true }),
    /** Until when the others have been told they are active. `null`: told they are away, or nothing yet. */
    toldUntil: timestamp('told_until', { withTimezone: true }),
    /** They appear offline, and neither time is kept. */
    hidden: boolean('hidden').notNull().default(false),
    /** `null`: no status. */
    statusEmoji: text('status_emoji'),
    statusText: text('status_text'),
    statusUntil: timestamp('status_until', { withTimezone: true }),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.userId] }),
    foreignKey({
      name: 'messaging_presence_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    check('messaging_presence_hidden', sql`not ${table.hidden} or ${table.activeUntil} is null`),
    check('messaging_presence_hidden_told', sql`not ${table.hidden} or ${table.toldUntil} is null`),
    tenantIsolation('messaging_presence'),
  ]
)

/** What a device is reached through: a browser's own push service, or Google's for the Android app. */
export const messagingPushDeviceKind = pgEnum('messaging_push_device_kind', [
  'browser',
  'android',
  'ios',
])

/** One browser or phone of one person in one workspace. Leaving the workspace deletes it. */
export const messagingPushDevices = pgTable(
  'messaging_push_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    userId: uuid('user_id').notNull(),
    kind: messagingPushDeviceKind('kind').notNull().default('browser'),
    /** The browser's push address or the phone's token, and the two keys a notification is encrypted for. */
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    /** Echo was last open there: one unseen for a session's whole life is signed out, and gets nothing. */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps(),
  },
  table => [
    // One owner per browser: whoever registers it last.
    unique('messaging_push_devices_endpoint_key').on(table.tenantId, table.endpoint),
    index('messaging_push_devices_user_idx').on(table.tenantId, table.userId),
    foreignKey({
      name: 'messaging_push_devices_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    tenantIsolation('messaging_push_devices'),
  ]
)

export const messagingReactions = pgTable(
  'messaging_reactions',
  {
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    messageId: uuid('message_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    emoji: text('emoji').notNull(),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.messageId, table.emoji, table.userId] }),
    index('messaging_reactions_user_idx').on(table.userId),
    foreignKey({
      name: 'messaging_reactions_message_fk',
      columns: [table.tenantId, table.channelId, table.messageId],
      foreignColumns: [
        messagingMessages.tenantId,
        messagingMessages.channelId,
        messagingMessages.id,
      ],
    }).onDelete('cascade'),
    tenantIsolation('messaging_reactions'),
  ]
)

/** The workspace's own emoji. The picture is in storage, under the id. */
export const messagingEmoji = pgTable(
  'messaging_emoji',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    name: text('name').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    /** Null once their account is gone: the emoji stays. */
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  table => [
    unique('messaging_emoji_name_uq').on(table.tenantId, table.name),
    index('messaging_emoji_created_by_idx').on(table.createdBy),
    tenantIsolation('messaging_emoji'),
  ]
)

/**
 * One row per person a message reaches. A row for someone outside the channel is kept and never shown:
 * every read joins `messaging_channel_members`, so it appears once they are in, and goes if they leave.
 */
export const messagingMentions = pgTable(
  'messaging_mentions',
  {
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    messageId: uuid('message_id').notNull(),
    userId: uuid('user_id').notNull(),
    /** The message's own `root_id` and `seq`, so reading up to N needs no join. */
    rootId: uuid('root_id'),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    viaChannel: boolean('via_channel').notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.messageId, table.userId] }),
    index('messaging_mentions_user_idx').on(table.tenantId, table.userId, table.createdAt),
    index('messaging_mentions_unread_idx')
      .on(table.tenantId, table.userId, table.channelId)
      .where(sql`${table.readAt} is null`),
    foreignKey({
      name: 'messaging_mentions_message_fk',
      columns: [table.tenantId, table.channelId, table.messageId],
      foreignColumns: [
        messagingMessages.tenantId,
        messagingMessages.channelId,
        messagingMessages.id,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'messaging_mentions_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    tenantIsolation('messaging_mentions'),
  ]
)

/** A file shared in a channel. `message_id` is null between its upload and the send that attaches it. */
export const messagingFiles = pgTable(
  'messaging_files',
  {
    /** The kit's `files` row: its type, size and bytes. */
    fileId: uuid('file_id')
      .primaryKey()
      .references(() => files.id, { onDelete: 'cascade' }),
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    messageId: uuid('message_id'),
    /** As the person named it, which is what search matches. */
    name: text('name').notNull(),
    /** Its place among the message's files. */
    position: integer('position').notNull().default(0),
    width: integer('width'),
    height: integer('height'),
    ...timestamps(),
  },
  table => [
    index('messaging_files_message_idx').on(table.tenantId, table.messageId),
    index('messaging_files_channel_idx').on(table.tenantId, table.channelId),
    index('messaging_files_unsent_idx')
      .on(table.tenantId, table.createdAt)
      .where(sql`${table.messageId} is null`),
    foreignKey({
      name: 'messaging_files_channel_fk',
      columns: [table.tenantId, table.channelId],
      foreignColumns: [messagingChannels.tenantId, messagingChannels.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'messaging_files_message_fk',
      columns: [table.tenantId, table.channelId, table.messageId],
      foreignColumns: [
        messagingMessages.tenantId,
        messagingMessages.channelId,
        messagingMessages.id,
      ],
    }).onDelete('cascade'),
    tenantIsolation('messaging_files'),
  ]
)

/** Owners may read what is asked in Ask Echo from here on (`../server/echo/oversight.ts`): no row, they may not. */
export const messagingEchoOversight = pgTable(
  'messaging_echo_oversight',
  {
    tenantId: tenantRef(tenants).primaryKey(),
    turnedOnByUserId: uuid('turned_on_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    /** The person asking is shown a line that says so. */
    notice: boolean('notice').notNull().default(true),
    ...timestamps(),
  },
  () => [tenantIsolation('messaging_echo_oversight')]
)

export const messagingEchoRecordKind = pgEnum('messaging_echo_record_kind', [
  'question',
  'edit',
  'answer',
])

/**
 * What was asked and answered in people's own conversations with Echo while that was on. Only ever added to:
 * the ids name messages that may since be gone, so they refer to nothing. Turning it off deletes them all.
 */
export const messagingEchoRecords = pgTable(
  'messaging_echo_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    userId: uuid('user_id').notNull(),
    threadId: uuid('thread_id').notNull(),
    /** The question or, for an answer, Echo's reply. */
    messageId: uuid('message_id').notNull(),
    kind: messagingEchoRecordKind('kind').notNull(),
    body: text('body').notNull(),
    ...timestamps(),
  },
  table => [
    index('messaging_echo_records_thread_idx').on(table.tenantId, table.userId, table.threadId),
    index('messaging_echo_records_message_idx').on(table.tenantId, table.messageId),
    foreignKey({
      name: 'messaging_echo_records_oversight_fk',
      columns: [table.tenantId],
      foreignColumns: [messagingEchoOversight.tenantId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'messaging_echo_records_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    tenantIsolation('messaging_echo_records'),
  ]
)

/**
 * The tools Echo uses for a person without asking them, where no account of theirs is used: the web, or
 * the workspace's own connection (`../server/echo/always.ts`).
 */
export const messagingEchoAlways = pgTable(
  'messaging_echo_always',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    userId: uuid('user_id').notNull(),
    tool: text('tool').notNull(),
    serverId: text('server_id').notNull(),
    service: text('service'),
    ...timestamps(),
  },
  table => [
    unique('messaging_echo_always_tool_key').on(
      table.tenantId,
      table.userId,
      table.serverId,
      table.tool
    ),
    foreignKey({
      name: 'messaging_echo_always_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    tenantIsolation('messaging_echo_always'),
  ]
)

/**
 * What a person agreed to here: the terms of that version, and what they write being sent to that AI company
 * (`../server/policies/`). One row for each thing they were shown.
 */
export const messagingAgreements = pgTable(
  'messaging_agreements',
  {
    tenantId: tenantRef(tenants),
    userId: uuid('user_id').notNull(),
    termsVersion: text('terms_version').notNull(),
    aiCompany: text('ai_company').notNull(),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.userId, table.termsVersion, table.aiCompany] }),
    foreignKey({
      name: 'messaging_agreements_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    tenantIsolation('messaging_agreements'),
  ]
)

/** A workspace's own policy links, and whether its people are asked to agree: only where there is a terms link, this or the deployment's (`../server/policies/`). */
export const messagingAgreementSettings = pgTable(
  'messaging_agreement_settings',
  {
    tenantId: tenantRef(tenants).primaryKey(),
    asks: boolean('asks').notNull().default(true),
    privacyUrl: text('privacy_url'),
    termsUrl: text('terms_url'),
    /** When the terms link was last changed: another one asks everyone again. */
    termsVersion: text('terms_version').notNull().default(''),
    ...timestamps(),
  },
  () => [tenantIsolation('messaging_agreement_settings')]
)

/** `user_id` has blocked `blocked_user_id` in this workspace (`../server/blocking/`). */
export const messagingBlocks = pgTable(
  'messaging_blocks',
  {
    tenantId: tenantRef(tenants),
    userId: uuid('user_id').notNull(),
    blockedUserId: uuid('blocked_user_id').notNull(),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.userId, table.blockedUserId] }),
    index('messaging_blocks_blocked_idx').on(table.tenantId, table.blockedUserId),
    check('messaging_blocks_not_self', sql`${table.userId} <> ${table.blockedUserId}`),
    foreignKey({
      name: 'messaging_blocks_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'messaging_blocks_blocked_fk',
      columns: [table.tenantId, table.blockedUserId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    tenantIsolation('messaging_blocks'),
  ]
)

export const messagingReportKind = pgEnum('messaging_report_kind', ['message', 'echo', 'person'])

/**
 * What someone reported (`../server/reports/`). It holds its own copy of the message, so whoever settles it
 * opens no conversation. `channel_id` and `message_id` say what to remove, refer to nothing, and are never sent.
 */
export const messagingReports = pgTable(
  'messaging_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    kind: messagingReportKind('kind').notNull(),
    reason: text('reason').$type<ReportReason>().notNull(),
    note: text('note').notNull().default(''),
    reporterUserId: uuid('reporter_user_id').references(() => users.id, { onDelete: 'set null' }),
    /** Whom it is about. Null for Echo. */
    aboutUserId: uuid('about_user_id').references(() => users.id, { onDelete: 'set null' }),
    channelId: uuid('channel_id'),
    messageId: uuid('message_id'),
    message: jsonb('message').$type<ReportedMessage>(),
    outcome: text('outcome').$type<NonNullable<Report['settled']>['outcome']>(),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    settledByUserId: uuid('settled_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps(),
  },
  table => [
    index('messaging_reports_list_idx').on(table.tenantId, table.settledAt, table.createdAt),
    // One at a time from one person about one thing.
    uniqueIndex('messaging_reports_message_key')
      .on(table.tenantId, table.reporterUserId, table.messageId)
      .where(sql`${table.settledAt} is null and ${table.messageId} is not null`),
    uniqueIndex('messaging_reports_person_key')
      .on(table.tenantId, table.reporterUserId, table.aboutUserId)
      .where(sql`${table.settledAt} is null and ${table.kind} = 'person'`),
    check(
      'messaging_reports_message_fields',
      sql`(${table.kind} = 'person') = (${table.message} is null)`
    ),
    check(
      'messaging_reports_settled',
      sql`(${table.outcome} is null) = (${table.settledAt} is null)`
    ),
    tenantIsolation('messaging_reports'),
  ]
)

export type MessagingChannelRow = typeof messagingChannels.$inferSelect
export type MessagingMemberRow = typeof messagingChannelMembers.$inferSelect
export type MessagingMessageRow = typeof messagingMessages.$inferSelect

/** Whether facts are kept from public channels (`@rocketflare/shared/pause-reading`). No row: they are. */
export const messagingChatFacts = pgTable(
  'messaging_chat_facts',
  {
    tenantId: tenantRef(tenants).primaryKey(),
    on: boolean('on').notNull(),
    changedByUserId: uuid('changed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps(),
  },
  () => [tenantIsolation('messaging_chat_facts')]
)

/**
 * What of a public channel is still to be read for facts: a row for each thread, and one for what is said
 * outside them. Moved by the transaction that sends a message, and by the job that has read up to a point.
 */
export const messagingFactReading = pgTable(
  'messaging_fact_reading',
  {
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    /** The thread's original message, or the channel's own id for what is outside threads. */
    placeId: uuid('place_id').notNull(),
    /** Read as far as this. */
    readSeq: bigint('read_seq', { mode: 'number' }).notNull().default(0),
    unread: integer('unread').notNull().default(0),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.channelId, table.placeId] }),
    foreignKey({
      name: 'messaging_fact_reading_channel_fk',
      columns: [table.tenantId, table.channelId],
      foreignColumns: [messagingChannels.tenantId, messagingChannels.id],
    }).onDelete('cascade'),
    // The hourly look for one whose job was lost.
    index('messaging_fact_reading_due_idx')
      .on(table.tenantId, table.lastMessageAt)
      .where(sql`${table.unread} > 0`),
    tenantIsolation('messaging_fact_reading'),
  ]
)

/** Which characters of a stretch's text are which message: how a fact's quote leads to its message. */
export interface StretchLine {
  messageId: string
  start: number
  end: number
}

/**
 * One stretch that was read, or that somebody asked Echo to remember, and the document its facts hang
 * from. That document is in no list and no search: only facts are read through it.
 */
export const messagingFactStretches = pgTable(
  'messaging_fact_stretches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    placeId: uuid('place_id').notNull(),
    firstSeq: bigint('first_seq', { mode: 'number' }).notNull(),
    lastSeq: bigint('last_seq', { mode: 'number' }).notNull(),
    /** Who asked Echo to remember it; null for one read after a pause. */
    askedByUserId: uuid('asked_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    asked: boolean('asked').notNull().default(false),
    documentId: uuid('document_id').references(() => documents.id, { onDelete: 'set null' }),
    lines: jsonb('lines').$type<StretchLine[]>().notNull(),
    /** The channel's `rev` at a change to one of its messages not read again yet; null when none is. */
    dueRev: bigint('due_rev', { mode: 'number' }),
    ...timestamps(),
  },
  table => [
    foreignKey({
      name: 'messaging_fact_stretches_channel_fk',
      columns: [table.tenantId, table.channelId],
      foreignColumns: [messagingChannels.tenantId, messagingChannels.id],
    }).onDelete('cascade'),
    index('messaging_fact_stretches_place_idx').on(
      table.tenantId,
      table.channelId,
      table.placeId,
      table.firstSeq
    ),
    index('messaging_fact_stretches_document_idx').on(table.tenantId, table.documentId),
    index('messaging_fact_stretches_due_idx')
      .on(table.tenantId, table.id)
      .where(sql`${table.dueRev} is not null`),
    tenantIsolation('messaging_fact_stretches'),
  ]
)

/** What Echo notices for a workspace (`@rocketflare/shared/signals-reading`). No row: all of it. */
export const messagingNoticing = pgTable(
  'messaging_noticing',
  {
    tenantId: tenantRef(tenants).primaryKey(),
    home: boolean('home').notNull().default(true),
    decisions: boolean('decisions').notNull().default(true),
    earlierAnswers: boolean('earlier_answers').notNull().default(true),
    answerSureness: text('answer_sureness', { enum: ANSWER_SURENESS })
      .notNull()
      .default('balanced'),
    answersADay: integer('answers_a_day').notNull().default(ANSWERS_A_DAY_DEFAULT),
    changedByUserId: uuid('changed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps(),
  },
  () => [tenantIsolation('messaging_noticing')]
)

/** A person's own choices. No row: all on. */
export const messagingOwnNoticing = pgTable(
  'messaging_own_noticing',
  {
    tenantId: tenantRef(tenants),
    userId: uuid('user_id').notNull(),
    home: boolean('home').notNull().default(true),
    earlierAnswers: boolean('earlier_answers').notNull().default(true),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.userId] }),
    foreignKey({
      name: 'messaging_own_noticing_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    tenantIsolation('messaging_own_noticing'),
  ]
)

/** As `messaging_fact_reading`, for what is noticed: in every conversation but those with Echo. */
export const messagingNoticeReading = pgTable(
  'messaging_notice_reading',
  {
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    /** The thread's original message, or the channel's own id for what is outside threads. */
    placeId: uuid('place_id').notNull(),
    readSeq: bigint('read_seq', { mode: 'number' }).notNull().default(0),
    unread: integer('unread').notNull().default(0),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.channelId, table.placeId] }),
    foreignKey({
      name: 'messaging_notice_reading_channel_fk',
      columns: [table.tenantId, table.channelId],
      foreignColumns: [messagingChannels.tenantId, messagingChannels.id],
    }).onDelete('cascade'),
    index('messaging_notice_reading_due_idx')
      .on(table.tenantId, table.lastMessageAt)
      .where(sql`${table.unread} > 0`),
    tenantIsolation('messaging_notice_reading'),
  ]
)

export const messagingHomeKind = pgEnum('messaging_home_kind', HOME_KINDS)

/**
 * One line of one person's Home, and nobody else's: which message, never what it says. `mention` and `direct` are asked of
 * the messages themselves, so they have a row only once the person is done with one.
 */
export const messagingHomeItems = pgTable(
  'messaging_home_items',
  {
    tenantId: tenantRef(tenants),
    userId: uuid('user_id').notNull(),
    kind: messagingHomeKind('kind').notNull(),
    channelId: uuid('channel_id').notNull(),
    messageId: uuid('message_id').notNull(),
    /** The person is done with it. Reading never opens it again. */
    doneAt: timestamp('done_at', { withTimezone: true }),
    /** A later reading found it answered, or done. */
    settledAt: timestamp('settled_at', { withTimezone: true }),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.userId, table.messageId, table.kind] }),
    foreignKey({
      name: 'messaging_home_items_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'messaging_home_items_message_fk',
      columns: [table.tenantId, table.channelId, table.messageId],
      foreignColumns: [
        messagingMessages.tenantId,
        messagingMessages.channelId,
        messagingMessages.id,
      ],
    }).onDelete('cascade'),
    index('messaging_home_items_message_idx').on(table.tenantId, table.channelId, table.messageId),
    tenantIsolation('messaging_home_items'),
  ]
)

export const messagingDecisionState = pgEnum('messaging_decision_state', [
  'suggested',
  'recorded',
  'dismissed',
])

/** A message in which something was settled (`@rocketflare/shared/decisions`). */
export const messagingDecisions = pgTable(
  'messaging_decisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    messageId: uuid('message_id').notNull(),
    state: messagingDecisionState('state').notNull(),
    /** The message's own time, which the list is in the order of. */
    decidedAt: timestamp('decided_at', { withTimezone: true }).notNull(),
    /** A person's own words for it. */
    words: text('words'),
    recordedByUserId: uuid('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    /** The earlier decision it takes the place of. No key: a read joins it by tenant and channel. */
    replacesId: uuid('replaces_id'),
    /** For one occasion alone: the day after which it is over. `null`: it stands until it is changed. */
    lastDay: date('last_day'),
    ...timestamps(),
  },
  table => [
    unique('messaging_decisions_message_key').on(table.tenantId, table.channelId, table.messageId),
    foreignKey({
      name: 'messaging_decisions_message_fk',
      columns: [table.tenantId, table.channelId, table.messageId],
      foreignColumns: [
        messagingMessages.tenantId,
        messagingMessages.channelId,
        messagingMessages.id,
      ],
    }).onDelete('cascade'),
    index('messaging_decisions_list_idx').on(
      table.tenantId,
      table.channelId,
      table.state,
      table.decidedAt
    ),
    index('messaging_decisions_recorded_by_idx').on(table.recordedByUserId),
    tenantIsolation('messaging_decisions'),
  ]
)

export const messagingAnswerState = pgEnum('messaging_answer_state', [
  'shown',
  'helped',
  'not_helpful',
  // Not used any more.
  'closed',
])

/** An earlier answer Echo gave to a question (`@rocketflare/shared/answered-before`). No answer in it: Echo is still looking. */
export const messagingEarlierAnswers = pgTable(
  'messaging_earlier_answers',
  {
    tenantId: tenantRef(tenants),
    channelId: uuid('channel_id').notNull(),
    /** The question. */
    messageId: uuid('message_id').notNull(),
    userId: uuid('user_id').notNull(),
    answerChannelId: uuid('answer_channel_id'),
    answerMessageId: uuid('answer_message_id'),
    /** The kept fact it is, beside the message that fact was read from if it was said in one. No foreign key: one that is gone says nothing. */
    answerFactId: uuid('answer_fact_id'),
    /** The answer in a sentence of a model's, shown to whoever may see what it was written from. Gone with that message. */
    answerWords: text('answer_words'),
    state: messagingAnswerState('state').notNull().default('shown'),
    ...timestamps(),
  },
  table => [
    primaryKey({ columns: [table.tenantId, table.messageId] }),
    foreignKey({
      name: 'messaging_earlier_answers_person_fk',
      columns: [table.tenantId, table.userId],
      foreignColumns: [tenantUsers.tenantId, tenantUsers.userId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'messaging_earlier_answers_question_fk',
      columns: [table.tenantId, table.channelId, table.messageId],
      foreignColumns: [
        messagingMessages.tenantId,
        messagingMessages.channelId,
        messagingMessages.id,
      ],
    }).onDelete('cascade'),
    foreignKey({
      name: 'messaging_earlier_answers_answer_fk',
      columns: [table.tenantId, table.answerChannelId, table.answerMessageId],
      foreignColumns: [
        messagingMessages.tenantId,
        messagingMessages.channelId,
        messagingMessages.id,
      ],
    }).onDelete('cascade'),
    check(
      'messaging_earlier_answers_whole',
      sql`(${table.answerChannelId} is null) = (${table.answerMessageId} is null)`
    ),
    index('messaging_earlier_answers_user_idx').on(table.tenantId, table.userId, table.createdAt),
    index('messaging_earlier_answers_answer_idx').on(
      table.tenantId,
      table.answerChannelId,
      table.answerMessageId
    ),
    tenantIsolation('messaging_earlier_answers'),
  ]
)
