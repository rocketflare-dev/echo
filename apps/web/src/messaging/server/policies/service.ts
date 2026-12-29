/**
 * A person's agreement, in one workspace, to the terms and to what they write being sent to the AI
 * company that reads it here (`@rocketflare/shared/policies`). Sending a message does not ask.
 */
import { type AiDestination, aiDestinations } from '@rocketflare/kit-sdk/ai'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { EARLIER_ANSWER_PROMPT } from '@rocketflare/shared/answered-before/index'
import { ECHO_PROMPT } from '@rocketflare/shared/at-echo/index'
import {
  type Agree,
  type Agreement,
  type AgreementSetting,
  type Policies,
  policiesConfigShape,
  type SetAgreementSetting,
} from '@rocketflare/shared/policies/index'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { messagingAgreementSettings, messagingAgreements } from '../../db/schema'
import { checkedBeside, requireOwnerOrAdmin, requireWorkspaceMember } from '../access'

const settings = z.object(policiesConfigShape)

/** The company as people know it. An endpoint of the workspace's own choosing is named by its host. */
function companyOf({ provider, baseUrl }: AiDestination): string {
  if ((provider === 'openai_compatible' || provider === 'anthropic_compatible') && baseUrl) {
    return new URL(baseUrl).hostname
  }
  if (provider === 'anthropic') return 'Anthropic'
  if (provider === 'openai') return 'OpenAI'
  if (provider === 'typesafe') return 'TypeSafe'
  return 'Cloudflare'
}

/** Whoever answers as Echo, whoever words its earlier answers, then whoever indexes, then whoever reads for Home, when that is someone else. */
async function aiCompanyOf(ctx: RequestCtx): Promise<string> {
  const [{ chat, embeddings }, { chat: words }, scorer, { clefIsThere }] = await Promise.all([
    aiDestinations(ctx, ctx.tenantId, ECHO_PROMPT),
    aiDestinations(ctx, ctx.tenantId, EARLIER_ANSWER_PROMPT),
    import('@rocketflare/kit-ai/decisions/workspace').then(kit =>
      kit.decisionModelOf({ ...ctx, tenantId: ctx.tenantId })
    ),
    import('@rocketflare/kit-ai/decisions/clef-only'),
  ])
  const names = [chat, words, embeddings].flatMap(to => (to ? [companyOf(to)] : []))
  if (scorer) names.push(companyOf({ provider: scorer.provider, baseUrl: null }))
  // What Echo notices (`../noticing/`) is read by Cloudflare's own model, whoever answers here.
  if (clefIsThere(ctx)) names.push('Cloudflare')
  // With no model at all nothing is sent; Cloudflare runs the server's own, so it is the one named.
  return [...new Set(names)].join(' and ') || 'Cloudflare'
}

async function ownOf(ctx: RequestCtx) {
  const [row] = await ctx.db
    .select({
      asks: messagingAgreementSettings.asks,
      privacyUrl: messagingAgreementSettings.privacyUrl,
      termsUrl: messagingAgreementSettings.termsUrl,
      termsVersion: messagingAgreementSettings.termsVersion,
    })
    .from(messagingAgreementSettings)
    .where(eq(messagingAgreementSettings.tenantId, ctx.tenantId))
  return row ?? { asks: true, privacyUrl: null, termsUrl: null, termsVersion: '' }
}

/** What the workspace's people are asked to agree to now, and whether they are. */
async function asked(ctx: RequestCtx) {
  const read = settings.parse(ctx.config)
  const [own, aiCompany] = await Promise.all([ownOf(ctx), aiCompanyOf(ctx)])
  const policies: Policies = {
    privacyUrl: own.privacyUrl ?? read.PRIVACY_POLICY_URL ?? null,
    termsUrl: own.termsUrl ?? read.TERMS_URL ?? null,
    deleteAccountUrl: read.DELETE_ACCOUNT_URL ?? null,
  }
  // The deployment's own terms keep the deployment's date, so changing that asks here too.
  const isTheirs = !own.termsUrl || own.termsUrl === read.TERMS_URL
  const termsVersion = isTheirs ? read.TERMS_VERSION : own.termsVersion
  return {
    asks: own.asks && policies.termsUrl !== null,
    now: { policies, termsVersion, aiCompany },
  }
}

const WHOSE = 'Only this workspace’s owners and admins can change this'

function settingOf(
  ctx: RequestCtx,
  { asks, privacyUrl, termsUrl }: Omit<AgreementSetting, 'defaults'>
): AgreementSetting {
  const read = settings.parse(ctx.config)
  const defaults = {
    privacyUrl: read.PRIVACY_POLICY_URL ?? null,
    termsUrl: read.TERMS_URL ?? null,
  }
  return { asks: asks && (termsUrl ?? defaults.termsUrl) !== null, privacyUrl, termsUrl, defaults }
}

export async function getAgreementSetting(ctx: RequestCtx): Promise<AgreementSetting> {
  await requireOwnerOrAdmin(ctx, WHOSE)
  return settingOf(ctx, await ownOf(ctx))
}

export async function setAgreementSetting(
  ctx: RequestCtx,
  change: SetAgreementSetting
): Promise<AgreementSetting> {
  await requireOwnerOrAdmin(ctx, WHOSE)
  const held = await ownOf(ctx)
  const next = {
    asks: change.asks ?? held.asks,
    privacyUrl: change.privacyUrl === undefined ? held.privacyUrl : change.privacyUrl,
    termsUrl: change.termsUrl === undefined ? held.termsUrl : change.termsUrl,
  }
  const saved = settingOf(ctx, next)
  if (change.asks && !saved.asks) ctx.conflict('Add a link to the terms first', 'terms_needed')
  const termsVersion =
    next.termsUrl === held.termsUrl ? held.termsVersion : new Date().toISOString()
  const row = { ...next, termsVersion }
  await ctx.db
    .insert(messagingAgreementSettings)
    .values({ tenantId: ctx.tenantId, ...row })
    .onConflictDoUpdate({ target: messagingAgreementSettings.tenantId, set: row })
  return saved
}

export async function agreement(ctx: RequestCtx): Promise<Agreement> {
  const [, { asks, now }] = await checkedBeside(requireWorkspaceMember(ctx), asked(ctx))
  if (!asks) return { ...now, needed: false, agreedBefore: false }
  const agreed = await ctx.db
    .select({
      termsVersion: messagingAgreements.termsVersion,
      aiCompany: messagingAgreements.aiCompany,
    })
    .from(messagingAgreements)
    .where(
      and(
        eq(messagingAgreements.tenantId, ctx.tenantId),
        eq(messagingAgreements.userId, ctx.userId)
      )
    )
  const current = agreed.some(
    to => to.termsVersion === now.termsVersion && to.aiCompany === now.aiCompany
  )
  return { ...now, needed: !current, agreedBefore: agreed.length > 0 }
}

export async function agree(ctx: RequestCtx, shown: Agree): Promise<Agreement> {
  await requireWorkspaceMember(ctx)
  const { now } = await asked(ctx)
  if (shown.termsVersion !== now.termsVersion || shown.aiCompany !== now.aiCompany) {
    ctx.conflict('What you are asked to agree to has changed', 'agreement_changed')
  }
  await ctx.db
    .insert(messagingAgreements)
    .values({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      termsVersion: now.termsVersion,
      aiCompany: now.aiCompany,
    })
    .onConflictDoNothing()
  return { ...now, needed: false, agreedBefore: true }
}
