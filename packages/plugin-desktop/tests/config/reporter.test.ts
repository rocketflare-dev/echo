/** Which notifications the desktop app is told of. */
import { beforeEach, expect, it } from 'vitest'
import { createReporter, type Unread } from '../../src/ui/reporter'
import { desktopShell } from '../../src/ui/shell'

const NOW = Date.parse('2026-01-01T12:00:00Z')
let sent: { call: string; args: Record<string, unknown> }[]
let reporter: ReturnType<typeof createReporter>
beforeEach(() => {
  sent = []
  reporter = createReporter(
    { post: text => sent.push(JSON.parse(text)) },
    {
      now: () => NOW,
      links: { 'orders.new': data => (data.order ? `/orders/${data.order}` : null) },
    }
  )
})

const unread = (id: string, minutes = 0): Unread => ({
  id,
  title: `About ${id}`,
  body: null,
  type: 'orders.new',
  data: { order: id },
  createdAt: new Date(NOW + minutes * 60_000),
})
const told = () => sent.map(({ args }) => args.id)

it('says nothing of what was unread already', () => {
  reporter.unread([unread('a'), unread('b')])
  expect(sent).toEqual([])
})

it('tells each new one once, with the page it opens', () => {
  reporter.unread([])
  reporter.unread([unread('a')])
  reporter.unread([unread('b'), unread('a')])
  reporter.unread([unread('b')])
  reporter.unread([unread('b'), unread('a')])
  expect(told()).toEqual(['a', 'b'])
  expect(sent[0]).toMatchObject({ call: 'notify', args: { title: 'About a', path: '/orders/a' } })
})

it('does not take an old one, seen because newer ones were read, for news', () => {
  reporter.unread([unread('a')])
  reporter.unread([unread('old', -60)])
  expect(sent).toEqual([])
})

it('makes one of many', () => {
  reporter.unread([])
  reporter.unread(['a', 'b', 'c', 'd'].map(id => unread(id)))
  expect(sent).toHaveLength(1)
  expect(sent[0]?.args).toMatchObject({ title: '4 new notifications', path: '/notifications' })
})

it.each([
  ['agent_run_awaiting_input', { runId: 'r1' }, '/agents/runs/r1'],
  ['orders.new', {}, '/notifications'],
  ['member_joined', {}, '/notifications'],
])('opens %s %j at %s', (type, data, path) => {
  reporter.unread([])
  reporter.unread([{ ...unread('a'), type, data }])
  expect(sent[0]?.args.path).toBe(path)
})

it('gives the count when it changes', () => {
  for (const count of [2, 2, 0]) reporter.count(count)
  expect(sent.map(({ args }) => args.count)).toEqual([2, 0])
})

it.each([
  ['the desktop app', 'Safari RocketflareShell/1', 'desktop', true],
  ['the phone app', 'Safari RocketflareShell/1', undefined, false],
  ['a browser whose page set the name itself', 'Safari', 'desktop', false],
])('%s', (_name, userAgent, kind, is) => {
  const page = { navigator: { userAgent }, __rocketflareShell: { kind, post() {} } }
  expect(desktopShell(page as unknown as Window) !== null).toBe(is)
})
