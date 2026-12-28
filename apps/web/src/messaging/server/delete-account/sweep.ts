/** Every hour, take up again each account whose deletion has not finished: its job was lost, or gave up. */
import { accountDeletion } from '@rocketflare/kit-sdk/identity'
import { cronCtx, type ScheduledTask } from '@rocketflare/kit-sdk/jobs'
import { stepRealtime } from '@rocketflare/kit-sdk/realtime-step'
import { DELETE_ACCOUNT_JOB } from '@rocketflare/shared/delete-account/index'

const UNFINISHED_AFTER_MS = 60 * 60_000
const PER_RUN = 100

/** `allTenants`: an account belongs to no one workspace, and a workspace with messaging off is left too. */
export const finishAccountDeletions: ScheduledTask = {
  name: 'messaging.finish-account-deletions',
  allTenants: true,
  async run(raw) {
    const ctx = cronCtx(raw)
    const steps = accountDeletion(ctx, stepRealtime(ctx.platform.realtime).realtime)
    const late = await steps.unfinished(new Date(Date.now() - UNFINISHED_AFTER_MS), PER_RUN)
    if (!late.length) return
    await ctx.enqueueMany(late.map(payload => ({ type: DELETE_ACCOUNT_JOB, payload })))
    ctx.logger.warn(
      { userIds: late.map(one => one.userId) },
      'account deletion: taken up again after an hour'
    )
  },
}
