/** Somebody else's Echo run on screen, for an owner or admin: what it did and cost, and nothing to press. */
import { renderWithProviders } from '@rocketflare/kit-testkit/integration'
import type { AgentRunWithEvents } from '@rocketflare/shared/ai/agents'
import { screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { RunOutline } from '@/ui/pages/agents/run/RunOutline'

const at = new Date('2026-12-29T09:00:00Z')
const event = (seq: number, type: string, data: object) => ({
  id: `e${seq}`,
  runId: 'r',
  seq,
  type,
  at,
  data,
})
const run = {
  id: 'r',
  outline: true,
  status: 'succeeded',
  createdAt: at,
  startedAt: at,
  finishedAt: new Date(at.getTime() + 4200),
  requestedBy: { id: 'u', name: 'Ann Ames' },
  usage: { calls: 1, inputTokens: 9000, outputTokens: 120, costMicrocents: 1_260_000 },
  events: [
    event(1, 'tool.start', { name: 'glm', kind: 'model', toolCallId: 'm' }),
    event(2, 'tool.end', {
      name: 'glm',
      kind: 'model',
      toolCallId: 'm',
      isError: false,
      result: { usage: { inputTokens: 9000, outputTokens: 120 } },
    }),
    event(3, 'tool.start', {
      name: 'load_tools',
      toolCallId: 'l',
      input: { names: ['cal_free', 'cal_make'] },
    }),
    event(4, 'tool.end', { name: 'load_tools', toolCallId: 'l', isError: false }),
    event(5, 'tool.start', { name: 'cal_free', toolCallId: 'c' }),
    event(6, 'tool.end', { name: 'cal_free', toolCallId: 'c', isError: true }),
  ],
} as unknown as AgentRunWithEvents

it('says who asked, the model, the cost, the tools that failed and those never used', () => {
  renderWithProviders(<RunOutline run={run} />)
  expect(screen.getByText(/private to the person who asked/)).toBeInTheDocument()
  for (const words of ['Ann Ames', 'glm', '$0.0126', /1 · 1 failed/, 'Loaded, not used'])
    expect(screen.getByText(words)).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
})
