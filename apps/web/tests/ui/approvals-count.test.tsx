/**
 * Pins the app's edit to kit-ui's `agentRuns.awaiting`: the count of approvals beside Settings is held, and
 * asked for again when an approval is raised or settled, never for the many rows a run writes.
 */
import { makeSession, makeTenant, renderWithProviders } from '@rocketflare/kit-testkit/integration'
import { WebSocketProvider } from '@rocketflare/kit-ui/components/shell/WebSocketProvider'
import { useAwaitingInterruptCount } from '@rocketflare/kit-ui/hooks/useAgents'
import { act, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

/** No other test's: the kit's one socket client opens a new socket for it. */
const TENANT = '00000000-0000-4000-8000-0000000000b3'

afterEach(() => vi.unstubAllGlobals())

it('asks again for an approval and not for a run’s progress', async () => {
  let socket: { onopen?: () => void; onmessage?: (event: { data: string }) => void } | undefined
  vi.stubGlobal(
    'WebSocket',
    class {
      readyState = 1
      constructor() {
        socket = this as typeof socket
      }
      send() {}
      close() {}
    }
  )
  let total = 0
  const fetchMock = vi.fn(async () =>
    Response.json({ items: [], pagination: { page: 1, pageSize: 1, total, totalPages: total } })
  )
  vi.stubGlobal('fetch', fetchMock)
  function Count() {
    return <p>waiting: {useAwaitingInterruptCount().data}</p>
  }
  const view = renderWithProviders(
    <WebSocketProvider>
      <Count />
    </WebSocketProvider>,
    { session: { ...makeSession(), tenant: makeTenant({ id: TENANT }) } }
  )
  await waitFor(() => expect(socket).toBeDefined(), { timeout: 5000 })
  act(() => socket?.onopen?.())
  await view.findByText('waiting: 0')
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  const tell = (entity: string) =>
    act(async () =>
      socket?.onmessage?.({
        data: JSON.stringify({
          type: 'entity.changed',
          tenantId: TENANT,
          at: new Date().toISOString(),
          payload: { entity, id: 'run-1' },
        }),
      })
    )
  for (let i = 0; i < 20; i++) await tell('agent-run')
  expect(fetchMock).toHaveBeenCalledTimes(2)
  total = 1
  await tell('agent-interrupt')
  await view.findByText('waiting: 1')
  expect(fetchMock).toHaveBeenCalledTimes(3)
  view.unmount()
})
