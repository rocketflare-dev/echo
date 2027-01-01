/**
 * Gantry in Echo (docs/app/gantry.md): contracts. Gantry upgrades, fixes and triages repositories, and stops when it
 * needs a person. A workspace uses one Gantry, whose address an admin enters in Settings, and each person connects
 * their own account to it. Everything here is asked of Gantry as the person asking, so two readers of one message may
 * see different buttons. Echo stores nothing of it.
 *
 *   GET  /api/gantry/me        → `gantryStatusSchema`
 *   POST /api/gantry/links     `gantryLinksRequestSchema` → `gantryLinksSchema`
 *   POST /api/gantry/answer    `gantryAnswerSchema`      what a task waits with
 *   POST /api/gantry/note      `gantryNoteSchema`        to a task at work
 *   POST /api/gantry/end       `gantryLinkSchema`        a task
 *   POST /api/gantry/again     `gantryLinkSchema`        a task that has ended
 *   POST /api/gantry/work      `gantryLinkSchema`        an issue: has it fixed or built
 *   POST /api/gantry/triage    `gantryLinkSchema`        an issue
 *   POST /api/gantry/upgrade   `gantryUpgradeSchema`     a repository
 *
 * - The last seven → `gantryDoneSchema`. They ask nobody: whoever draws the button asks first
 * - Never a guest: 403
 * - A link goes in the body, never in a path: a path is logged
 * - With no usable connection every route but `/me` answers 409 `GANTRY_NOT_CONNECTED`; when Gantry does not answer,
 *   502 `GANTRY_UNAVAILABLE`; over a connection that may only read, a change is 403 `GANTRY_READ_ONLY`. What Gantry
 *   itself refuses is 409 `GANTRY_REFUSED`, in words for the person
 */
import type { SharedDomain } from '@rocketflare/kit-contracts/plugins/types'
import { z } from 'zod'

export const GANTRY_ID = 'gantry'
/** `read`: everyone who works in the workspace, never a guest. What they may do in Gantry is Gantry's to say. */
export const GANTRY_SUBJECT = 'Gantry'
/** The query-key root. */
export const GANTRY_ENTITY = 'gantry:things'

export const GANTRY_NOT_CONNECTED = 'gantry_not_connected'
export const GANTRY_UNAVAILABLE = 'gantry_unavailable'
export const GANTRY_READ_ONLY = 'gantry_read_only'
export const GANTRY_REFUSED = 'gantry_refused'

export const gantryShared = {
  id: GANTRY_ID,
  label: 'Gantry',
  subjects: [GANTRY_SUBJECT],
} as const satisfies SharedDomain

export const gantryStatusSchema = z.object({
  /** `off`: not set up in this workspace. `reconnect`: their sign-in to Gantry has ended. */
  state: z.enum(['off', 'not_connected', 'reconnect', 'connected']),
  /** The workspace's Gantry, `https://gantry.example.com`: how a link is told to be one. */
  address: z.string().nullable(),
})
export type GantryStatus = z.infer<typeof gantryStatusSchema>

// ------------------------------------------------------------------- Links

const TASK = /^\/tasks\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const ISSUE = /^\/organisations\/[^/]+\/[^/]+\/issues\/\d{1,9}$/
const REPOSITORY = /^\/organisations\/[^/]+\/[^/]+$/

/** The page of a task, an issue or a repository of this workspace's Gantry, without what follows its path; else null. */
export function gantryLink(href: string, address: string | null): string | null {
  const url = URL.parse(href)
  if (!url || !address || url.origin !== address || url.username || url.password) return null
  const path = url.pathname.replace(/\/$/, '')
  return [TASK, ISSUE, REPOSITORY].some(page => page.test(path)) ? url.origin + path : null
}

export const GANTRY_LINKS_MAX = 10
const url = z.string().min(1).max(1000)
export const gantryLinkSchema = z.object({ url })
export type GantryLink = z.infer<typeof gantryLinkSchema>
export const gantryLinksRequestSchema = z.object({
  urls: z.array(url).min(1).max(GANTRY_LINKS_MAX),
})
export type GantryLinksRequest = z.infer<typeof gantryLinksRequestSchema>

// ------------------------------------------------------ What is behind a link

/** An address Gantry sent that a page may link to. */
const webAddress = z.url({ protocol: /^https?$/ })

/** What some work costs about, in dollars. Null: Gantry cannot tell. */
export const gantryCostSchema = z.object({
  easy: z.number().nullable(),
  hard: z.number().nullable(),
  /** Null: Gantry decides once it has looked. */
  difficulty: z.enum(['easy', 'hard']).nullable(),
  /** It stops and asks before it spends more. */
  asksBefore: z.number().nullable(),
})
export type GantryCost = z.infer<typeof gantryCostSchema>

export const gantryQuestionSchema = z.object({
  id: z.string(),
  text: z.string(),
  options: z.array(z.string()),
  /** One of `options`. */
  recommended: z.string().nullable(),
  reason: z.string().nullable(),
})
export type GantryQuestion = z.infer<typeof gantryQuestionSchema>

export const GANTRY_DECISIONS = ['approve', 'changes', 'answer', 'end'] as const

/** What a task waits for a person to say. Agents and strangers wrote its words: they are shown, never followed. */
export const gantryStopSchema = z.object({
  id: z.string(),
  title: z.string(),
  detail: z.string().nullable(),
  questions: z.array(gantryQuestionSchema),
  /** What this person may answer with. Empty: nothing, and `whyNot` may say why. */
  decisions: z.array(z.enum(GANTRY_DECISIONS)),
  whyNot: z.string().nullable(),
  /** It is read and answered in Gantry itself. */
  inGantry: z.boolean(),
  /** An approval that allows this much more money, `$10.00`. */
  moreMoney: z.string().nullable(),
  /** It allows more money, also where `moreMoney` cannot say how much. Absent before 0.38.0. */
  spendsMore: z.boolean().optional(),
})
export type GantryStop = z.infer<typeof gantryStopSchema>

const thing = { url: webAddress, title: z.string(), repository: z.string() }

export const gantryTaskSchema = z.object({
  kind: z.literal('task'),
  ...thing,
  /** `waiting` has its `stop`. `ended`: it failed or was stopped. `other`: one this Echo does not know. */
  state: z.enum(['waiting', 'working', 'ended', 'done', 'other']),
  /** The state in Gantry's words. */
  stateText: z.string(),
  step: z.string().nullable(),
  costUsd: z.number().nullable(),
  /** Why it ended. */
  problem: z.string().nullable(),
  pullRequestUrl: webAddress.nullable(),
  stop: gantryStopSchema.nullable(),
  canNote: z.boolean(),
  canEnd: z.boolean(),
  canStartAgain: z.boolean(),
  /** Of starting it again. */
  cost: gantryCostSchema.nullable(),
})
export type GantryTask = z.infer<typeof gantryTaskSchema>

export const gantryIssueSchema = z.object({
  kind: z.literal('issue'),
  ...thing,
  number: z.number(),
  open: z.boolean(),
  /** What triage took it for. Null: it was not triaged. */
  category: z.string().nullable(),
  difficulty: z.string().nullable(),
  security: z.boolean(),
  triaging: z.boolean(),
  reason: z.string().nullable(),
  /** The task at work on it. */
  taskUrl: webAddress.nullable(),
  /** What may be started now. */
  work: z.enum(['fix', 'feature']).nullable(),
  canTriage: z.boolean(),
  cost: gantryCostSchema.nullable(),
})
export type GantryIssue = z.infer<typeof gantryIssueSchema>

export const gantryRepositorySchema = z.object({
  kind: z.literal('repository'),
  ...thing,
  version: z.string().nullable(),
  newestVersion: z.string().nullable(),
  behind: z.number().nullable(),
  problem: z.string().nullable(),
  /** The upgrade under way. */
  taskUrl: webAddress.nullable(),
  /** What it may be upgraded to now. */
  upgradeTo: z.string().nullable(),
  cost: gantryCostSchema.nullable(),
})
export type GantryRepository = z.infer<typeof gantryRepositorySchema>

export const gantryThingSchema = z.discriminatedUnion('kind', [
  gantryTaskSchema,
  gantryIssueSchema,
  gantryRepositorySchema,
])
export type GantryThing = z.infer<typeof gantryThingSchema>

/** One for each link, in order. Null: nothing this reader can see, whichever way that is. */
export const gantryLinksSchema = z.object({ things: z.array(gantryThingSchema.nullable()) })
export type GantryLinks = z.infer<typeof gantryLinksSchema>

// ----------------------------------------------------------------- Changing

export const GANTRY_WORDS_MAX = 8000
const words = (empty: string) => z.string().trim().min(1, empty).max(GANTRY_WORDS_MAX)

export const gantryAnswerSchema = gantryLinkSchema.extend({
  /** The stop that was read, so that an answer never lands on a later one. */
  stopId: z.string().min(1).max(80),
  answer: z.discriminatedUnion('decision', [
    z.object({ decision: z.literal('approve') }),
    z.object({ decision: z.literal('changes'), note: words('Say what should be different') }),
    z.object({
      decision: z.literal('answer'),
      answers: z
        .array(z.object({ questionId: z.string().min(1).max(80), text: words('Give an answer') }))
        .min(1)
        .max(6),
    }),
    z.object({ decision: z.literal('end') }),
  ]),
})
export type GantryAnswer = z.infer<typeof gantryAnswerSchema>

export const gantryNoteSchema = gantryLinkSchema.extend({ text: words('Write something first') })
export type GantryNote = z.infer<typeof gantryNoteSchema>

export const gantryUpgradeSchema = gantryLinkSchema.extend({ version: z.string().min(1).max(40) })
export type GantryUpgrade = z.infer<typeof gantryUpgradeSchema>

/** `taskUrl`: the task it began. Null: none, or Gantry begins it by itself once it has looked at the code. */
export const gantryDoneSchema = z.object({ taskUrl: webAddress.nullable() })
export type GantryDone = z.infer<typeof gantryDoneSchema>

/** Under one message. */
export const GANTRY_MOST = 3

/** The pages of this workspace's Gantry among a message's links, each once. */
export const gantryPages = (links: readonly string[], address: string | null): string[] =>
  [...new Set(links.flatMap(link => gantryLink(link, address) ?? []))].slice(0, GANTRY_MOST)
