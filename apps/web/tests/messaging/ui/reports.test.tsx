/** Reporting a message, an answer or a person, and what owners, admins and whoever runs Echo see. */
import {
  errorResponse,
  IDS,
  makeSession,
  makeTenant,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { messagingUi } from '@/messaging/ui'
import { ReportList } from '@/messaging/ui/reports/ReportList'
import ReportsSection from '@/messaging/ui/reports/ReportsSection'
import {
  API,
  message,
  messages,
  mine,
  paginated,
  reply,
  rootWith,
  SAM,
  show,
  thread,
  uuid,
} from './harness'

const AT = '2026-12-26T10:00:00.000Z'
const sam = { id: SAM.id, name: 'Sam Other', email: 's@example.test', avatarUrl: null }
const olivia = { id: uuid(900_030), name: 'Olivia', email: 'o@example.test', avatarUrl: null }
const echo = { state: 'answered' as const, sources: [] }

beforeEach(() => vi.spyOn(document, 'hasFocus').mockReturnValue(true))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const receipt = { [`POST ${API}/reports`]: { id: uuid(7) } }
const sentBody = (calls: ReturnType<ReturnType<typeof show>['sent']>) =>
  JSON.parse(String(calls[0]?.[1]?.body))

describe('reporting', () => {
  it('R1 another’s message is reported with a reason and a note, and the dialog says who sees it', async () => {
    const { user, sent } = show({ items: [message(1), mine(2)], routes: receipt })
    const list = await messages()
    // One's own has no button.
    expect(within(list).getAllByRole('button', { name: 'Report message' })).toHaveLength(1)
    await user.click(within(list).getByRole('button', { name: 'Report message' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent(
      'Your workspace’s owners and admins, and the people who run this Echo, will see this message and your note. They cannot see the rest of the conversation. Sam Other is not told.'
    )
    expect(within(dialog).queryByRole('radio', { name: /answer/ })).not.toBeInTheDocument()
    const send = within(dialog).getByRole('button', { name: 'Report' })
    expect(send).toBeDisabled()
    await user.click(within(dialog).getByRole('radio', { name: 'Bullying or harassment' }))
    await user.type(within(dialog).getByRole('textbox'), 'again today')
    await user.click(send)
    expect(
      await within(dialog).findByText('Reported. We’ll email you when it has been looked at.')
    ).toBeVisible()
    expect(sentBody(sent('POST', `${API}/reports`))).toEqual({
      kind: 'message',
      channelId: message(1).channelId,
      messageId: message(1).id,
      reason: 'harassment',
      note: 'again today',
    })
  })

  it('R1 an answer of Echo’s can be reported as wrong, and one still being written cannot', async () => {
    const answer = message(1, { author: null, echo, body: 'Yes.' })
    const coming = message(2, { author: null, echo: { ...echo, state: 'thinking' }, body: '' })
    const { user } = show({ items: [answer, coming], routes: receipt })
    const list = await messages()
    expect(within(list).getAllByRole('button', { name: 'Report this answer' })).toHaveLength(1)
    await user.click(within(list).getByRole('button', { name: 'Report this answer' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('radio', { name: 'A wrong or harmful answer' })).toBeVisible()
    expect(dialog).not.toHaveTextContent('is not told')
  })

  it('R1 it works in a thread too', async () => {
    const root = rootWith(1)
    const { user } = show({
      route: `/channels/${root.channelId}?thread=${root.id}`,
      items: [root],
      replies: [reply(2)],
      routes: receipt,
    })
    const panel = await thread()
    const replies = await within(panel).findByRole('list', { name: 'Replies' })
    await user.click(within(replies).getByRole('button', { name: 'Report message' }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('Sam Other is not told.')
  })

  it('R1 a person is reported from their profile, and never oneself', async () => {
    const profiles = {
      [`GET ${API}/people/${SAM.id}`]: { ...SAM, role: 'member' },
      [`GET ${API}/people/${IDS.user}`]: { ...SAM, id: IDS.user, role: 'member' },
    }
    const { user, sent } = show({
      route: `/channels/${message(1).channelId}?profile=${SAM.id}`,
      items: [message(1)],
      routes: { ...profiles, ...receipt },
    })
    const card = await screen.findByRole('complementary', { name: 'Profile' })
    await user.click(await within(card).findByRole('button', { name: 'Report' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('will see your note. Sam Other is not told.')
    expect(dialog).not.toHaveTextContent('this message')
    await user.click(within(dialog).getByRole('radio', { name: 'Hate' }))
    await user.click(within(dialog).getByRole('button', { name: 'Report' }))
    await within(dialog).findByText(/^Reported\./)
    expect(sentBody(sent('POST', `${API}/reports`))).toEqual({
      kind: 'person',
      userId: SAM.id,
      reason: 'hate',
      note: '',
    })
  })

  it('R1 one’s own profile has no Report', async () => {
    show({
      route: `/channels/${message(1).channelId}?profile=${IDS.user}`,
      items: [message(1)],
      routes: { [`GET ${API}/people/${IDS.user}`]: { ...SAM, id: IDS.user, role: 'member' } },
    })
    const card = await screen.findByRole('complementary', { name: 'Profile' })
    await within(card).findByRole('link', { name: 'Edit profile' })
    expect(within(card).queryByRole('button', { name: 'Report' })).not.toBeInTheDocument()
  })
})

const Everywhere = () => <ReportList scope="admin" />

const report = (n: number, patch: object = {}) => ({
  id: uuid(n),
  kind: 'message',
  reason: 'harassment',
  note: 'twice now',
  at: AT,
  reporter: olivia,
  about: sam,
  message: {
    body: 'you *fool*',
    mentions: [],
    files: ['plan.pdf'],
    sentAt: AT,
    place: 'private',
    channelName: null,
    removable: true,
  },
  settled: null,
  ...patch,
})

/** The list over a fake that moves a settled report from Open to Settled. */
function reports(
  Page: () => React.ReactNode,
  base: string,
  all: ReturnType<typeof report>[],
  settleWith?: () => Response
) {
  const open = [...all]
  const done: object[] = []
  const settle = (id: string) => () => {
    if (settleWith) {
      open.splice(0, open.length)
      return settleWith()
    }
    const at = open.findIndex(one => one.id === id)
    const [one] = open.splice(at, 1)
    const settled = { ...one, settled: { outcome: 'message_removed', at: AT, by: olivia } }
    done.push(settled)
    return settled
  }
  const fetch = stubFetch({
    [`GET ${base}`]: (_init: unknown, url?: unknown) =>
      paginated(String(url).includes('status=settled') ? done : open),
    ...Object.fromEntries(all.map(one => [`POST ${base}/${one.id}/settle`, settle(one.id)])),
  })
  renderWithProviders(<Page />, {
    session: { ...makeSession(), tenant: makeTenant({ role: 'admin' }) },
  })
  const posts = () =>
    fetch.mock.calls
      .filter(([, init]) => init?.method === 'POST')
      .map(([, init]) => JSON.parse(String(init?.body)))
  return { user: userEvent.setup(), posts }
}

describe('reading reports', () => {
  it('R3 the tab is there for owners and admins, and not for members', () => {
    const tabs = (manages: boolean) =>
      messagingUi.settingsTabs?.({
        can: (action, subject) => manages && action === 'manage' && subject === 'TenantMember',
      }) ?? []
    expect(tabs(true).map(t => t.id)).toContain('reports')
    expect(tabs(false).map(t => t.id)).not.toContain('reports')
  })

  it('R3 each shows the one message and where it was, never which private conversation', async () => {
    reports(ReportsSection, `${API}/reports`, [report(1)])
    const list = await screen.findByRole('list', { name: 'Reports' })
    expect(list).toHaveTextContent('About Sam Other, reported by Olivia.')
    expect(list).toHaveTextContent('In a private channel')
    expect(list).toHaveTextContent('Note: twice now')
    expect(list).toHaveTextContent('Attached: plan.pdf')
    expect(within(list).getByText('fool').tagName).toBe('STRONG')
    expect(within(list).queryByRole('link')).not.toBeInTheDocument()
  })

  it('R1 removing a message asks first, and the report moves to Settled', async () => {
    const { user, posts } = reports(ReportsSection, `${API}/reports`, [report(1)])
    await user.click(await screen.findByRole('button', { name: 'Remove message' }))
    const dialog = await screen.findByRole('dialog')
    expect(posts()).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'Remove message' }))
    expect(await screen.findByText('Nothing to look at')).toBeVisible()
    expect(posts()).toEqual([{ action: 'remove_message' }])
    await user.click(screen.getByRole('tab', { name: 'Settled' }))
    expect(await screen.findByText(/Message removed by Olivia/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument()
  })

  it('R1 one somebody else settled first says so and leaves the list', async () => {
    const { user } = reports(ReportsSection, `${API}/reports`, [report(1)], () =>
      errorResponse(409, 'Already settled', 'already_settled')
    )
    await user.click(await screen.findByRole('button', { name: 'Dismiss' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already settled')
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Reports' })).toBeNull())
  })

  it('R3 Admin → Reports is drawn by messaging', () => {
    expect(messagingUi.extensions?.['admin.reports']).toHaveLength(1)
  })

  it('R3 whoever runs Echo sees every workspace’s, by name', async () => {
    const person = report(2, { kind: 'person', message: undefined, workspace: undefined })
    const { user, posts } = reports(Everywhere, '/api/admin/reports', [
      { ...person, workspace: { id: uuid(50), name: 'Acme' } } as ReturnType<typeof report>,
    ])
    const list = await screen.findByRole('list', { name: 'Reports' })
    expect(list).toHaveTextContent('Acme. About Sam Other')
    expect(within(list).queryByRole('button', { name: 'Remove message' })).toBeNull()
    await user.click(within(list).getByRole('button', { name: 'Dealt with' }))
    await waitFor(() => expect(posts()).toEqual([{ action: 'dealt_with' }]))
  })
})
