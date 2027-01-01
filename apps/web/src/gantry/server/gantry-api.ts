/**
 * What Echo reads of Gantry's answers (its `docs/app/mcp.md`): only the fields it uses. One that is missing or that
 * says something new counts as not said, so a later Gantry never breaks a message, and nothing is offered that was not
 * understood.
 */
import {
  GANTRY_DECISIONS,
  type GantryCost,
  type GantryIssue,
  type GantryRepository,
  type GantryStop,
  type GantryTask,
  gantryQuestionSchema,
} from '@rocketflare/shared/gantry/index'
import { z } from 'zod'

const words = z.string().nullable().catch(null)
const amount = z.number().nullable().catch(null)
const yes = z.boolean().catch(false)
const link = z
  .url({ protocol: /^https?$/ })
  .nullable()
  .catch(null)
/** One inside another: absent, or not one, is none. */
const linked = z.object({ url: link }).nullable().catch(null)

const startingSchema = z
  .object({
    aboutUsd: z.object({ easy: amount, hard: amount }),
    difficulty: z.enum(['easy', 'hard']).nullable().catch(null),
    asksBeforeUsd: amount,
  })
  .nullable()
  .catch(null)

const costOf = (starting: z.infer<typeof startingSchema>): GantryCost | null =>
  starting && {
    ...starting.aboutUsd,
    difficulty: starting.difficulty,
    asksBefore: starting.asksBeforeUsd,
  }

// -------------------------------------------------------------------- Tasks

const stopSchema = z.object({
  id: z.string(),
  title: z.string().catch(''),
  /** Null when it is read in Gantry only. */
  detail: words,
  /** Null when one of them was not understood: then none can be answered here. */
  questions: z.array(gantryQuestionSchema).nullable().catch(null),
  canAnswer: yes,
  decisions: z.array(z.string()).catch([]),
  whyNot: words,
})

/** The stop for more money, told by its title, says by how much in its last words. Gantry has no field for either. */
const MONEY_TITLE = 'The spending limit is reached'
const MORE_MONEY = /^Approve for (\$\d+(?:\.\d\d)?) more\b/m

function stopOf(stop: z.infer<typeof stopSchema>): GantryStop {
  const { id, title, detail, questions, canAnswer, whyNot } = stop
  const decisions = GANTRY_DECISIONS.filter(one => canAnswer && stop.decisions.includes(one))
  const understood = questions !== null && (!canAnswer || decisions.some(one => one !== 'end'))
  const inGantry = detail === null || !understood
  const spendsMore = title.trim() === MONEY_TITLE
  return {
    ...{ id, title, detail, whyNot, inGantry },
    questions: questions ?? [],
    decisions: inGantry ? [] : decisions,
    spendsMore,
    moreMoney: (spendsMore && MORE_MONEY.exec(detail ?? '')?.[1]) || null,
  }
}

const STATES: Record<string, GantryTask['state']> = {
  starting: 'working',
  working: 'working',
  // Without a question it goes on, or waits for a label on GitHub.
  parked: 'working',
  ci: 'working',
  done: 'done',
  failed: 'ended',
  stopped: 'ended',
}

export const taskSchema = z
  .object({
    title: z.string(),
    repository: z.string().catch(''),
    state: z.string().catch(''),
    stateText: z.string().catch(''),
    step: words,
    costUsd: amount,
    problem: words,
    pullRequestUrl: link,
    /** One that is there and was not understood is still a question. */
    stop: stopSchema.nullable().optional().catch(undefined),
    canSendNote: yes,
    canEnd: yes,
    canStartAgain: yes,
    startingAgain: startingSchema,
  })
  .transform((task): Omit<GantryTask, 'url'> => {
    const { title, repository, stateText, step, costUsd, problem, pullRequestUrl, stop } = task
    return {
      kind: 'task',
      ...{ title, repository, stateText, step, costUsd, problem, pullRequestUrl },
      state: stop ? 'waiting' : stop === undefined ? 'other' : (STATES[task.state] ?? 'other'),
      stop: stop ? stopOf(stop) : null,
      canNote: task.canSendNote,
      canEnd: task.canEnd,
      canStartAgain: task.canStartAgain,
      cost: costOf(task.startingAgain),
    }
  })

/** Who gave the last answer, for somebody who came second. */
export const answeredSchema = z
  .object({ answered: z.array(z.object({ by: words })) })
  .transform(({ answered }) => answered.at(-1)?.by ?? null)
  .catch(null)

// ------------------------------------------------------------------- Issues

export const issueSchema = z
  .object({
    number: z.number(),
    title: z.string(),
    repository: z.string().catch(''),
    open: z.boolean().catch(true),
    category: words,
    difficulty: words,
    security: yes,
    triaging: yes,
    reason: words,
    task: linked,
    work: z.enum(['fix', 'feature']).nullable().catch(null),
    canStartWork: yes,
    canTriage: yes,
    starting: startingSchema,
  })
  .transform(
    ({ task, work, canStartWork, starting, ...issue }): Omit<GantryIssue, 'url'> => ({
      kind: 'issue',
      ...issue,
      taskUrl: task?.url ?? null,
      work: canStartWork ? work : null,
      cost: costOf(starting),
    })
  )

// ------------------------------------------------------------- Repositories

export const repositorySchema = z
  .object({
    name: z.string(),
    appName: words,
    version: words,
    newestVersion: words,
    behind: amount,
    problem: words,
    upgrade: linked,
    canUpgrade: yes,
    versions: z.array(z.string()).catch([]),
    starting: startingSchema,
  })
  .transform(
    ({
      name,
      appName,
      upgrade,
      canUpgrade,
      versions,
      starting,
      ...said
    }): Omit<GantryRepository, 'url'> => ({
      kind: 'repository',
      ...said,
      title: appName ?? name,
      repository: name,
      taskUrl: upgrade?.url ?? null,
      upgradeTo: (canUpgrade && versions[0]) || null,
      cost: costOf(starting),
    })
  )

// ----------------------------------------------------------------- Changing

/** What a changing tool answers, where it began a task. */
export const begunSchema = z
  .object({ task: linked })
  .transform(({ task }) => task?.url ?? null)
  .catch(null)

/** What Gantry says when it refuses: `error` is its code. */
export const refusalSchema = z.object({ error: z.string(), message: z.string().catch('') })
