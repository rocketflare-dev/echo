/** `messaging.earlier-answer`: look for an earlier answer to one message (`@rocketflare/shared/answered-before`). */
import type { JobHandler } from '@rocketflare/kit-sdk/jobs'
import type { EARLIER_ANSWER_JOB } from '@rocketflare/shared/answered-before/index'

export const handleEarlierAnswer: JobHandler<typeof EARLIER_ANSWER_JOB> = async () => {}
