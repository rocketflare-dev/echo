/** The switches: the reader's on the account page, the workspace's in Settings. */
import {
  errorResponse,
  makeSession,
  makeTenant,
  type RouteTable,
  renderWithProviders,
  rulesFor,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { HOME_READING_NOTICE, type Noticing } from '@rocketflare/shared/signals-reading/index'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import { OwnNoticing } from '@/messaging/ui/noticing/OwnNoticing'
import WorkspaceNoticing from '@/messaging/ui/noticing/WorkspaceNoticing'
import { API } from './harness'

afterEach(() => vi.unstubAllGlobals())

const state = (
  over: {
    available?: boolean
    workspace?: Partial<Noticing['workspace']>
    mine?: Partial<Noticing['mine']>
  } = {}
): Noticing => ({
  available: over.available ?? true,
  workspace: {
    home: true,
    decisions: true,
    earlierAnswers: true,
    answerSureness: 'balanced',
    answersADay: 20,
    mayChange: true,
    ...over.workspace,
  },
  mine: { home: true, earlierAnswers: true, ...over.mine },
})

function show(
  ui: React.ReactElement,
  now: Noticing,
  routes: RouteTable = {},
  role: 'owner' | 'member' | 'guest' = 'member'
) {
  const fetchMock = stubFetch({ [`GET ${API}/noticing`]: now, ...routes })
  renderWithProviders(ui, {
    session: makeSession({ tenant: makeTenant({ role }), permissions: rulesFor(role) }),
  })
  const sent = () =>
    fetchMock.mock.calls
      .filter(([, init]) => init?.method === 'PUT')
      .map(([, init]) => JSON.parse(String(init?.body)))
  return { sent, fetchMock, user: userEvent.setup() }
}

const toggle = (name: string) => screen.findByRole('checkbox', { name })

describe('one’s own switches', () => {
  it('R2: reading says what it reads, and turning it off says what was found is deleted', async () => {
    const { sent, user } = show(<OwnNoticing />, state(), {
      [`PUT ${API}/noticing/mine`]: state({ mine: { home: false } }),
    })
    const home = await toggle('Read my conversations for Home')
    expect(home).toBeChecked()
    expect(screen.getByText(HOME_READING_NOTICE, { exact: false })).toBeInTheDocument()
    await user.click(home)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('What Echo found for you is deleted')
    expect(sent()).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'Turn off and delete' }))
    await waitFor(() => expect(sent()).toEqual([{ home: false }]))
    await waitFor(() => expect(home).not.toBeChecked())
  })

  it('R5: turning reading back on asks nothing first', async () => {
    const { sent, user } = show(<OwnNoticing />, state({ mine: { home: false } }), {
      [`PUT ${API}/noticing/mine`]: state(),
    })
    await user.click(await toggle('Read my conversations for Home'))
    await waitFor(() => expect(sent()).toEqual([{ home: true }]))
  })

  it('R5: earlier answers can be turned off, and says when the workspace has them off', async () => {
    const { sent, user } = show(<OwnNoticing />, state(), {
      [`PUT ${API}/noticing/mine`]: state({ mine: { earlierAnswers: false } }),
    })
    await user.click(await toggle('Answer me from earlier answers'))
    await waitFor(() => expect(sent()).toEqual([{ earlierAnswers: false }]))
  })

  it('R5: cannot be turned on where the workspace has it off', async () => {
    show(<OwnNoticing />, state({ workspace: { earlierAnswers: false } }))
    const answers = await toggle('Answer me from earlier answers')
    expect(answers).toBeDisabled()
    expect(answers).not.toBeChecked()
    expect(screen.getByText('Your workspace has earlier answers turned off.')).toBeInTheDocument()
  })

  it('R6: says when there is no model to read with', async () => {
    show(<OwnNoticing />, state({ available: false }))
    expect(await screen.findByText(/no model to read with for Home/)).toBeInTheDocument()
  })

  it('R5: a change that is refused is said', async () => {
    const { user } = show(<OwnNoticing />, state(), {
      [`PUT ${API}/noticing/mine`]: () => errorResponse(500, 'Broke'),
    })
    await user.click(await toggle('Answer me from earlier answers'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Broke')
  })

  it('R2: a guest has none and nothing is asked', () => {
    const { fetchMock } = show(<OwnNoticing />, state(), {}, 'guest')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the workspace’s switches', () => {
  it('R3: decisions and earlier answers each turn off', async () => {
    const { sent, user } = show(
      <WorkspaceNoticing />,
      state(),
      { [`PUT ${API}/noticing/workspace`]: state({ workspace: { decisions: false } }) },
      'owner'
    )
    await user.click(await toggle('Suggest decisions in public channels'))
    await waitFor(() => expect(sent()).toEqual([{ decisions: false }]))
    await user.click(await toggle('Answer from earlier answers'))
    await waitFor(() => expect(sent()).toHaveLength(2))
    expect(sent()[1]).toEqual({ earlierAnswers: false })
  })

  it('reading for Home is turned off for everyone only after it is confirmed', async () => {
    const { sent, user } = show(
      <WorkspaceNoticing />,
      state(),
      { [`PUT ${API}/noticing/workspace`]: state({ workspace: { home: false } }) },
      'owner'
    )
    await user.click(await toggle("Read conversations for each person's Home"))
    expect(sent()).toEqual([])
    await user.click(await screen.findByRole('button', { name: 'Turn off and delete' }))
    await waitFor(() => expect(sent()).toEqual([{ home: false }]))
  })

  it('one’s own switch for Home is off and shut where the workspace turned it off', async () => {
    show(<OwnNoticing />, state({ workspace: { home: false } }))
    const own = await toggle('Read my conversations for Home')
    expect(own).not.toBeChecked()
    expect(own).toBeDisabled()
  })

  it('the most answers a day is saved at once, and both choices are gone while answers are off', async () => {
    const { sent, user } = show(
      <WorkspaceNoticing />,
      state(),
      {
        [`PUT ${API}/noticing/workspace`]: state({
          workspace: { answerSureness: 'eager', earlierAnswers: false },
        }),
      },
      'owner'
    )
    expect(await screen.findByRole('radio', { name: /Balanced/ })).toBeChecked()
    const most = screen.getByRole('combobox', { name: 'Most answers for one person a day' })
    expect(most).toHaveValue('20')
    await user.selectOptions(most, '50')
    await waitFor(() => expect(sent()).toEqual([{ answersADay: 50 }]))
    await waitFor(() => expect(screen.queryByRole('radio')).not.toBeInTheDocument())
  })

  it('how sure Echo must be is saved at once', async () => {
    const { sent, user } = show(
      <WorkspaceNoticing />,
      state(),
      { [`PUT ${API}/noticing/workspace`]: state({ workspace: { answerSureness: 'eager' } }) },
      'owner'
    )
    await user.click(await screen.findByRole('radio', { name: /Eager/ }))
    await waitFor(() => expect(sent()).toEqual([{ answerSureness: 'eager' }]))
    await waitFor(() => expect(screen.getByRole('radio', { name: /Eager/ })).toBeChecked())
  })

  it('R6: says when there is no model to read with', async () => {
    show(<WorkspaceNoticing />, state({ available: false }), {}, 'owner')
    expect(await screen.findByText(/no model to read with for Home/)).toBeInTheDocument()
  })

  it('R5: the tab is for those who manage the switches, not members or guests', () => {
    const tabs = (manages: boolean) =>
      (messagingUi.settingsTabs as (a: { can: () => boolean }) => { id: string }[])({
        can: () => manages,
      }).map(tab => tab.id)
    expect(tabs(true)).toContain('ask-echo')
    expect(tabs(false)).not.toContain('ask-echo')
  })
})
