/**
 * Agents, the Knowledge base and Document search are settings sections that keep their own
 * addresses (`ui/pages/settings/SettingsFrame.tsx`), for owners and admins only.
 */

import {
  makeSession,
  makeTenant,
  paged,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { useNavGuard } from '@rocketflare/kit-ui/hooks/useNavGuard'
import { useNavigationEntries } from '@rocketflare/kit-ui/hooks/useNavigationEntries'
import { SETTINGS_GUARD } from '@rocketflare/kit-ui/navigation/kit-nav'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { globalSearchUi } from '@/plugins/global-search/ui'
import App from '@/ui/App'

afterEach(() => vi.unstubAllGlobals())

type Role = 'owner' | 'admin' | 'member'

const signedIn = (role: Role) => {
  const tenant = makeTenant({ role })
  return makeSession({ tenant, tenants: [tenant] })
}

function open(role: Role, path: string) {
  const session = signedIn(role)
  stubFetch({
    '/auth/session': () => session,
    '/agents': { items: [] },
    '/documents': paged([]),
  })
  vi.stubGlobal(
    'WebSocket',
    class {
      send() {}
      close() {}
    }
  )
  window.history.pushState({}, '', path)
  render(<App />)
  return userEvent.setup()
}

const sections = () => screen.findByRole('navigation', { name: 'Settings sections' }, WAIT)
const WAIT = { timeout: 5000 }

describe('the settings frame', () => {
  it.each([
    ['/agents', 'Agents'],
    ['/agents/runs', 'Agents'],
    ['/documents', 'Knowledge base'],
    ['/search', 'Document search'],
  ])('R3: %s is shown inside settings, with "%s" marked', async (path, name) => {
    open('owner', path)
    const nav = await sections()
    expect(within(nav).getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findAllByRole('heading', { level: 1 }, WAIT)).toHaveLength(1)
    expect(window.location.pathname).toBe(path)
  })

  it('R3: choosing a section in settings opens its page, and another leaves it', async () => {
    const user = open('admin', '/settings?tab=api-keys')
    await user.click(within(await sections()).getByRole('tab', { name: 'Knowledge base' }))
    await waitFor(() => expect(window.location.pathname).toBe('/documents'), WAIT)

    await user.click(within(await sections()).getByRole('tab', { name: 'People' }))
    await waitFor(
      () => expect(window.location.pathname + window.location.search).toBe('/settings?tab=people'),
      WAIT
    )
  })
})

describe('the settings menu', () => {
  it('files each page where a person looks for it', async () => {
    open('owner', '/settings')
    const nav = await sections()
    const names = (group: string) =>
      within(within(nav).getByRole('tablist', { name: group }))
        .getAllByRole('tab')
        .map(tab => tab.textContent)
    expect(names('Workspace')).toEqual(['General'])
    expect(names('People and access')).toEqual(['People', 'Joining', 'Groups', 'Domains'])
    expect(names('AI')).toEqual([
      'Providers',
      'Agents',
      'Agent models',
      'Prompts',
      'Usage',
      'Ask Echo',
    ])
    expect(names('Knowledge')).toEqual(['Knowledge base', 'Document search', 'Re-ranking'])
    expect(names('Integrations')).toEqual(expect.arrayContaining(['API keys', 'Web search']))
  })
})

describe('who is offered them', () => {
  it.each([
    '/agents',
    '/agents/runs/00000000-0000-4000-8000-000000000001',
    '/documents',
    '/documents/00000000-0000-4000-8000-000000000001',
    '/knowledge/entities/note/00000000-0000-4000-8000-000000000001',
    '/search',
  ])('R7: a member who opens %s is sent away', async path => {
    open('member', path)
    await waitFor(() => expect(window.location.pathname).not.toBe(path), WAIT)
    expect(screen.queryByRole('navigation', { name: 'Settings sections' })).toBeNull()
  })

  function Offered() {
    const canAccess = useNavGuard()
    const commands = globalSearchUi.extensions['global-search.commands']
      .filter(command => canAccess(command.guard))
      .map(command => command.to)
    const pages = useNavigationEntries().map(entry => entry.to)
    return <output>{JSON.stringify([...pages, ...commands])}</output>
  }

  const offered = (role: Role): string[] => {
    const view = renderWithProviders(<Offered />, { session: signedIn(role) })
    const list = JSON.parse(view.container.textContent ?? '[]') as string[]
    view.unmount()
    return list
  }
  const theirs =
    /^\/(agents|documents|search(\?|$)|settings\?tab=(agents|knowledge|document-search))/

  it('R7: "Upload a document" carries the settings page\'s own guard', () => {
    const upload = globalSearchUi.extensions['global-search.commands'].find(
      command => command.to === '/documents'
    )
    expect(upload?.guard).toBe(SETTINGS_GUARD)
  })

  it('R7: the command palette offers a member none of them', () => {
    expect(offered('member').filter(to => theirs.test(to))).toEqual([])
  })

  it.each(['owner', 'admin'] as const)('R7: the command palette offers the %s all three', role => {
    expect(offered(role)).toEqual(
      expect.arrayContaining([
        '/settings?tab=agents',
        '/settings?tab=knowledge',
        '/settings?tab=document-search',
        '/documents',
      ])
    )
  })
})
