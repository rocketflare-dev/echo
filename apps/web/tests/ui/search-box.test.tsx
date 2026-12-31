/** ⌘K and `/search` are the kit's: what Echo puts in them, as a member sees it. */
import {
  makeSession,
  makeTenant,
  renderWithProviders,
  stubFetch,
} from '@rocketflare/kit-testkit/integration'
import { SearchTrigger } from '@rocketflare/kit-ui/components/search/SearchTrigger'
import { FLING_ICON } from '@rocketflare/shared/fling/icon'
import { FLING_SEARCH_KIND } from '@rocketflare/shared/fling/index'
import { messageHref, personHref, SEARCH_KINDS } from '@rocketflare/shared/search/index'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import SearchPage from '@/ui/pages/SearchPage'

afterEach(() => vi.unstubAllGlobals())

const ID = '00000000-0000-4000-8000-000000000001'
const message = {
  id: ID,
  title: 'Sam Other in #general',
  detail: 'the launch plan',
  href: messageHref({ channelId: ID, rootId: null, seq: 2 }),
}
const person = { id: ID, title: 'Lana Launch', detail: 'lana@example.com', href: personHref(ID) }

const found = {
  '/api/search': {
    query: 'launch',
    groups: [
      { kind: SEARCH_KINDS.person, label: 'People', items: [person] },
      { kind: SEARCH_KINDS.message, label: 'Messages', items: [message] },
    ],
    unanswered: [],
  },
}
const session = () => makeSession({ tenant: makeTenant({ role: 'member' }) })

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="location">{pathname + search}</output>
}

it('R2: ⌘K finds a message, and choosing it goes to the message itself', async () => {
  stubFetch(found)
  renderWithProviders(
    <>
      <SearchTrigger />
      <Where />
    </>,
    { route: '/channels', session: session() }
  )
  const user = userEvent.setup()
  await user.keyboard('{Meta>}k{/Meta}')
  await user.type(await screen.findByRole('combobox', { name: 'Search or ask' }), 'launch')
  await user.click(await screen.findByRole('option', { name: /#general/ }))
  expect(screen.getByTestId('location')).toHaveTextContent(message.href)
})

it('the search page shows a member people and messages, with no tab called Records', async () => {
  stubFetch({ ...found, '/api/ai/documents': { items: [], hits: [], documents: [] } })
  renderWithProviders(<SearchPage />, { route: '/search?q=launch', session: session() })
  expect(await screen.findByRole('link', { name: /Sam Other in #general/ })).toHaveAttribute(
    'href',
    message.href
  )
  expect(screen.getByRole('link', { name: /Lana Launch/ })).toHaveAttribute('href', person.href)
  expect(screen.getByRole('tab', { name: 'Messages and more' })).toBeVisible()
  expect(screen.queryByRole('tab', { name: 'Records' })).toBeNull()
})

it('a fling is found under Fling’s own logo, in ⌘K and on the search page', async () => {
  const fling = { id: 'pitch', title: 'launch-pitch', detail: null, href: '/flings/launch-pitch' }
  const groups = [{ kind: FLING_SEARCH_KIND, label: 'Flings', items: [fling] }]
  stubFetch({
    '/api/search': { query: 'launch', groups, unanswered: [] },
    '/api/ai/documents': { items: [], hits: [], documents: [] },
  })
  const palette = renderWithProviders(<SearchTrigger />, { route: '/channels', session: session() })
  const user = userEvent.setup()
  await user.keyboard('{Meta>}k{/Meta}')
  await user.type(await screen.findByRole('combobox', { name: 'Search or ask' }), 'launch')
  const option = await screen.findByRole('option', { name: /launch-pitch/ })
  expect(option.querySelector('img')).toHaveAttribute('src', FLING_ICON)
  palette.unmount()

  renderWithProviders(<SearchPage />, { route: '/search?q=launch', session: session() })
  const link = await screen.findByRole('link', { name: /launch-pitch/ })
  expect(link.querySelector('img')).toHaveAttribute('src', FLING_ICON)
})
