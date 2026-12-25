import type { JobHandler } from '@rocketflare/kit-sdk/jobs'
import type { PUSH_MESSAGE_JOB } from '@rocketflare/shared/messaging/index'

export const handlePushMessage: JobHandler<typeof PUSH_MESSAGE_JOB> = async () => {}
