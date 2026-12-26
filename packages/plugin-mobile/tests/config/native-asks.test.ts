import type { AgentInterruptSpec } from '@rocketflare/kit-contracts/ai/interrupts'
import { describe, expect, it } from 'vitest'
import {
  type AskDraft,
  buildAnswer,
  declineAnswer,
  describeInput,
  emptyDraft,
  readAsk,
} from '../../src/native/asks'
import { ago, notificationTarget } from '../../src/native/inbox'

const id = '6f1c1c0e-6a55-4d0c-9a0c-1f1f1f1f1f1f'
const other = '7f1c1c0e-6a55-4d0c-9a0c-1f1f1f1f1f1f'

const approval: AgentInterruptSpec = { kind: 'approval', message: 'Send it?' }
const choice: AgentInterruptSpec = {
  kind: 'choice',
  message: 'Which?',
  options: [{ value: 'a', label: 'A' }],
  allowOther: false,
}
const input: AgentInterruptSpec = {
  kind: 'input',
  message: 'What?',
  multiline: false,
  maxLength: 5,
}
const form: AgentInterruptSpec = {
  kind: 'form',
  message: 'Fill in',
  fields: [
    { name: 'title', label: 'Title', type: 'text', required: true },
    { name: 'amount', label: 'Amount', type: 'number', required: false, max: 10 },
    {
      name: 'size',
      label: 'Size',
      type: 'select',
      required: true,
      options: [{ value: 's', label: 'S' }],
    },
    { name: 'gift', label: 'Gift', type: 'boolean', required: true },
  ],
}

const answer = (spec: AgentInterruptSpec, part: Partial<AskDraft> = {}) =>
  buildAnswer(spec, { ...emptyDraft(spec), ...part })
const sent = (payload: object) => ({ ok: true, body: { status: 'resolved', payload } })

describe('an answer', () => {
  it('fits each kind', () => {
    expect(answer(approval)).toEqual(sent({}))
    expect(answer(approval, { note: ' ok ' })).toEqual(sent({ note: 'ok' }))
    expect(answer(choice, { choice: 'a' })).toEqual(sent({ value: 'a' }))
    expect(answer({ ...choice, allowOther: true }, { other: ' mine ' })).toEqual(
      sent({ value: 'mine' })
    )
    expect(answer(input, { text: 'yes' })).toEqual(sent({ text: 'yes' }))
    expect(answer(form, { values: { title: 'T', amount: '4.5', size: 's', gift: false } })).toEqual(
      sent({ values: { title: 'T', amount: 4.5, size: 's', gift: false } })
    )
  })

  it('leaves out an optional field nobody filled', () => {
    expect(answer(form, { values: { title: 'T', amount: ' ', size: 's', gift: true } })).toEqual(
      sent({ values: { title: 'T', size: 's', gift: true } })
    )
  })

  it('says what is wrong beside the field', () => {
    expect(answer(choice)).toEqual({ ok: false, errors: { value: 'Choose one.' } })
    expect(answer(choice, { other: 'not offered' }).ok).toBe(false)
    expect(answer(input)).toEqual({ ok: false, errors: { text: 'Write an answer.' } })
    expect(answer(input, { text: 'too long' }).ok).toBe(false)
    expect(answer(form, { values: { title: '', amount: 'x', size: '', gift: false } })).toEqual({
      ok: false,
      errors: { title: 'This is needed.', amount: 'Enter a number.', size: 'Choose one.' },
    })
    const high = answer(form, { values: { title: 'T', amount: '11', size: 's', gift: false } })
    expect(high).toEqual({ ok: false, errors: { amount: 'Enter 10 or less.' } })
  })

  it('declines with nothing but the note', () => {
    expect(declineAnswer({ ...emptyDraft(form), note: 'no' })).toEqual({
      status: 'cancelled',
      payload: { note: 'no' },
    })
  })
})

describe('readAsk', () => {
  const at = '2026-12-25T10:00:00.000Z'
  const row = {
    id,
    tenantId: id,
    runId: id,
    key: 'k',
    kind: 'approval',
    reason: 'confirmation',
    message: null,
    toolCallId: null,
    responseSchema: null,
    spec: approval,
    status: 'pending',
    payload: null,
    expiresAt: null,
    resolvedAt: null,
    resolvedByUserId: null,
    createdAt: at,
    updatedAt: at,
  }
  const newer = { ...row, id: other, kind: 'signature', spec: { kind: 'signature' } }

  it('finds the ask, beside one of a kind it does not know', () => {
    const run = { interrupts: [newer, row] }
    expect(readAsk(run, id)).toMatchObject({ state: 'ask', ask: { id, status: 'pending' } })
    expect(readAsk(run, other)).toEqual({ state: 'unknown' })
    expect(readAsk({ interrupts: [] }, id)).toEqual({ state: 'gone' })
    expect(readAsk({}, id)).toEqual({ state: 'unknown' })
  })
})

describe('describeInput', () => {
  it('shows every value whole', () => {
    const long = 'x'.repeat(5000)
    expect(describeInput({ to: 'a@b.test', body: long, cc: ['c'] })).toEqual([
      { label: 'to', value: 'a@b.test' },
      { label: 'body', value: long },
      { label: 'cc', value: '[\n  "c"\n]' },
    ])
    expect(describeInput('plain')).toEqual([{ label: 'Input', value: 'plain' }])
  })
})

describe('the inbox', () => {
  const type = 'agent_run_awaiting_input'

  it('opens a decision, its run, or a unit’s own page', () => {
    expect(notificationTarget({ type, data: { runId: id, interruptId: other } })).toEqual({
      to: 'decision',
      runId: id,
      interruptId: other,
    })
    expect(notificationTarget({ type, data: { runId: id } })).toEqual({
      to: 'web',
      path: `/agents/runs/${id}`,
    })
    const links = { 'sales.won': (d: Record<string, unknown>) => `/sales/${d.id}` }
    expect(notificationTarget({ type: 'sales.won', data: { id: 7 } }, links)).toEqual({
      to: 'web',
      path: '/sales/7',
    })
  })

  it('leads nowhere when the data is not a link in this app', () => {
    expect(notificationTarget({ type, data: { runId: '../x' } })).toBeNull()
    expect(notificationTarget({ type: 'other', data: {} })).toBeNull()
    expect(notificationTarget({ type: 'x', data: {} }, { x: () => '//evil.test' })).toBeNull()
  })

  it('tells the time briefly', () => {
    const now = new Date('2026-12-25T10:00:00Z')
    const before = (minutes: number) => ago(new Date(now.getTime() - minutes * 60_000), now)
    expect([0, 5, 180, 2880].map(before)).toEqual(['now', '5 min', '3 h', '2 d'])
  })
})
