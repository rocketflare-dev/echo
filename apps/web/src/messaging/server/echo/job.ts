import type { JobHandler } from '@rocketflare/kit-sdk/jobs'
import type { ASK_ECHO_JOB } from '@rocketflare/shared/at-echo/index'

/** The contract's stand-in: ticket T7 writes it. Nothing queues this job yet. */
export const handleAskEcho: JobHandler<typeof ASK_ECHO_JOB> = async () => {
  throw new Error('messaging.ask-echo is not built yet')
}
