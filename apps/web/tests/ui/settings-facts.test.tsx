/** Settings → Facts: how many facts are found by meaning, and the button that has them indexed (`pages/settings/Knowledge.tsx`). */

import type { KnowledgeSettings } from '@rocketflare/kit-contracts/ai/knowledge-settings'
import { renderWithProviders, stubFetch } from '@rocketflare/kit-testkit/integration'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Knowledge from '@/ui/pages/settings/Knowledge'

afterEach(() => vi.unstubAllGlobals())

const settings = (index: Partial<KnowledgeSettings['facts']['index']>): KnowledgeSettings => ({
  facts: {
    enabled: true,
    decidedBy: 'organisation',
    entityTypes: [{ type: 'ask-echo.partner', label: 'Partner', facts: [] }],
    documents: {
      total: 1,
      unread: 0,
      waiting: 0,
      unreadCostMicrocents: 0,
      allCostMicrocents: 0,
    },
    index: { total: 12, stale: 0, embeddingModel: '@cf/baai/bge-m3', ...index },
  },
  spend: {
    factsLast30DaysMicrocents: null,
    factsUnpricedCalls: 0,
    knowledgeTodayMicrocents: 0,
    dailyLimitUsd: null,
  },
})

function open(index: Partial<KnowledgeSettings['facts']['index']>) {
  const sent: unknown[] = []
  stubFetch({
    'POST /api/ai/knowledge/facts/reindex': (request: { body?: unknown }) => {
      sent.push(request.body)
      return settings({ stale: 12 })
    },
    '/api/ai/knowledge': () => settings(index),
  })
  renderWithProviders(<Knowledge />)
  return { user: userEvent.setup(), sent }
}

describe('finding facts by meaning', () => {
  it('says all are indexed, and has them indexed again', async () => {
    const { user } = open({})
    expect(await screen.findByText('All 12 facts are indexed.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Re-index all' }))
    await waitFor(() => expect(screen.getByText(/^Indexing 12 facts\./)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /index/i })).not.toBeInTheDocument()
  })

  it('says how many are not, and indexes those', async () => {
    open({ stale: 1 })
    expect(await screen.findByText(/^1 fact of 12 not indexed yet\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Index 1 fact' })).toBeInTheDocument()
  })

  it('with no embeddings model there is nothing to press', async () => {
    open({ embeddingModel: null })
    expect(await screen.findByText(/facts are found by name only/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /index/i })).not.toBeInTheDocument()
  })
})
