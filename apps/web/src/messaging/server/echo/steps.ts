/**
 * Telling the asker what Echo is doing (`@rocketflare/shared/echo-steps`), as each tool starts and ends. Nothing
 * waits for it, and an answer is owed to nobody when it fails.
 */
import { KNOWLEDGE_TOOLS } from '@rocketflare/kit-contracts/ai/embeddings'
import type { AgentContext, Tool } from '@rocketflare/kit-sdk/ai'
import { stepRealtime } from '@rocketflare/kit-sdk/realtime-step'
import type { AskEchoPayload, Spent } from '@rocketflare/shared/at-echo/index'
import {
  ECHO_STEP_MAX,
  ECHO_STEPS_SHOWN,
  type EchoStep,
} from '@rocketflare/shared/echo-steps/index'
import { and, eq, isNull } from 'drizzle-orm'
import { messagingMessages } from '../../db/schema'
import { nudgeSteps } from '../nudges'
import { inChannel } from '../store'
import type { ReplyContext } from './reply'
import { DECISIONS_TOOL, SEARCH_TOOL } from './search'
import { PEOPLE_TOOL } from './services'
import { spentBy } from './spent'

const field = (input: unknown, name: string) => {
  const value = (input as Record<string, unknown> | null)?.[name]
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
}

/** `fling_list_sites` of the service at `fling` is "list sites". */
const plainName = ({ name, remoteMcp }: Tool) => {
  const slug = remoteMcp?.slug.replaceAll('-', '_')
  const own = slug && name.startsWith(`${slug}_`) ? name.slice(slug.length + 1) : name
  return own.replace(/[_-]+/g, ' ').trim()
}

/** In the words a person would use. Only the asker reads them. */
export function stepWords(tool: Tool, input: unknown): string {
  const words = () => {
    if (tool.name === DECISIONS_TOOL) return 'Looking through the decisions'
    if (tool.name === SEARCH_TOOL) return `Searching messages for “${field(input, 'query')}”`
    if (tool.name === PEOPLE_TOOL) return `Looking up ${field(input, 'name')}`
    if (tool.name === KNOWLEDGE_TOOLS.search)
      return `Searching documents for “${field(input, 'query')}”`
    if (tool.name === KNOWLEDGE_TOOLS.get) return 'Reading a document'
    if (tool.name === KNOWLEDGE_TOOLS.list) return 'Looking through the documents'
    if (tool.name === KNOWLEDGE_TOOLS.facts)
      return `Looking up facts about ${field(input, 'entity') || 'this'}`
    if (tool.service) return `${tool.service}: ${plainName(tool)}`
    const own = typeof tool.label === 'function' ? tool.label(input) : tool.label
    return own || `Using ${plainName(tool)}`
  }
  const said = words()
  return said.length > ECHO_STEP_MAX ? `${said.slice(0, ECHO_STEP_MAX - 1)}…` : said
}

export async function stepTeller(
  ctx: ReplyContext | null,
  { channelId, messageId }: AskEchoPayload,
  runId: string,
  userId: string,
  logger: AgentContext['logger']
) {
  const m = messagingMessages
  const [reply] = ctx
    ? await ctx.db
        .select({ id: m.id })
        .from(m)
        .where(
          and(
            inChannel(ctx.tenantId, channelId),
            eq(m.echoQuestionId, messageId),
            isNull(m.deletedAt)
          )
        )
    : []
  let steps: EchoStep[] = []
  let spent: Spent | null = null
  // One after the other, so an older list never lands on a newer one.
  let telling = Promise.resolve()
  const tell = (next: EchoStep[], turned = false) => {
    steps = next
    if (!ctx || !reply) return
    const shown = steps.slice(-ECHO_STEPS_SHOWN)
    telling = telling
      .then(async () => {
        if (turned) spent = await spentBy(ctx, runId)
        const step = stepRealtime(ctx.platform.realtime)
        nudgeSteps({ realtime: step.realtime, tenantId: ctx.tenantId }, userId, {
          messageId: reply.id,
          steps: shown,
          ...(spent && { spent }),
        })
        await step.settle()
      })
      .catch(err => logger.warn({ err }, 'messaging: a step of @echo could not be shown'))
  }
  return {
    /** The tool itself, changed and not copied: the kit knows an audited one by its identity. */
    watched(tool: Tool): Tool {
      const { handler } = tool
      if (!handler) return tool
      return Object.assign(tool, {
        handler: async (input: unknown, call?: Parameters<typeof handler>[1]) => {
          const n = steps.length + 1
          tell([...steps, { n, text: stepWords(tool, input), done: false }])
          try {
            return await handler.call(tool, input, call)
          } finally {
            tell(steps.map(step => (step.n === n ? { ...step, done: true } : step)))
          }
        },
      })
    },
    /** The model has answered once more: what it has spent goes with the steps. */
    turned: () => tell(steps, true),
    /** Until the last of them is sent: a run's step may end no sooner. */
    told: () => telling,
  }
}
