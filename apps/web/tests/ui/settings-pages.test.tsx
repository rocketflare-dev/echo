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
import {
  KIT_SEARCH_COMMANDS,
  pageDestinations,
} from '@rocketflare/kit-ui/components/search/destinations'
import { useNavGuard } from '@rocketflare/kit-ui/hooks/useNavGuard'
import { useNavigationEntries } from '@rocketflare/kit-ui/hooks/useNavigationEntries'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
  ])('R3: %s is shown inside settings, with "%s" marked', async (path, name) => {
    open('owner', path)
    const nav = await sections()
    expect(within(nav).getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findAllByRole('heading', { level: 1 }, WAIT)).toHaveLength(1)
    // The runs are a tab of the Agents page, and their old address leads to it.
    expect(window.location.pathname).toBe('/agents')
    const view = path === '/agents/runs' ? 'Runs' : 'Agents'
    const views = await screen.findAllByRole('tab', { name: view }, WAIT)
    expect(views.at(-1)).toHaveAttribute('aria-selected', 'true')
  })

  it('R3: choosing a section in settings opens its page, and another leaves it', async () => {
    const user = open('admin', '/settings?tab=api-keys')
    await user.click(within(await sections()).getByRole('tab', { name: 'Agents' }))
    await waitFor(() => expect(window.location.pathname).toBe('/agents'), WAIT)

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
    expect(names('Workspace')).toEqual(['General', 'Emoji'])
    expect(names('People and access')).toEqual([
      'People',
      'Joining',
      'Groups',
      'Domains',
      'Reports',
    ])
    expect(names('AI')).toEqual([
      'Providers',
      'Agents',
      'Agent models',
      'Prompts',
      'Usage',
      'Ask Echo',
    ])
    // Facts, once their flag is on, is all it holds.
    expect(within(nav).queryByRole('tablist', { name: 'Knowledge' })).toBeNull()
    expect(names('Integrations')).toEqual(expect.arrayContaining(['API keys']))
  })
})

describe('a member in settings', () => {
  it.each(['/settings', '/settings?tab=api-keys', '/settings?tab=people', '/settings?tab=joining'])(
    '%s shows them Emoji and no other section',
    async path => {
      open('member', path)
      const tabs = within(await sections()).getAllByRole('tab')
      expect(tabs.map(tab => tab.textContent)).toEqual(['Emoji'])
      expect(await screen.findByRole('heading', { name: 'Emoji' }, WAIT)).toBeVisible()
      expect(screen.getByText(/What everyone in .* can change/)).toBeVisible()
    }
  )
})

describe('the Knowledge base', () => {
  it.each(['/documents', '/search'])('R1: a member opens %s, outside settings', async path => {
    open('member', path)
    expect(await screen.findAllByRole('heading', { level: 1 }, WAIT)).toHaveLength(1)
    expect(window.location.pathname).toBe(path)
    expect(screen.queryByRole('navigation', { name: 'Settings sections' })).toBeNull()
  })
})

describe('who is offered them', () => {
  it.each(['/agents', '/agents/runs/00000000-0000-4000-8000-000000000001'])(
    'R7: a member who opens %s is sent away',
    async path => {
      open('member', path)
      await waitFor(() => expect(window.location.pathname).not.toBe(path), WAIT)
      expect(screen.queryByRole('navigation', { name: 'Settings sections' })).toBeNull()
    }
  )

  function Offered() {
    const canAccess = useNavGuard()
    const pages = pageDestinations(useNavigationEntries())
    const commands = KIT_SEARCH_COMMANDS.filter(command => canAccess(command.guard))
    return <output>{JSON.stringify([...pages, ...commands].map(({ to }) => to))}</output>
  }

  const offered = (role: Role): string[] => {
    const view = renderWithProviders(<Offered />, { session: signedIn(role) })
    const list = JSON.parse(view.container.textContent ?? '[]') as string[]
    view.unmount()
    return list
  }
  const theirs = /^\/(agents|settings)/

  it('R1: the search box offers a member the Knowledge base, and of the settings only Emoji', () => {
    const list = offered('member')
    expect(list).toContain('/documents')
    expect(list.filter(to => theirs.test(to))).toEqual(['/settings', '/settings?tab=emoji'])
  })

  it.each(['owner', 'admin'] as const)('R7: the search box offers the %s both', role => {
    expect(offered(role)).toEqual(expect.arrayContaining(['/settings?tab=agents', '/documents']))
  })
})
