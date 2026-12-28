/** `messaging.notice`: read what a conversation said, once it has gone quiet (`@rocketflare/shared/signals-reading`). */
import type { JobHandler } from '@rocketflare/kit-sdk/jobs'
import type { NOTICE_JOB } from '@rocketflare/shared/signals-reading/index'

export const handleNotice: JobHandler<typeof NOTICE_JOB> = async () => {}
