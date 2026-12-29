/**
 * "Always allow" on Echo's question (`@rocketflare/shared/echo-tools`): a person lets one tool run for
 * them without asking, until they take it back. For a service they connected themselves it is their choice
 * for that tool, as My connections has it, and the kit goes by it. For the web, or a connection of the
 * workspace's, it is kept here and listed on their account page.
 *
 * It takes the place of their Approve and of nothing else. A tool an admin turned Off is not here to
 * allow, a service's own question (Google: "Send invitations?") still comes, and neither is it offered
 * nor does it count while the workspace has every tool ask first or limits what Echo may do alone.
 */

import type { Tool } from '@rocketflare/kit-sdk/ai'
import { affected, allTables } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { alwaysAllowOwnTool } from '@rocketflare/kit-sdk/integrations'
import { ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import type { EchoAlwaysList } from '@rocketflare/shared/echo-tools/index'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { and, desc, eq, or } from 'drizzle-orm'
import { type AlwaysTool, messagingEchoAlways } from '../../db/schema'
import { requireWorkspaceMember } from '../access'
import type { Searcher } from '../search/readable'

const t = messagingEchoAlways

/** A server an admin added is part of which tool it is: another given its name later is another tool. */
const identityOf = ({ name, remoteMcp, service, ownChoice }: Tool): AlwaysTool => ({
  tool: name,
  serverId: remoteMcp?.serverId ?? '',
  service: service ?? null,
  ...(ownChoice && { own: ownChoice }),
})
const keyOf = ({ tool, serverId }: Pick<AlwaysTool, 'tool' | 'serverId'>) => `${serverId} ${tool}`

/** What the card says of an ask, by its tool's name. */
export interface AskFacts {
  /** What Always allow would remember; nothing where it may not be offered. */
  alwaysFor(toolName: string): AlwaysTool | undefined
  /** It is asked for the address alone, and is every time. */
  ownAddress(toolName: string): boolean
}

const asksFirst = (tool: Tool) => Boolean(tool.requiresApproval || tool.requiresApprovalWhen)

/** The web's two, which only read and say neither way. A service's tool always says. */
const WEB_READS = new Set(['web_search', 'web_fetch_page'])
/** Whether a call may change something elsewhere. One that does not say is taken to. */
const mayChange = ({ name, sideEffects }: Tool) => sideEffects ?? !WEB_READS.has(name)

async function workspaceAsksAlways(
  { db, tenantId }: Pick<Searcher, 'db' | 'tenantId'>,
  policyDefault: string | undefined
): Promise<{ all: boolean; services: boolean }> {
  const { autonomyLimits, integrationOrgSettings } = allTables(db)
  const [limits, settings] = await Promise.all([
    db
      .select({ key: autonomyLimits.key })
      .from(autonomyLimits)
      .where(
        and(
          eq(autonomyLimits.tenantId, tenantId),
          or(
            and(eq(autonomyLimits.scope, 'agent'), eq(autonomyLimits.key, ECHO_AGENT)),
            and(eq(autonomyLimits.scope, 'domain'), eq(autonomyLimits.key, MESSAGING_ID))
          )
        )
      ),
    db
      .select({ policy: integrationOrgSettings.mcpServers })
      .from(integrationOrgSettings)
      .where(eq(integrationOrgSettings.tenantId, tenantId)),
  ])
  return {
    all: limits.length > 0,
    services: (settings[0]?.policy ?? policyDefault) === 'trusted_only',
  }
}

/**
 * Lets what this person always allows run unasked. The run's own objects are changed, not copied: the
 * kit knows an audited tool by its identity. Answers which of the others they may be offered it for.
 *
 * `strangers`: people from outside wrote what Echo reads (a community channel). Every tool that may change
 * something then asks each time, whatever anybody set to Always allow, and offers none.
 */
export async function allowAlways(
  searcher: Pick<Searcher, 'db' | 'tenantId' | 'userId'>,
  tools: readonly Tool[],
  { policyDefault, strangers = false }: { policyDefault?: string; strangers?: boolean } = {}
): Promise<AskFacts> {
  const { db, tenantId, userId } = searcher
  const held = new Set(strangers ? tools.filter(mayChange) : [])
  for (const tool of held)
    Object.assign(tool, { requiresApproval: true, requiresApprovalWhen: undefined })
  // However it is set, a tool that opens addresses asks about one of the model's own choosing.
  const ownAddress = (name: string) => {
    const tool = tools.find(one => one.name === name)
    return Boolean(tool?.egressGuard && !asksFirst(tool))
  }
  const asking = tools.filter(tool => asksFirst(tool) && !held.has(tool))
  if (!asking.length) return { alwaysFor: () => undefined, ownAddress }
  const [first, rows] = await Promise.all([
    workspaceAsksAlways(searcher, policyDefault),
    db
      .select({ tool: t.tool, serverId: t.serverId })
      .from(t)
      .where(and(eq(t.tenantId, tenantId), eq(t.userId, userId))),
  ])
  const allowed = new Set(rows.map(keyOf))
  const offered = new Map<string, AlwaysTool>()
  for (const tool of asking) {
    if (first.all || (first.services && tool.service)) continue
    const its = identityOf(tool)
    if (!its.own && allowed.has(keyOf(its)))
      Object.assign(tool, {
        requiresApproval: false,
        requiresApprovalWhen: undefined,
        // Their approval was also what let it send data out: as with an admin's Always allow, this is now.
        ...(!tool.egressGuard && {
          egressAccepted: tool.egressAccepted ?? 'the person asking always allows it',
        }),
      })
    else offered.set(tool.name, its)
  }
  return { alwaysFor: name => offered.get(name), ownAddress }
}

export async function rememberAlways(ctx: RequestCtx, { own, ...its }: AlwaysTool): Promise<void> {
  if (own) return alwaysAllowOwnTool(ctx, own)
  const { db, tenantId, userId } = ctx
  await db
    .insert(t)
    .values({ tenantId, userId, ...its })
    .onConflictDoNothing()
}

/** "google_calendar_create_event" as a person reads it. */
const labelOf = (tool: string) => {
  const words = tool.replace(/[_.-]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export async function listAlways(ctx: RequestCtx): Promise<EchoAlwaysList> {
  await requireWorkspaceMember(ctx)
  const rows = await ctx.db
    .select()
    .from(t)
    .where(and(eq(t.tenantId, ctx.tenantId), eq(t.userId, ctx.userId)))
    .orderBy(desc(t.createdAt), t.id)
  return {
    items: rows.map(({ id, tool, service, createdAt }) => ({
      id,
      label: labelOf(tool),
      service,
      since: createdAt,
    })),
  }
}

/** Their own alone: anybody else's is not there. */
export async function forgetAlways(ctx: RequestCtx): Promise<void> {
  await requireWorkspaceMember(ctx)
  const gone = await ctx.db
    .delete(t)
    .where(and(eq(t.tenantId, ctx.tenantId), eq(t.userId, ctx.userId), eq(t.id, ctx.uuid('id'))))
  if (!affected(gone)) ctx.notFound('Not found')
}
