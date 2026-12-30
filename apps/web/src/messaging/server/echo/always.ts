/**
 * "Always allow" on Echo's question (`@rocketflare/shared/echo-tools`): a person lets one tool run for
 * them without asking, until they take it back. For a service they connected themselves it is their choice
 * for that tool, as My connections has it, and the kit goes by it. For the web, or a connection of the
 * workspace's, it is kept here and listed on their account page.
 *
 * It takes the place of their Approve and of nothing else. A tool an admin turned Off is not here to
 * allow, a service's own question (Google: "Send invitations?") still comes, and neither is it offered
 * nor does it count while the workspace has every tool ask first or limits what Echo may do alone.
 *
 * Once a run has read an app's words, or a guest's in a public channel (`from-apps.ts`), every tool that changes something asks, whatever
 * anybody set it to, and the card says why. It does not offer Always allow, and reading never asks.
 */

import type { Tool } from '@rocketflare/kit-sdk/ai'
import { affected, allTables } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { alwaysAllowOwnTool } from '@rocketflare/kit-sdk/integrations'
import { ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import type { EchoAlwaysList } from '@rocketflare/shared/echo-tools/index'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { and, desc, eq, or } from 'drizzle-orm'
import {
  type AlwaysTool,
  messagingApps,
  messagingEchoAlways,
  messagingMessages,
} from '../../db/schema'
import { requireWorkspaceMember } from '../access'
import type { Searcher } from '../search/readable'
import { isGuestName } from './from-apps'
import { HELD_BACK } from './held-back'
import { DECISIONS_TOOL, SEARCH_TOOL } from './search'
import { aboutTools } from './services'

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
  /** It is asked for the address alone, and is every time. `message`: what the kit asks. */
  ownAddress(toolName: string, message?: string): boolean
  /** It asks only because the run read an app's words. Nothing where it would have asked anyway. */
  appWhy(toolName: string, input: unknown, message?: string): string | undefined
}

/** The run's calls as they stand, for an app's words read in the same step (`holdBack`). */
export interface AppGate extends AskFacts {
  /**
   * Why a call may not run in this step: it changes something, would ask nobody, and was made beside a
   * read of messages, whose answer may hold an app's words. Made again afterwards, it asks or runs as
   * what was read says. The kit asks about a step's calls before any of them runs, so it cannot ask here.
   */
  holdBack(toolName: string, input: unknown, beside: readonly string[]): string | undefined
}

/** The tools whose answers can hold an app's message. */
const READS_MESSAGES = new Set([SEARCH_TOOL, DECISIONS_TOOL])

const asksFirst = (tool: Tool) => Boolean(tool.requiresApproval || tool.requiresApprovalWhen)

/** The web's two, which only read and say neither way. A service's tool always says. */
const WEB_READS = new Set(['web_search', 'web_fetch_page'])
/** Whether a call may change something elsewhere. One that does not say is taken to. */
const mayChange = ({ name, sideEffects }: Tool) => sideEffects ?? !WEB_READS.has(name)

/** Whether this call asks a person by the tool's own settings. One that cannot say asks. */
function asksFor(tool: Tool, when: Tool['requiresApprovalWhen'], input: unknown): boolean {
  if (!when) return tool.requiresApproval === true
  try {
    return when.call(tool, input as never)
  } catch {
    return true
  }
}

/** "google_calendar_create_event" as a person reads it. */
const labelOf = (tool: string) => {
  const words = tool.replace(/[_.-]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const defaultMessage = (tool: Tool) => tool.approvalMessage ?? `Run ${tool.name}?`

/** Who let a tool run without asking. */
type SetBy = 'you' | 'admin' | undefined

/** At most two are named, apps or guests. Their names are plain words already (`plainAppName`, `asGuest`). */
export function appWhyWords(from: readonly string[], setBy: SetBy): string {
  const guests = from.filter(isGuestName)
  const apps = from.filter(name => !isGuestName(name))
  const [first, second, ...more] = apps
  const read = !second
    ? `a message from ${first}, an app,`
    : more.length
      ? `messages from the apps ${first}, ${second} and others,`
      : `messages from the apps ${first} and ${second},`
  const reads = [
    ...(apps.length
      ? [`it read ${read} and apps can pass on text written by people outside your workspace`]
      : []),
    ...(guests.length
      ? [
          `it read ${guests.length > 1 ? 'messages' : 'a message'} from ${guests.slice(0, 2).join(' and ')}${guests.length > 2 ? ' and others' : ''}, from outside your workspace`,
        ]
      : []),
  ]
  const set =
    setBy === 'you'
      ? 'You set this to Always allow. '
      : setBy === 'admin'
        ? 'An admin set this to Always allow. '
        : ''
  return `${set}Echo is asking${set ? ' this time' : ''} because ${reads.join(', and ')}.`
}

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

/** The tools of their own connections that they chose Always allow for, under My connections. */
async function ownAllowed(
  { db, tenantId, userId }: Pick<Searcher, 'db' | 'tenantId' | 'userId'>,
  tools: readonly Tool[]
): Promise<Set<Tool>> {
  const theirs = tools.filter(tool => tool.ownChoice)
  if (!theirs.length) return new Set()
  const { integrationConnections: c, integrationMcpConnectionToolChoices: choice } = allTables(db)
  const rows = await db
    .select({
      integrationId: c.integrationId,
      mcpServerId: c.mcpServerId,
      toolName: choice.toolName,
    })
    .from(choice)
    .innerJoin(c, and(eq(c.tenantId, choice.tenantId), eq(c.id, choice.connectionId)))
    .where(
      and(eq(choice.tenantId, tenantId), eq(c.ownerUserId, userId), eq(choice.approval, 'allow'))
    )
  return new Set(
    theirs.filter(({ ownChoice }) =>
      rows.some(
        row =>
          row.integrationId === ownChoice?.integrationId &&
          row.mcpServerId === ownChoice.mcpServerId &&
          row.toolName === ownChoice.toolName
      )
    )
  )
}

/**
 * Lets what this person always allows run unasked. The run's own objects are changed, not copied: the
 * kit knows an audited tool by its identity. Answers which of the others they may be offered it for.
 *
 * `strangers`: people from outside wrote what Echo reads (a community channel). Every tool that may change
 * something then asks each time, whatever anybody set to Always allow, and offers none.
 *
 * `apps`: the apps whose words the run has read, asked at each call. While there are any, every tool that
 * may change something asks, `own` (Echo's) included.
 */
export async function allowAlways(
  searcher: Pick<Searcher, 'db' | 'tenantId' | 'userId'>,
  tools: readonly Tool[],
  {
    policyDefault,
    strangers = false,
    apps = () => [],
    own = [],
  }: {
    policyDefault?: string
    strangers?: boolean
    apps?: () => readonly string[]
    own?: readonly Tool[]
  } = {}
): Promise<AppGate> {
  const { db, tenantId, userId } = searcher
  const held = new Set(strangers ? tools.filter(mayChange) : [])
  for (const tool of held)
    Object.assign(tool, { requiresApproval: true, requiresApprovalWhen: undefined })
  const asking = tools.filter(tool => asksFirst(tool) && !held.has(tool))
  const about = new Set(aboutTools(tools))
  const changing = [...tools, ...own].filter(tool => mayChange(tool) && !about.has(tool.name))
  const [first, rows, theirs, anyApp, anyGuest] = await Promise.all([
    workspaceAsksAlways(searcher, policyDefault),
    db
      .select({ tool: t.tool, serverId: t.serverId })
      .from(t)
      .where(and(eq(t.tenantId, tenantId), eq(t.userId, userId))),
    ownAllowed(searcher, tools),
    db
      .select({ id: messagingApps.id })
      .from(messagingApps)
      .where(eq(messagingApps.tenantId, tenantId))
      .limit(1),
    db
      .select({ id: messagingMessages.id })
      .from(messagingMessages)
      .where(and(eq(messagingMessages.tenantId, tenantId), eq(messagingMessages.byGuest, true)))
      .limit(1),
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

  // However it is set, a tool that opens addresses asks about one of the model's own choosing.
  const guarded = new Set(
    tools.filter(tool => tool.egressGuard && !asksFirst(tool)).map(tool => tool.name)
  )
  // Each changing tool, with what decided before whether a call of it asks. One that asks every time
  // is left as it is: the kit judges a tool set by that.
  const gated = new Map<string, { tool: Tool; when: Tool['requiresApprovalWhen']; setBy: SetBy }>()
  for (const tool of changing) {
    const when = tool.requiresApprovalWhen
    if (tool.requiresApproval && !when) continue
    const setBy: SetBy =
      allowed.has(keyOf(identityOf(tool))) || theirs.has(tool)
        ? 'you'
        : tool.service
          ? 'admin'
          : undefined
    gated.set(tool.name, { tool, when, setBy })
    Object.assign(tool, {
      // Declining is an answer Echo reads, as for any service's tool.
      onReject: tool.onReject ?? 'tell_model',
      ...(!asksFirst(tool) &&
        !tool.egressGuard &&
        !tool.approvalMessage && {
          approvalMessage: `May Echo use “${labelOf(tool.name)}”${tool.service ? ` on ${tool.service}` : ''}?`,
        }),
      requiresApprovalWhen: (input: unknown) => asksFor(tool, when, input) || apps().length > 0,
    })
  }
  /** It would ask this call whatever had been read. */
  const anyway = (name: string, input: unknown) => {
    const one = gated.get(name)
    return !one || first.all || asksFor(one.tool, one.when, input)
  }
  const unsourced = (name: string, message: string | undefined) => {
    const tool = gated.get(name)?.tool
    return guarded.has(name) && (!tool || message !== defaultMessage(tool))
  }
  const appWhy = (name: string, input: unknown, message?: string) => {
    const read = apps()
    if (!read.length || anyway(name, input) || unsourced(name, message)) return undefined
    return appWhyWords(read, gated.get(name)?.setBy)
  }
  return {
    alwaysFor: name => offered.get(name),
    ownAddress: (name, message) =>
      guarded.has(name) && (!gated.has(name) || !apps().length || unsourced(name, message)),
    appWhy,
    holdBack: (name, input, beside) => {
      if (
        !(anyApp.length || anyGuest.length) ||
        apps().length ||
        !beside.some(one => READS_MESSAGES.has(one))
      )
        return
      const parsed = gated.get(name)?.tool.schema.safeParse(input)
      return parsed?.success && !anyway(name, parsed.data) ? HELD_BACK : undefined
    },
  }
}

export async function rememberAlways(ctx: RequestCtx, { own, ...its }: AlwaysTool): Promise<void> {
  if (own) return alwaysAllowOwnTool(ctx, own)
  const { db, tenantId, userId } = ctx
  await db
    .insert(t)
    .values({ tenantId, userId, ...its })
    .onConflictDoNothing()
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
