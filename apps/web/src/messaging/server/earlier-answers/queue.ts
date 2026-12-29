/**
 * Whether a message just sent is worth looking into, by plain code and with no query: a sender never waits for it, and
 * nothing here reads what the words mean. The rest is the job's (`job.ts`).
 */
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { EARLIER_ANSWER_JOB } from '@rocketflare/shared/answered-before/index'
import type { MessagingChannelRow } from '../../db/schema'
import { isGuest } from '../guests/rules'

/** Shorter than this is an "ok" or an emoji. */
const LETTERS_MIN = 4

export interface JustSent {
  channel: Pick<MessagingChannelRow, 'id' | 'kind'>
  id: string
  rootId: string | null
  body: string
  /** It asked Echo. */
  asked: boolean
  /** Another app wrote it for the person. */
  fromApp: boolean
}

/** Another look, for a decision alone: the message was edited. */
export function queueDecisionLook(
  ctx: PersonCtx,
  { channel, id, body }: Pick<JustSent, 'channel' | 'id' | 'body'>
): void {
  if (channel.kind !== 'public' || body.trim().length < LETTERS_MIN) return
  const payload = { channelId: channel.id, messageId: id, decisionOnly: true }
  ctx.defer(() => ctx.enqueue({ type: EARLIER_ANSWER_JOB, payload }))
}

/**
 * After the commit, and at once: the asker is waiting to know whether Echo has picked it up. A failure is logged, never the sender's
 * problem: then nothing is said. What asks nobody, such as a reply or a post by an app, may still be a decision.
 */
export function queueFirstLook(ctx: PersonCtx, sent: JustSent): void {
  const { channel, id, rootId, body, asked, fromApp } = sent
  // An API key writes for a program, which reads no answer.
  const byHand = ctx.actor.kind === 'person' && ctx.actor.via === 'session'
  if (rootId || asked || fromApp || isGuest(ctx) || !byHand) {
    queueDecisionLook(ctx, sent)
    return
  }
  if (channel.kind !== 'public' || body.trim().length < LETTERS_MIN) return
  ctx.defer(() =>
    ctx.enqueue({ type: EARLIER_ANSWER_JOB, payload: { channelId: channel.id, messageId: id } })
  )
}
