/**
 * Finishes deleting one account (`@rocketflare/shared/delete-account/index`): what they leave in each
 * workspace, then the account. The request has already blocked them, and that block is the record of what
 * is under way, so this may stop anywhere and run again. Logs hold ids alone.
 */
import { tenantDatabase } from '@rocketflare/kit-sdk/db'
import { type AccountDeletion, accountDeletion } from '@rocketflare/kit-sdk/identity'
import { type JobCtx, type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import { type StepRealtime, stepRealtime } from '@rocketflare/kit-sdk/realtime-step'
import { DELETE_ACCOUNT_JOB } from '@rocketflare/shared/delete-account/index'
import { hasSomethingLeft, workspacesWithTraces } from './places'
import {
  deleteEchoConversation,
  deleteEchoRuns,
  deleteMessages,
  indexWithoutName,
  leavingCtx,
  settleFiles,
  unnameReports,
} from './workspace'

/** One run's share, well under the queue's own limit. The rest is another job's. */
const RUN_MS = 5 * 60_000
/** Somebody may be let into a workspace, or a file saved, while this runs: look again, a few times. */
const ROUNDS = 5

class OutOfTime extends Error {}

export const handleDeleteAccount: JobHandler<typeof DELETE_ACCOUNT_JOB> = async (job, raw) => {
  const ctx = jobCtx(raw)
  const { userId } = job.payload
  const step = stepRealtime(ctx.platform.realtime)
  const steps = accountDeletion(ctx, step.realtime)
  const found = await steps.find(userId)
  if (!found) return
  const until = Date.now() + RUN_MS
  const checkTime = () => {
    if (Date.now() > until) throw new OutOfTime()
  }
  try {
    if (await finish(ctx, steps, step, { userId, ...found, checkTime })) return
  } catch (err) {
    if (!(err instanceof OutOfTime)) throw err
  } finally {
    await step.settle()
  }
  await ctx.enqueue({ type: DELETE_ACCOUNT_JOB, payload: { userId, ...found } })
}

interface Going {
  userId: string
  deleteMessages: boolean
  checkTime: () => void
}

async function finish(
  ctx: JobCtx,
  steps: AccountDeletion,
  step: StepRealtime,
  going: Going
): Promise<boolean> {
  const { userId } = going
  for (let round = 0; round < ROUNDS; round++) {
    const places = new Set([
      ...(await steps.organisations(userId)),
      ...(await workspacesWithTraces(ctx.db, userId)),
    ])
    for (const tenantId of [...places].sort()) {
      going.checkTime()
      await leaveWorkspace(ctx, steps, step, tenantId, going)
      await step.settle()
    }
    const outcome = await steps.erase(userId, tx =>
      hasSomethingLeft(tx, userId, going.deleteMessages)
    )
    if (outcome !== 'again') return true
  }
  return false
}

async function leaveWorkspace(
  ctx: JobCtx,
  steps: AccountDeletion,
  step: StepRealtime,
  tenantId: string,
  going: Going
): Promise<void> {
  const { userId } = going
  const deleteIfAlone = async () =>
    (await steps.isAlone(tenantId, userId)) && (await steps.deleteOrganisation(tenantId, userId))
  if (await deleteIfAlone()) return
  const here = leavingCtx(ctx, step, {
    tenantId,
    userId,
    db: tenantDatabase(ctx.db, tenantId),
    checkTime: going.checkTime,
  })
  await deleteEchoConversation(here)
  await deleteEchoRuns(here)
  await deleteMessages(here, going.deleteMessages)
  await unnameReports(here)
  await settleFiles(here, (await steps.heir(tenantId, userId))?.userId ?? null)
  // The others may have gone while that ran.
  if (await deleteIfAlone()) return
  await steps.leave(tenantId, userId)
  await indexWithoutName(here)
}
