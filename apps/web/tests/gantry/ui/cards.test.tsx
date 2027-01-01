/** What is under a message for a link to Gantry, and under a card Gantry posted. Whose it is, is the server's to prove (`../api`). */
import { errorResponse, type RouteTable } from '@rocketflare/kit-testkit/integration'
import type { MessageCard } from '@rocketflare/shared/cards/index'
import { FLING_ID } from '@rocketflare/shared/fling/index'
import {
  GANTRY_ID,
  GANTRY_REFUSED,
  type GantryStatus,
  type GantryThing,
  gantryLink,
} from '@rocketflare/shared/gantry/index'
import { costWords } from '@rocketflare/shared/gantry/words'
import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { message, messages, show } from '../../messaging/ui/harness'
import {
  ADDRESS,
  approval,
  asks,
  COST,
  EMAIL,
  failed,
  ISSUE,
  issue,
  KEEP,
  NEW_TASK,
  REPOSITORY,
  repository,
  status,
  stop,
  TASK,
  task,
  working,
} from './things'

/** What Gantry says of each link now. */
let things: Record<string, GantryThing | null>
beforeEach(() => {
  things = {}
})
afterEach(async () => {
  // Links are asked for together a moment later: none of this test's are to be counted in the next.
  await act(() => new Promise(done => setTimeout(done, 50)))
  localStorage.clear()
  vi.unstubAllGlobals()
})

const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body))
const DONE = { taskUrl: null }

const open = (
  held: (string | MessageCard)[],
  {
    me = status(),
    role = 'member' as 'member' | 'guest',
    routes = {} as RouteTable,
    domains = ['messaging', GANTRY_ID],
  } = {}
) => {
  const view = show({
    items: held.map((one, i) =>
      message(i + 1, typeof one === 'string' ? { body: one } : { body: 'the card', card: one })
    ),
    role,
    session: { domains },
    routes: {
      'GET /api/gantry/me': me as GantryStatus,
      'POST /api/gantry/links': (init: RequestInit | undefined) => ({
        things: bodyOf(init).urls.map((url: string) => things[url] ?? null),
      }),
      ...Object.fromEntries(
        ['answer', 'note', 'end', 'again', 'work', 'triage', 'upgrade'].map(route => [
          `POST /api/gantry/${route}`,
          DONE,
        ])
      ),
      ...routes,
    },
  })
  const posted = (route: string) =>
    view.sent('POST', `/api/gantry/${route}`).map(([, init]) => bodyOf(init))
  return { ...view, posted }
}
/** They rest while something they did is under way. */
const button = async (name: string | RegExp) => {
  await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled())
  return screen.getByRole('button', { name })
}
const buttons = () =>
  screen
    .getAllByRole('button')
    .map(one => one.textContent ?? '')
    .filter(words =>
      /^(Billing|Delivery|Something|Answer|Approve|Ask for|End|Start|Send a)/.test(words)
    )
const settled = async (posted: (route: string) => unknown[]) => {
  await waitFor(() => expect(posted('links').length).toBeGreaterThan(0))
  await waitFor(() => expect(screen.queryByLabelText('Asking Gantry')).toBeNull())
}
const sure = async (
  user: ReturnType<typeof open>['user'],
  title: string | RegExp,
  press: string
) => {
  const dialog = await screen.findByRole('dialog', { name: title })
  const words = dialog.textContent
  await user.click(within(dialog).getByRole('button', { name: press }))
  return words
}

describe('a card that waits with a question', () => {
  it('has a button for each option, the recommended one marked, and does not say the question again', async () => {
    things[TASK] = task()
    const { user, posted } = open([asks()])
    const billing = await button('Billing (recommended)')
    expect(buttons()).toEqual([
      'Billing (recommended)',
      'Delivery',
      'Something else…',
      'End the task',
    ])
    expect(screen.getAllByText(/Which email address/)).toHaveLength(1)
    things[TASK] = working()
    await user.click(billing)
    expect(await screen.findByText('Answered. Gantry goes on.')).toBeInTheDocument()
    expect(posted('answer')).toEqual([
      {
        url: TASK,
        stopId: 'stop-1',
        answer: { decision: 'answer', answers: [{ questionId: 'email', text: 'Billing' }] },
      },
    ])
    // Read again: the question is over.
    expect(screen.queryByRole('button', { name: 'Delivery' })).toBeNull()
  })

  it('sends one answer for two presses', async () => {
    things[TASK] = task()
    let answer = (_: object) => {}
    const { posted } = open([asks(), TASK], {
      routes: { 'POST /api/gantry/answer': () => new Promise(done => (answer = done)) as never },
    })
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Delivery/ })).toHaveLength(2))
    const [first, second] = screen.getAllByRole('button', { name: /Delivery/ })
    // Before anything is drawn anew, and from another message about the same task.
    act(() => {
      first?.click()
      first?.click()
      second?.click()
    })
    await waitFor(() => expect(posted('answer').length).toBe(1))
    await act(async () => answer(DONE))
    expect(posted('answer')).toHaveLength(1)
  })

  it('takes other words, and asks before it ends the task', async () => {
    things[TASK] = task()
    const { user, posted } = open([asks()])
    await user.click(await button('Something else…'))
    const own = screen.getByRole('textbox', { name: /Your own answer/ })
    expect(own).toHaveFocus()
    expect(screen.queryByRole('radio')).toBeNull()
    await user.keyboard('Both of them')
    await user.click(screen.getByRole('button', { name: 'Send the answer' }))
    await waitFor(() =>
      expect(posted('answer')[0].answer.answers).toEqual([
        { questionId: 'email', text: 'Both of them' },
      ])
    )
    await user.click(await button('Cancel'))
    await user.click(await button('End the task'))
    expect(posted('answer')).toHaveLength(1)
    await sure(user, 'End this task?', 'End the task')
    await waitFor(() => expect(posted('answer')[1].answer).toEqual({ decision: 'end' }))
  })

  it('says a question that the card does not hold before it takes an answer to it', async () => {
    things[TASK] = task({ stop: stop({ questions: [{ ...EMAIL, text: 'Delete the old rows?' }] }) })
    open([asks()])
    expect(await screen.findByText('Delete the old rows?')).toBeInTheDocument()
  })

  it('has nothing once it is settled, though the task waits with another', async () => {
    things[TASK] = task()
    const { posted } = open([
      asks({ waiting: undefined, status: { label: 'Answered', tone: 'good' } }),
    ])
    await settled(posted)
    expect(buttons()).toEqual([])
  })

  it('tells a refusal in place, and reads what is so now', async () => {
    things[TASK] = task()
    const { user } = open([asks()], {
      routes: {
        'POST /api/gantry/answer': () => {
          things[TASK] = working()
          return errorResponse(409, 'Ben answered first', GANTRY_REFUSED)
        },
      },
    })
    await user.click(await button('Delivery'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ben answered first')
    expect(screen.queryByRole('button', { name: 'Delivery' })).toBeNull()
  })

  it('reads again when the card changes, and when the window comes back', async () => {
    things[TASK] = task()
    const { posted, nudge } = open([asks()])
    await button('Delivery')
    expect(posted('links')).toHaveLength(1)
    things[TASK] = working()
    const answered = asks({ waiting: undefined, status: { label: 'Answered', tone: 'good' } })
    await nudge(message(1, { body: 'the card', card: answered, rev: 9 }))
    expect(await button('Send a note…')).toBeInTheDocument()
    expect(posted('links')).toHaveLength(2)
    act(() => void window.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(posted('links')).toHaveLength(3))
  })
})

describe('the other stops', () => {
  const SCOPE = {
    title: 'Feature for issue 7: Is this what it should build?',
    text: 'A page that lists invoices.',
  }

  it('approves in one press', async () => {
    things[TASK] = task({ stop: approval() })
    const { user, posted } = open([asks(SCOPE)])
    await user.click(await button('Approve'))
    await waitFor(() => expect(posted('answer')[0].answer).toEqual({ decision: 'approve' }))
  })

  it('asks for changes with a note, and never without', async () => {
    things[TASK] = task({ stop: approval() })
    const { user, posted } = open([asks(SCOPE)])
    await user.click(await button('Ask for changes…'))
    const note = screen.getByRole('textbox', { name: 'What should be different?' })
    await user.click(screen.getByRole('button', { name: 'Ask for changes' }))
    expect(note).toHaveFocus()
    expect(note).toBeInvalid()
    expect(posted('answer')).toEqual([])
    await user.type(note, 'Sort it by date')
    await user.click(screen.getByRole('button', { name: 'Ask for changes' }))
    await waitFor(() =>
      expect(posted('answer')[0].answer).toEqual({ decision: 'changes', note: 'Sort it by date' })
    )
  })

  it('says how much money, and asks again', async () => {
    things[TASK] = task({ stop: approval({ moreMoney: '$10.00' }) })
    const { user, posted } = open([TASK])
    await user.click(await button('Approve $10.00 more'))
    expect(posted('answer')).toEqual([])
    await sure(user, 'Let this task spend $10.00 more?', 'Approve $10.00 more')
    await waitFor(() => expect(posted('answer')).toHaveLength(1))
  })

  it('asks again about more money where the sum is not known', async () => {
    things[TASK] = task({ stop: approval({ spendsMore: true }) })
    const { user, posted } = open([TASK])
    await user.click(await button('Approve more money'))
    expect(posted('answer')).toEqual([])
    await sure(user, 'Let this task spend more?', 'Approve more money')
    await waitFor(() => expect(posted('answer')[0].answer).toEqual({ decision: 'approve' }))
  })

  it('has one form for several questions, by keyboard alone', async () => {
    things[TASK] = task({ stop: stop({ questions: [EMAIL, KEEP] }) })
    const { user, posted } = open([asks({ title: 'Fix for issue 41 has 2 questions' })])
    const opener = await button('Answer…')
    opener.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('radio', { name: /Billing/ })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(await button('Answer…')).toHaveFocus()
    await user.keyboard('{Enter} ')
    await user.tab()
    await user.tab()
    await user.tab()
    await user.keyboard('{Enter}')
    // The second has no answer yet, and takes the focus.
    expect(posted('answer')).toEqual([])
    await user.keyboard('A month')
    await user.tab()
    await user.keyboard('{Enter}')
    await waitFor(() =>
      expect(posted('answer')[0].answer.answers).toEqual([
        { questionId: 'email', text: 'Billing' },
        { questionId: 'keep', text: 'A month' },
      ])
    )
  })

  it('is read in Gantry where Gantry says so', async () => {
    things[TASK] = task({ stop: stop({ inGantry: true, decisions: [], detail: null }) })
    open([asks({ text: undefined })])
    expect(await screen.findByRole('link', { name: 'Read it in Gantry' })).toHaveAttribute(
      'href',
      TASK
    )
    expect(buttons()).toEqual([])
  })
})

describe('a pasted link', () => {
  it('shows a task that waits with its question', async () => {
    things[TASK] = task()
    open([`Anyone? ${TASK}?from=mail`])
    expect(await screen.findByText('Which email address should the invoice go to?')).toBeVisible()
    expect(buttons()).toContain('Billing (recommended)')
  })

  it('shows a task at work with its step and cost, takes a note, and ends it', async () => {
    things[TASK] = working()
    const { user, posted } = open([TASK])
    expect(await screen.findByText('$1.84 so far')).toBeInTheDocument()
    await user.click(await button('Send a note…'))
    await user.type(screen.getByRole('textbox', { name: /A note for the agent/ }), 'Use tabs')
    await user.click(screen.getByRole('button', { name: 'Send the note' }))
    await waitFor(() => expect(posted('note')).toEqual([{ url: TASK, text: 'Use tabs' }]))
    await user.click(await button('End the task'))
    await sure(user, 'End this task?', 'End the task')
    await waitFor(() => expect(posted('end')).toEqual([{ url: TASK }]))
  })

  it('shows why a task failed, and starts it again once, for about so much', async () => {
    things[TASK] = failed()
    const { user, posted } = open([TASK], {
      routes: { 'POST /api/gantry/again': { taskUrl: NEW_TASK } },
    })
    expect(await screen.findByText('GitHub did not let it in')).toBeInTheDocument()
    await user.click(await button('Start again'))
    expect(await sure(user, 'Start this task again?', 'Start again')).toContain(costWords(COST))
    expect(await screen.findByRole('link', { name: /Follow it in Gantry/ })).toHaveAttribute(
      'href',
      NEW_TASK
    )
    // Gantry goes on saying that an ended task can be started again.
    expect(screen.queryByRole('button', { name: 'Start again' })).toBeNull()
    expect(posted('again')).toEqual([{ url: TASK }])
  })

  it('leads from a task that is done to its pull request', async () => {
    const pullRequestUrl = 'https://github.com/acme/shop/pull/12'
    things[TASK] = task({
      ...{ state: 'done', stateText: 'Pull request ready', stop: null, pullRequestUrl },
      ...{ canNote: false, canEnd: false },
    })
    open([TASK])
    expect(await screen.findByRole('link', { name: /Review on GitHub/ })).toHaveAttribute(
      'href',
      pullRequestUrl
    )
  })

  it.each([
    [issue(), 'Fix it', 'Fix issue 41 of acme/shop?'],
    [issue({ work: 'feature', category: 'feature' }), 'Build it', 'Build issue 41 of acme/shop?'],
  ])('shows what triage made of an issue, and has it done', async (thing, label, title) => {
    things[ISSUE] = thing
    const { user, posted } = open([ISSUE])
    expect(await screen.findByText('The sum leaves out the delivery.')).toBeInTheDocument()
    await user.click(await button(label))
    expect(await sure(user, title, label)).toContain('about $0.60')
    await waitFor(() => expect(posted('work')).toEqual([{ url: ISSUE }]))
    await user.click(await button('Triage again'))
    await sure(user, /read again/, 'Triage again')
    await waitFor(() => expect(posted('triage')).toEqual([{ url: ISSUE }]))
  })

  it('shows a repository with its versions, and upgrades it to the one that was named', async () => {
    things[REPOSITORY] = repository()
    const { user, posted } = open([REPOSITORY])
    expect(await screen.findByText('On 1.26.0')).toBeInTheDocument()
    await user.click(await button('Upgrade to 1.28.1'))
    await sure(user, 'Upgrade acme/shop to 1.28.1?', 'Upgrade')
    await waitFor(() => expect(posted('upgrade')).toEqual([{ url: REPOSITORY, version: '1.28.1' }]))
  })

  it('asks once for all on the screen, and never for what is off it', async () => {
    things[TASK] = working()
    things[ISSUE] = issue()
    const { posted } = open([TASK, `${ISSUE} ${ADDRESS}/settings`, `\`${REPOSITORY}\``])
    await button('Fix it')
    expect(posted('links')).toEqual([{ urls: [TASK, ISSUE] }])
  })

  it('waits until the message comes on the screen', async () => {
    things[TASK] = working()
    let seen = (_: boolean) => {}
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(tell: (entries: object[]) => void) {
          seen = on => tell([{ isIntersecting: on }])
        }
        observe() {}
        disconnect() {}
      }
    )
    const { posted, sent } = open([TASK])
    await waitFor(() => expect(sent('GET', '/api/gantry/me')).toHaveLength(1))
    await screen.findByLabelText('Asking Gantry')
    expect(posted('links')).toEqual([])
    act(() => seen(true))
    await button('Send a note…')
    act(() => seen(false))
    act(() => void window.dispatchEvent(new Event('visibilitychange')))
    expect(posted('links')).toHaveLength(1)
  })
})

describe('who sees what', () => {
  it('tells a member that an admin can answer', async () => {
    const whyNot = 'An admin can answer this.'
    things[TASK] = task({
      stop: stop({ decisions: [], whyNot }),
      ...{ canNote: false, canEnd: false },
    })
    open([asks()])
    expect(await screen.findByText(whyNot)).toBeInTheDocument()
    expect(buttons()).toEqual([])
  })

  it('offers to connect under what waits, until it is put away for good', async () => {
    const me = status({ state: 'not_connected' })
    const first = open([asks(), asks({ waiting: undefined }), TASK], { me })
    expect(await screen.findAllByRole('button', { name: 'Connect Gantry' })).toHaveLength(2)
    await first.user.click(
      screen.getAllByRole('button', { name: 'Do not offer this again' })[0] as HTMLElement
    )
    expect(screen.queryByRole('button', { name: 'Connect Gantry' })).toBeNull()
    expect(first.posted('links')).toEqual([])
    first.unmount()
    const { sent } = open([asks()], { me })
    await waitFor(() => expect(sent('GET', '/api/gantry/me')).toHaveLength(1))
    expect(screen.queryByRole('button', { name: 'Connect Gantry' })).toBeNull()
  })

  it.each<[string, Parameters<typeof open>[1]]>([
    ['cannot be read', {}],
    ['gets no answer', { routes: { 'POST /api/gantry/links': () => errorResponse(502, 'Away') } }],
  ])('leaves the card and the link alone when it %s', async (_, how) => {
    const { posted } = open([asks(), TASK], how)
    await settled(posted)
    expect(buttons()).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each<[string, (string | MessageCard)[], Parameters<typeof open>[1]]>([
    ['a guest', [asks(), TASK], { role: 'guest' }],
    ['a conversation without a link', ['Good morning'], {}],
  ])('asks nothing for %s', async (_, held, how) => {
    const { fetchMock } = open(held, how)
    await messages()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/gantry'))).toBe(false)
  })

  it('leaves Fling out of cards, as before', async () => {
    const { fetchMock } = open([asks({ url: 'https://pitch.flings.example.com/' })], {
      domains: ['messaging', FLING_ID],
    })
    await messages()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/fling'))).toBe(false)
  })
})

describe('which links are Gantry’s', () => {
  it.each([
    [`${TASK}/?a=1#b`, TASK],
    [ISSUE, ISSUE],
    [REPOSITORY, REPOSITORY],
    [`${ADDRESS}/tasks/new`, null],
    [`${ADDRESS}/organisations/acme`, null],
    [`${ADDRESS}/organisations/acme/shop/issues`, null],
    [TASK.replace('https://', 'https://me:pw@'), null],
    [TASK.replace('.com', '.com.evil.test'), null],
    ['not a link', null],
  ])('%s', (href, expected) => {
    expect(gantryLink(href, ADDRESS)).toBe(expected)
  })
})
