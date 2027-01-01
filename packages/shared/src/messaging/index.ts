/**
 * The `messaging` domain, shared half (docs/design/boundaries.md). Its contracts are in
 * `../channels`, `../messages`, `../threads`, `../reactions`, `../mentions`, `../files`, `../search`,
 * `../notifications`, `../profiles`, `../typing`, `../at-echo`, `../echo-oversight`, `../policies`, `../reports`,
 * `../blocking`, `../delete-account`, `../pause-reading`, `../remember`, `../presence`, `../signals-reading`, `../home`,
 * `../decisions`, `../answered-before`, `../guests`, `../community`, `../joining-page`, `../turnstile`, `../apps` and `../cards`.
 */

import type { SharedDomain } from '@rocketflare/kit-contracts/plugins/types'
import { z } from 'zod'
import { androidPushConfigShape } from '../android-push/index'
import {
  EARLIER_ANSWER_JOB,
  EARLIER_ANSWER_PROMPT,
  earlierAnswerPayloadSchema,
} from '../answered-before/index'
import { applePushConfigShape } from '../apple-push/index'
import { ASK_ECHO_JOB, askEchoPayloadSchema, ECHO_AGENT, ECHO_PROMPT } from '../at-echo/index'
import { DELETE_ACCOUNT_JOB, deleteAccountPayloadSchema } from '../delete-account/index'
import { ECHO_OVERSIGHT_SUBJECT } from '../echo-oversight/index'
import { messageSchema } from '../messages/index'
import { CHAT_FACTS_SUBJECT, READ_CHAT_JOB, readChatPayloadSchema } from '../pause-reading/index'
import { policiesConfigShape } from '../policies/index'
import { CHECK_ACTIVE_JOB, checkActivePayloadSchema } from '../presence/index'
import { reactionSchema } from '../reactions/index'
import { reportsConfigShape } from '../reports/index'
import { reviewerConfigShape } from '../reviewer/index'
import { NOTICE_JOB, NOTICING_SUBJECT, noticePayloadSchema } from '../signals-reading/index'
import { turnstileConfigShape } from '../turnstile/index'

export const MESSAGING_ID = 'messaging'

/** The CASL subject: `read` and `create`. Which channel a person may open is decided per channel. */
export const MESSAGING_CHANNEL_SUBJECT = 'MessagingChannel'

/**
 * Query-key roots, and the `entity` of the nudges that refresh them. A nudge about a private channel
 * or a direct message goes only to the people in it, never to the whole workspace.
 */
export const MESSAGING_CHANNELS_ENTITY = 'messaging:channels'
/**
 * What a nudge of `MESSAGING_CHANNELS_ENTITY` may add when only a number moved, so a tab changes its own
 * list instead of asking for it: a message arrived, or the person read further. Sent to the channel's
 * people alone. Without one, everything is read again.
 *
 * `message`: the new message itself, for the tabs that have its channel open. Private ones too: the people it is sent
 * to are read after it is saved, so each was in the channel when it was written. Never to a guest, nor in a
 * community channel.
 *
 * `removed`: the reader may not open this channel any more. What is held of it is dropped, before anything is asked.
 */
export const channelHintSchema = z.object({
  arrived: z
    .object({
      channelId: z.uuid(),
      seq: z.number().int(),
      authorId: z.uuid(),
      message: messageSchema.optional(),
    })
    .optional(),
  read: z.object({ channelId: z.uuid(), seq: z.number().int() }).optional(),
  removed: z.object({ channelId: z.uuid() }).optional(),
})
export type ChannelHint = z.infer<typeof channelHintSchema>
/** The loaded pages of messages. Never nudged: a nudge would read every loaded page again. */
export const MESSAGING_MESSAGES_ENTITY = 'messaging:messages'
/** One root per channel, so a message moves only the tabs that have its channel open. */
export const messagingChangesEntity = (channelId: string) => `messaging:changes.${channelId}`
/** What its nudge may add: the one change is this `rev`, which a tab may have been sent already. */
export const changesHintSchema = z.object({ rev: z.number().int() })
export type ChangesHint = z.infer<typeof changesHintSchema>
/**
 * An edit or a reaction, sent to the channel's members before the nudge that gives its `rev`. It is told only in
 * this, which an app that does not know it ignores, and then asks. What differs between readers is never in it:
 * whose own a reaction is, each works out from `by`. A new kind of change needs an entity of its own, or an older
 * app takes this for all there was.
 */
export const MESSAGING_CHANGED_ENTITY = 'messaging:changed'
export const changedHintSchema = z.object({
  channelId: z.uuid(),
  messageId: z.uuid(),
  rev: z.number().int(),
  change: z.union([
    z.object({
      edit: messageSchema.pick({ body: true, card: true, editedAt: true, mentions: true }),
    }),
    z.object({
      reacted: z.object({
        by: z.uuid(),
        emoji: z.string(),
        on: z.boolean(),
        /** All there are now. */
        all: z.array(reactionSchema.omit({ mine: true })),
      }),
    }),
  ]),
})
export type ChangedHint = z.infer<typeof changedHintSchema>
/** A longer message is asked for by the tabs that show it, not sent to every member's. */
export const PUSHED_BODY_MAX = 2000

/** The caller's Mentions list and its badge: nudged only to the people a message reaches. */
export const MESSAGING_MENTIONS_ENTITY = 'messaging:mentions'

/**
 * The person has read a thread up to here, on another device. Sent to them alone, with a `ThreadReadHint`:
 * reading moves no `rev`, so `/changes` never says it. There is nothing to fetch.
 */
export const MESSAGING_THREADS_ENTITY = 'messaging:threads'
export const threadReadHintSchema = z.object({
  channelId: z.uuid(),
  rootId: z.uuid(),
  seq: z.number().int(),
})
export type ThreadReadHint = z.infer<typeof threadReadHintSchema>

/** Someone is writing. Sent to the others in the channel alone, with a `TypingHint`; there is nothing to fetch. */
export const MESSAGING_TYPING_ENTITY = 'messaging:typing'

/** A step of Echo's work, with an `EchoStepsHint`. Sent to the person who asked alone; there is nothing to fetch. */
export const MESSAGING_ECHO_STEPS_ENTITY = 'messaging:echo-steps'

/** Bring one thread's document in the index up to date, or remove it. Safe to run twice. */
export const INDEX_THREAD_JOB = 'messaging.index-thread'
export const indexThreadPayloadSchema = z.object({ channelId: z.uuid(), rootId: z.uuid() })
export type IndexThreadPayload = z.infer<typeof indexThreadPayloadSchema>

/** Remove the stored bytes of files whose rows are gone. Safe to run twice. */
export const DELETE_FILES_JOB = 'messaging.delete-files'
export const deleteFilesPayloadSchema = z.object({
  keys: z.array(z.string().min(1).max(200)).min(1),
})
export type DeleteFilesPayload = z.infer<typeof deleteFilesPayloadSchema>

/** Notify people of one message, a few seconds after it. `deviceIds`: only these, a part of a large send. */
export const PUSH_MESSAGE_JOB = 'messaging.push-message'
export const pushMessagePayloadSchema = z.object({
  channelId: z.uuid(),
  messageId: z.uuid(),
  deviceIds: z.array(z.uuid()).min(1).max(100).optional(),
})
export type PushMessagePayload = z.infer<typeof pushMessagePayloadSchema>

/** A P-256 private key as a JWK, base64url-encoded: what `WEB_PUSH_PRIVATE_KEY` holds. */
function isWebPushKey(value: string): boolean {
  try {
    const jwk = JSON.parse(atob(value.replaceAll('-', '+').replaceAll('_', '/')))
    return (
      jwk.kty === 'EC' &&
      jwk.crv === 'P-256' &&
      [jwk.d, jwk.x, jwk.y].every(part => typeof part === 'string' && /^[\w-]{43}$/.test(part))
    )
  } catch {
    return false
  }
}

export const messagingConfigShape = {
  ...androidPushConfigShape,
  ...applePushConfigShape,
  ...policiesConfigShape,
  ...reportsConfigShape,
  ...reviewerConfigShape,
  ...turnstileConfigShape,
  // A blank `KEY=` line is unset. The message is fixed, so a bad value is never printed.
  WEB_PUSH_PRIVATE_KEY: z.preprocess(
    value => (value === '' ? undefined : value),
    z.string().refine(isWebPushKey, 'Not a P-256 private key as a base64url JWK').optional()
  ),
}

/** One notification to one browser, asked for by its owner. */
export const PUSH_TEST_JOB = 'messaging.push-test'
export const pushTestPayloadSchema = z.object({ deviceId: z.uuid(), nonce: z.uuid() })
export type PushTestPayload = z.infer<typeof pushTestPayloadSchema>

export const messagingShared = {
  id: MESSAGING_ID,
  label: 'Messaging',
  subjects: [
    MESSAGING_CHANNEL_SUBJECT,
    ECHO_OVERSIGHT_SUBJECT,
    CHAT_FACTS_SUBJECT,
    NOTICING_SUBJECT,
  ],
  config: messagingConfigShape,
  agentKeys: [ECHO_AGENT],
  promptKeys: [ECHO_PROMPT, EARLIER_ANSWER_PROMPT],
  jobs: [
    z.object({ type: z.literal(INDEX_THREAD_JOB), payload: indexThreadPayloadSchema }),
    z.object({ type: z.literal(DELETE_FILES_JOB), payload: deleteFilesPayloadSchema }),
    z.object({ type: z.literal(PUSH_MESSAGE_JOB), payload: pushMessagePayloadSchema }),
    z.object({ type: z.literal(PUSH_TEST_JOB), payload: pushTestPayloadSchema }),
    z.object({ type: z.literal(ASK_ECHO_JOB), payload: askEchoPayloadSchema }),
    z.object({ type: z.literal(DELETE_ACCOUNT_JOB), payload: deleteAccountPayloadSchema }),
    z.object({ type: z.literal(READ_CHAT_JOB), payload: readChatPayloadSchema }),
    z.object({ type: z.literal(NOTICE_JOB), payload: noticePayloadSchema }),
    z.object({ type: z.literal(EARLIER_ANSWER_JOB), payload: earlierAnswerPayloadSchema }),
    z.object({ type: z.literal(CHECK_ACTIVE_JOB), payload: checkActivePayloadSchema }),
  ],
} as const satisfies SharedDomain
