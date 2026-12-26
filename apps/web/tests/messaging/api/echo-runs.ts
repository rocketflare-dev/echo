/** Queued questions taken to their answers as they are deployed: the job, the Workflow, the event. */
import { allTables } from '@rocketflare/kit-sdk/db'
import { testHost } from '@rocketflare/kit-testkit/fixtures/entry-points'
import {
  createAgentRunWorkflow,
  createExecutionContext,
  createFakeWorkflowStep,
  type createTestEnv,
  deliverEvents,
  type PlatformChatTurn,
  runQueuedJobs,
  scriptPlatformChat,
  type setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { ASK_ECHO_JOB, ECHO_AGENT, type EchoOutput } from '@rocketflare/shared/at-echo/index'
import { and, eq } from 'drizzle-orm'

class AgentRunWorkflow extends createAgentRunWorkflow(testHost) {}

type Env = ReturnType<typeof createTestEnv>
type Script = Parameters<typeof scriptPlatformChat>[1]

export const submit = (answer: Partial<EchoOutput> = {}): PlatformChatTurn => ({
  toolCalls: [
    {
      name: 'submit_answer',
      input: { found: true, text: 'It flies on Friday.', sourceIds: [], ...answer },
    },
  ],
})
export const search = (query: string): PlatformChatTurn => ({
  toolCalls: [{ name: 'search_messages', input: { query } }],
})

/**
 * Sent while the run engine is down, so the send cannot start the run itself and `messaging.ask-echo`
 * is queued for it.
 */
export async function engineDown<T>(env: Env, work: () => Promise<T>): Promise<T> {
  const engine = env.AGENT_RUN_WORKFLOW
  Object.assign(env, { AGENT_RUN_WORKFLOW: undefined })
  try {
    return await work()
  } finally {
    Object.assign(env, { AGENT_RUN_WORKFLOW: engine })
  }
}

function during(env: Env, work: () => Promise<unknown>) {
  const { ai } = stubs(env)
  if (!ai) throw new Error('this env has no AI binding')
  const scripted = ai.respond.bind(ai)
  let done = false
  ai.respond = async (model, inputs) => {
    if (inputs.messages && !done) {
      done = true
      await work()
    }
    return scripted(model, inputs)
  }
}

export function echoRuns(db: ReturnType<typeof setupTestDatabase>) {
  const startJobs = (env: Env) => runQueuedJobs(env, db, ASK_ECHO_JOB)

  const runsOf = (tenantId: string) => {
    const { agentRuns } = allTables(db)
    return db
      .select()
      .from(agentRuns)
      .where(and(eq(agentRuns.tenantId, tenantId), eq(agentRuns.agentKey, ECHO_AGENT)))
  }

  /** Each queued run to its end, as the Workflow does it, then the settled event's handlers. */
  async function finishRuns(
    env: Env,
    tenantId: string,
    script: Script = [submit()],
    /** Between the run's end and what hears of it. */
    beforeHeard?: () => Promise<unknown>,
    /** While the model is first answering. */
    whileThinking?: () => Promise<unknown>,
    /** While the run waits for a person's approval. */
    whileAsking?: () => Promise<unknown>
  ) {
    const calls = scriptPlatformChat(env, script)
    if (whileThinking) during(env, whileThinking)
    for (const run of (await runsOf(tenantId)).filter(r => r.status === 'queued')) {
      const { step } = createFakeWorkflowStep({
        ...(whileAsking && { onWait: async () => (await whileAsking()) ?? {} }),
      })
      await new AgentRunWorkflow(createExecutionContext(), env).run(
        {
          payload: { runId: run.id, tenantId },
          timestamp: new Date(),
          instanceId: run.id,
          workflowName: 'rocketflare-agent-run',
        },
        step as unknown as Parameters<AgentRunWorkflow['run']>[1]
      )
    }
    await beforeHeard?.()
    await deliverEvents(env, db)
    return calls
  }

  async function answer(env: Env, tenantId: string, script?: Script) {
    await startJobs(env)
    return finishRuns(env, tenantId, script)
  }

  return { startJobs, runsOf, finishRuns, answer }
}
