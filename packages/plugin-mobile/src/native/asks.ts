/** What an agent asked, and the answer to send back, for the approval screen. */
import {
  type AgentInterruptSpec,
  type AgentRunInterrupt,
  agentRunInterruptSchema,
  type FormField,
  interruptPayloadSchema,
  type ResolveInterruptRequest,
} from '@rocketflare/kit-contracts/ai/interrupts'
import { z } from 'zod'

const runSchema = z.object({ interrupts: z.array(z.unknown()) })
const idSchema = z.object({ id: z.string() })

export type AskState =
  | { state: 'ask'; ask: AgentRunInterrupt }
  /** A kind this build does not know: the web page draws it. */
  | { state: 'unknown' }
  | { state: 'gone' }

/** One ask of a run. Each row is read on its own, so a newer kind beside it breaks nothing. */
export function readAsk(run: unknown, id: string): AskState {
  const parsed = runSchema.safeParse(run)
  if (!parsed.success) return { state: 'unknown' }
  const row = parsed.data.interrupts.find(i => idSchema.safeParse(i).data?.id === id)
  if (!row) return { state: 'gone' }
  const ask = agentRunInterruptSchema.safeParse(row)
  return ask.success ? { state: 'ask', ask: ask.data } : { state: 'unknown' }
}

export interface AskDraft {
  note: string
  /** `choice`: an option's value, or null while `other` is being written. */
  choice: string | null
  other: string
  /** `input` */
  text: string
  /** `form`: numbers as typed. */
  values: Record<string, string | boolean>
}

export function emptyDraft(spec: AgentInterruptSpec): AskDraft {
  const fields = spec.kind === 'form' ? spec.fields : []
  return {
    note: '',
    choice: null,
    other: '',
    text: '',
    values: Object.fromEntries(fields.map(f => [f.name, f.type === 'boolean' ? false : ''])),
  }
}

export type AskAnswer =
  | { ok: true; body: ResolveInterruptRequest }
  | { ok: false; errors: Record<string, string> }

const noted = (draft: AskDraft) => (draft.note.trim() ? { note: draft.note.trim() } : {})

export const declineAnswer = (draft: AskDraft): ResolveInterruptRequest => ({
  status: 'cancelled',
  payload: noted(draft),
})

/** The draft as the route takes it, checked by the schema the route checks it with. */
export function buildAnswer(spec: AgentInterruptSpec, draft: AskDraft): AskAnswer {
  const payload = { ...noted(draft), ...answerOf(spec, draft) }
  const parsed = interruptPayloadSchema(spec).safeParse(payload)
  if (parsed.success) return { ok: true, body: { status: 'resolved', payload } }
  const errors: Record<string, string> = {}
  for (const issue of parsed.error.issues) {
    const path = issue.path[0] === 'values' ? issue.path.slice(1) : issue.path
    const key = String(path[0] ?? 'form')
    errors[key] ??= wordsFor(spec, draft, key, issue.message)
  }
  return { ok: false, errors }
}

function answerOf(spec: AgentInterruptSpec, draft: AskDraft): Record<string, unknown> {
  switch (spec.kind) {
    case 'approval':
      return {}
    case 'choice':
      return { value: draft.choice ?? draft.other.trim() }
    case 'input':
      return { text: draft.text }
    case 'form':
      return {
        values: Object.fromEntries(
          spec.fields
            .map(field => [field.name, fieldValue(field, draft.values[field.name])] as const)
            .filter(([, value]) => value !== undefined)
        ),
      }
  }
}

/** A field left empty is left out, so an optional one passes and a required one is named. */
function fieldValue(field: FormField, value: string | boolean | undefined): unknown {
  if (typeof value !== 'string') return value
  if (value.trim() === '') return undefined
  return field.type === 'number' ? Number(value) : value
}

function wordsFor(spec: AgentInterruptSpec, draft: AskDraft, key: string, message: string) {
  if (spec.kind === 'choice' && key === 'value') return 'Choose one.'
  if (spec.kind === 'input' && key === 'text' && !draft.text.trim()) return 'Write an answer.'
  const field = spec.kind === 'form' ? spec.fields.find(f => f.name === key) : undefined
  const value = field && draft.values[field.name]
  if (field && typeof value === 'string') {
    if (!value.trim()) return field.type === 'select' ? 'Choose one.' : 'This is needed.'
    if (field.type === 'number') {
      if (Number.isNaN(Number(value))) return 'Enter a number.'
      const { min, max } = field
      if (min !== undefined && max !== undefined) return `Enter a number from ${min} to ${max}.`
      return max === undefined ? `Enter ${min} or more.` : `Enter ${max} or less.`
    }
  }
  return message
}

/** A tool's input as lines to read. Nothing is cut: this is what the person approves. */
export function describeInput(input: unknown): { label: string; value: string }[] {
  const words = (value: unknown) =>
    typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? 'none')
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return [{ label: 'Input', value: words(input) }]
  }
  return Object.entries(input).map(([label, value]) => ({ label, value: words(value) }))
}
