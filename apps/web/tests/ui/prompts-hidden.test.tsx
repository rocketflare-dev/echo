/** Settings → Prompts and Agent models leave out what Echo never uses (`hidden-prompts.ts`). */

import {
  makeSession,
  makeTenant,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AgentModels from '@/ui/pages/settings/AgentModels'
import Prompts from '@/ui/pages/settings/Prompts'

afterEach(() => vi.unstubAllGlobals())

const HIDDEN = [
  'agent-decide',
  'knowledge-extract',
  'knowledge-context',
  'knowledge-decide',
  'evals-judge',
]
const session = () => {
  const tenant = makeTenant({ role: 'owner' })
  return makeSession({ tenant, tenants: [tenant] })
}

const prompt = (key: string, overridden = false) => ({
  definition: { key, title: `The ${key}`, description: 'x', variables: [], defaultText: 'x' },
  override: overridden
    ? {
        tenantId: '33333333-3333-4333-8333-333333333333',
        key,
        text: 'y',
        updatedByUserId: null,
        updatedAt: '2026-01-01T00:00:00.000Z',
      }
    : null,
  isOverridden: overridden,
  effectiveText: overridden ? 'y' : 'x',
})

const model = (promptKey: string, assigned = false) => ({
  promptKey,
  title: `The ${promptKey}`,
  assignment: assigned
    ? { promptKey, aiConfigId: null, model: 'm', updatedAt: '2026-01-01T00:00:00.000Z' }
    : null,
  effective: { source: assigned ? 'assignment' : 'platform', model: 'm' },
})

/** Every hidden key, one that is new to the list, and `evals-judge` set when `set`. */
function stub(set: boolean) {
  const keys = [...HIDDEN, 'brand-new']
  const changed = (key: string) => set && key === 'evals-judge'
  stubFetch({
    '/api/ai/prompts': { items: keys.map(k => prompt(k, changed(k))) },
    '/api/ai/agent-models': { items: keys.map(k => model(k, changed(k))) },
    '/api/ai/config': { items: [] },
  })
}

describe.each([
  ['Prompts', Prompts],
  ['Agent models', AgentModels],
])('%s', (_name, Page) => {
  it('R3 the keys Echo never uses are not shown, and a new one is', async () => {
    stub(false)
    renderWithProviders(<Page />, { session: session() })
    expect(await screen.findByText('brand-new')).toBeInTheDocument()
    for (const key of HIDDEN) expect(screen.queryByText(key)).toBeNull()
  })

  it('R3 a hidden key that has been changed is still shown, so it can be reset', async () => {
    stub(true)
    renderWithProviders(<Page />, { session: session() })
    expect(await screen.findByText('evals-judge')).toBeInTheDocument()
    expect(screen.queryByText('agent-decide')).toBeNull()
  })
})
