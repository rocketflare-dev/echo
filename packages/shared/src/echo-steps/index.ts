/**
 * What Echo is doing while it works on an answer: contracts. Told live to the person who asked, on their own
 * devices, and to nobody else: the words of a step may name what only they can see. Stored nowhere, so an
 * app opened halfway shows the steps from the next one on. Everyone else sees that Echo is at work.
 */
import { z } from 'zod'
import { spentSchema } from '../at-echo/index'

/** As many as are shown at a time. */
export const ECHO_STEPS_SHOWN = 3
export const ECHO_STEP_MAX = 120

export const echoStepSchema = z.object({
  /** Which one it is, from 1. */
  n: z.number().int(),
  text: z.string(),
  done: z.boolean(),
})
export type EchoStep = z.infer<typeof echoStepSchema>

/** What the nudge of `MESSAGING_ECHO_STEPS_ENTITY` carries: the last few, each time whole. */
export const echoStepsHintSchema = z.object({
  /** Echo's reply, still `thinking`. */
  messageId: z.uuid(),
  steps: z.array(echoStepSchema),
  /** What it has spent so far, after each of the model's turns. Left out before the first. */
  spent: spentSchema.optional(),
})
export type EchoStepsHint = z.infer<typeof echoStepsHintSchema>

export const NO_STEPS: EchoStep[] = []
