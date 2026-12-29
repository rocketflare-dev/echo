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

/** After the commit, and at once: the asker is waiting to know whether Echo has picked it up. A failure is logged, never the sender's problem: then nothing is said. */
export function queueEarlierAnswer(ctx: PersonCtx, sent: JustSent): void {
  const { channel, id, rootId, body, asked, fromApp } = sent
  if (channel.kind !== 'public' || rootId || asked || fromApp || isGuest(ctx)) return
  // An API key writes for a program, which reads no answer.
  if (ctx.actor.kind !== 'person' || ctx.actor.via !== 'session') return
  if (body.trim().length < LETTERS_MIN) return
  ctx.defer(() =>
    ctx.enqueue({ type: EARLIER_ANSWER_JOB, payload: { channelId: channel.id, messageId: id } })
  )
}
