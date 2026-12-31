/** Cards under a message for the flings it links to. Whose card says what is the server's to prove (`../api`). */
import { errorResponse, type RouteTable } from '@rocketflare/kit-testkit/integration'
import type { FlingStatus } from '@rocketflare/shared/fling/index'
import { FLING_ID, mayBeFling } from '@rocketflare/shared/fling/index'
import { linksOf } from '@rocketflare/shared/messages/format'
import { screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { message, messages, show } from '../../messaging/ui/harness'

const ADDRESS = 'https://fling.example.com'
const PITCH = 'https://pitch.flings.example.com/a?b=1'
const HIDDEN = 'https://hidden.flings.example.com/'

const status = (patch: Partial<FlingStatus> = {}): FlingStatus => ({
  state: 'connected',
  address: ADDRESS,
  sitesDomain: 'flings.example.com',
  can: { list: true, open: true, updates: true },
  ...patch,
})

const pitch = {
  name: 'pitch',
  title: 'The pitch',
  url: 'https://pitch.flings.example.com/',
  reviewUrl: `${ADDRESS}/review/pitch`,
  path: '/a?b=1',
  review: false,
  access: 'private',
  publishedAt: '2026-01-01T10:00:00Z',
  publishedBy: 'Ann Lee',
  thumbnailAt: '2026-01-01T10:00:00Z',
}

const asked = (init: RequestInit | undefined) =>
  JSON.parse(String(init?.body)) as { urls: string[] }
const cards = (init: RequestInit | undefined) => ({
  cards: asked(init).urls.map(url =>
    url.startsWith('https://pitch.') || url.endsWith('/review/pitch') ? pitch : null
  ),
})

const open = (
  bodies: string[],
  { me = status(), role = 'member' as 'member' | 'guest', routes = {} as RouteTable } = {}
) =>
  show({
    items: bodies.map((body, i) => message(i + 1, { body })),
    role,
    session: { domains: ['messaging', FLING_ID] },
    routes: { 'GET /api/fling/me': me, 'POST /api/fling/cards': cards, ...routes },
  })

afterEach(() => localStorage.clear())

describe('a fling linked in a message', () => {
  it('R3. shows its picture, title and who published it, and opens in Echo at the same page', async () => {
    const { container } = open([`Look at ${PITCH}`])
    const link = await screen.findByRole('link', { name: 'The pitch' })
    expect(link).toHaveAttribute('href', '/flings/pitch?path=%2Fa%3Fb%3D1')
    expect(link.closest('li li')).toHaveTextContent(/Published .* by Ann Lee/)
    expect(container.querySelector('img[src^="/api/fling/thumbnail?site=pitch"]')).not.toBeNull()
    expect(screen.getByRole('link', { name: PITCH })).toHaveAttribute('href', PITCH)
  })

  it('R3. stays a plain link for a reader who cannot open it', async () => {
    const { sent } = open([HIDDEN])
    await waitFor(() => expect(sent('POST', '/api/fling/cards')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByLabelText('Loading a preview')).toBeNull())
    expect(screen.getByRole('link', { name: HIDDEN })).toBeInTheDocument()
    expect(screen.queryByText(/Fling ·/)).toBeNull()
  })

  it('asks once for every link on the screen, and for no other link', async () => {
    const { sent } = open([
      PITCH,
      `${HIDDEN} https://elsewhere.test/x`,
      '`https://code.flings.example.com`',
    ])
    await screen.findByRole('link', { name: 'The pitch' })
    const requests = sent('POST', '/api/fling/cards').map(([, init]) => asked(init))
    expect(requests).toEqual([{ urls: [PITCH, HIDDEN] }])
  })

  it('shows three at most', async () => {
    const many = ['a', 'b', 'c', 'd'].map(page => `https://pitch.flings.example.com/${page}`)
    open([many.join(' ')])
    expect(await screen.findAllByRole('link', { name: 'The pitch' })).toHaveLength(3)
  })

  it('asks nothing where no message has a link', async () => {
    const { fetchMock } = open(['Good morning'])
    await messages()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/api/fling'))).toBe(false)
  })

  it('leaves the link alone when Fling does not answer', async () => {
    const { sent } = open([PITCH], {
      routes: { 'POST /api/fling/cards': () => errorResponse(502, 'No answer') },
    })
    await waitFor(() => expect(sent('POST', '/api/fling/cards')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByLabelText('Loading a preview')).toBeNull())
    expect(screen.getByRole('link', { name: PITCH })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('R6. offers to connect to someone who has not, once', async () => {
    const me = status({ state: 'not_connected', sitesDomain: null })
    const { user, sent } = open([`${ADDRESS}/review/pitch`, 'https://pitch.fling.example.com'], {
      me,
    })
    const offers = await screen.findAllByRole('link', { name: 'Connect Fling' })
    expect(offers[0]).toHaveAttribute('href', '/flings')
    await user.click(
      screen.getAllByRole('button', { name: 'Do not offer this again' })[0] as HTMLElement
    )
    expect(screen.queryByRole('link', { name: 'Connect Fling' })).toBeNull()
    expect(sent('POST', '/api/fling/cards')).toHaveLength(0)
  })

  it('is a plain link to a guest, who is asked nothing', async () => {
    const { fetchMock } = open([PITCH], { role: 'guest' })
    expect(await screen.findByRole('link', { name: PITCH })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/api/fling'))).toBe(false)
  })
})

describe('which links are asked about', () => {
  it('leaves out what is written as code, and takes each once', () => {
    const body = [
      `> ${PITCH}`,
      `- *${PITCH}*`,
      '```',
      HIDDEN,
      '```',
      '[the review](https://fling.example.com/review/pitch)',
    ].join('\n')
    expect(linksOf(body)).toEqual([PITCH, 'https://fling.example.com/review/pitch'])
  })

  it.each([
    [PITCH, true],
    [`${ADDRESS}/review/pitch?path=%2Fa`, true],
    [`${ADDRESS}/sites/pitch`, true],
    [`${ADDRESS}/admin`, false],
    ['https://flings.example.com/', false],
    ['https://pitch.flings.example.com.evil.test/', false],
    ['ftp://pitch.flings.example.com/', false],
  ])('%s: %s', (url, expected) => {
    expect(mayBeFling(url, status())).toBe(expected)
  })
})
