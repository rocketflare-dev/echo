/** The rich message box, and messages drawn as they were formatted. */
import { jsonResponse } from '@rocketflare/kit-testkit/integration'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { TextSelection } from '@tiptap/pm/state'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toDoc, toDraft } from '@/messaging/ui/editor/body'
import {
  BASE,
  body,
  editorOf,
  message,
  messages,
  mine,
  pressEnter,
  said,
  show,
  typeIn,
} from './harness'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

const box = () => screen.findByRole('combobox', { name: 'Message #general' })
const routes = {
  [`POST ${BASE}/messages`]: (init: RequestInit | undefined) =>
    jsonResponse({ ...mine(5, body(init)), notInChannel: [] }, 201),
}
const shiftEnter = (field: HTMLElement) =>
  fireEvent.keyDown(field, { key: 'Enter', shiftKey: true })

describe('writing', () => {
  it('R1 marks turn into formatting as they are typed, and are sent as marks', async () => {
    const { sent } = show({ routes })
    const field = await box()
    typeIn(field, 'a *big* and _small_ `x = 1` ~no~ snake_case 2*3*4 **two**')
    expect(field.querySelector('strong')).toHaveTextContent('big')
    expect(field.querySelector('em')).toHaveTextContent('small')
    expect(field.querySelector('code')).toHaveTextContent('x = 1')
    expect(field.querySelector('s')).toHaveTextContent('no')
    pressEnter(field)
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe(
      'a *big* and _small_ `x = 1` ~no~ snake_case 2*3*4 *two*'
    )
    expect(said(field)).toBe('')
  })

  it('R1 Shift+Enter adds a line or the next item, an empty item ends the list, and Enter sends', async () => {
    const { sent } = show({ routes })
    const field = await box()
    typeIn(field, 'Bring')
    shiftEnter(field)
    typeIn(field, '- bread')
    shiftEnter(field)
    typeIn(field, 'milk')
    shiftEnter(field)
    shiftEnter(field)
    typeIn(field, 'thanks')
    expect(within(field).getAllByRole('listitem')).toHaveLength(2)
    pressEnter(field)
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe(
      'Bring\n- bread\n- milk\nthanks'
    )
  })

  it('R1 the buttons format, say whether they are on, and can be put away', async () => {
    const { user } = show({ routes })
    const field = await box()
    typeIn(field, 'plain ')
    await user.click(screen.getByRole('button', { name: 'Bold' }))
    expect(screen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true')
    typeIn(field, 'loud')
    expect(field.querySelector('strong')).toHaveTextContent('loud')
    await user.click(screen.getByRole('button', { name: 'Formatting' }))
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
    expect(said(field)).toBe('plain loud')
  })

  it('a list with nothing in it cannot be sent', async () => {
    const { sent } = show({ routes })
    const field = await box()
    typeIn(field, '- ')
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
    pressEnter(field)
    expect(sent('POST', `${BASE}/messages`)).toHaveLength(0)
  })

  it('pasted text keeps its lines, and marks in it stay words', async () => {
    const { sent } = show({ routes })
    const field = await box()
    fireEvent.paste(field, {
      clipboardData: {
        files: [],
        types: ['text/plain'],
        getData: (type: string) => (type === 'text/plain' ? 'one *x*\n\n- two' : ''),
      },
    })
    expect(said(field)).toBe('one *x*\n\n- two')
    pressEnter(field)
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe('one \\*x\\*\n\n\\- two')
  })
})

describe('a link with words of its own', () => {
  const select = (field: HTMLElement, from: number, to: number) =>
    act(() => {
      const { view } = editorOf(field)
      const at = view.state.selection.constructor as typeof TextSelection
      view.dispatch(view.state.tr.setSelection(at.create(view.state.doc, from + 1, to + 1)))
    })
  const paste = (field: HTMLElement, text: string, html = '') =>
    fireEvent.paste(field, {
      clipboardData: {
        files: [],
        types: html ? ['text/plain', 'text/html'] : ['text/plain'],
        getData: (type: string) =>
          type === 'text/plain' ? text : type === 'text/html' ? html : '',
      },
    })
  const bodySent = async (sent: ReturnType<typeof show>['sent']) => {
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    return body(sent('POST', `${BASE}/messages`)[0]?.[1]).body
  }

  it('an address pasted over words is where they lead', async () => {
    const { sent } = show({ routes })
    const field = await box()
    typeIn(field, 'read the notes')
    select(field, 5, 14)
    paste(field, 'https://a.test/x_y')
    expect(field.querySelector('a')).toHaveTextContent('the notes')
    pressEnter(field)
    expect(await bodySent(sent)).toBe('read [the notes](https://a.test/x_y)')
  })

  it('is asked for by its button, changed and removed', async () => {
    const { user, sent } = show({ routes })
    const field = await box()
    typeIn(field, 'see ')
    await user.click(screen.getByRole('button', { name: 'Link' }))
    let dialog = await screen.findByRole('dialog', { name: 'Add a link' })
    await waitFor(() => expect(within(dialog).getByLabelText('Words')).toHaveFocus())
    await user.type(within(dialog).getByLabelText('Words'), 'the plan')
    await user.type(within(dialog).getByLabelText('Address'), 'javascript:x')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Write a web address')
    await user.clear(within(dialog).getByLabelText('Address'))
    await user.type(within(dialog).getByLabelText('Address'), 'a.test/plan{Enter}')
    expect(field.querySelector('a')).toHaveAttribute('href', 'https://a.test/plan')
    expect(sent('POST', `${BASE}/messages`)).toHaveLength(0)

    await waitFor(() => expect(field).toHaveFocus())
    select(field, 6, 6)
    await user.click(screen.getByRole('button', { name: 'Link' }))
    dialog = await screen.findByRole('dialog', { name: 'Change link' })
    await waitFor(() => expect(within(dialog).getByLabelText('Address')).toHaveFocus())
    expect(within(dialog).getByLabelText('Address')).toHaveValue('https://a.test/plan')
    await user.click(within(dialog).getByRole('button', { name: 'Remove link' }))
    expect(field.querySelector('a')).toBeNull()
    expect(said(field)).toBe('see the plan')
  })

  it('is made as its marks are typed; what follows is not in it', async () => {
    const { sent } = show({ routes })
    const field = await box()
    typeIn(field, '[plan](https://a.test) ok [https://bank.test](https://evil.test)')
    expect(field.querySelectorAll('a')).toHaveLength(1)
    pressEnter(field)
    expect(await bodySent(sent)).toMatch(/^\[plan\]\(https:\/\/a\.test\) ok /)
  })

  it('comes with text pasted from a page, where it leads to the web', async () => {
    const { sent } = show({ routes })
    const field = await box()
    paste(
      field,
      'x',
      '<p><a href="https://a.test/n">notes</a> <a href="javascript:x">bad</a> <a href="https://evil.test">https://bank.test</a></p>'
    )
    pressEnter(field)
    expect(await bodySent(sent)).toBe('[notes](https://a.test/n) bad https://bank.test')
  })

  it('is drawn as its words, and says where it leads', async () => {
    show({ items: [message(1, { body: 'see [the notes](https://a.test/n)' })] })
    const link = within(await messages()).getByRole('link', { name: 'the notes' })
    expect(link).toHaveAttribute('href', 'https://a.test/n')
    expect(link).toHaveAttribute('title', 'https://a.test/n')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })
})

describe('emoji by name', () => {
  it('R2 two letters offer some; Enter picks and does not send', async () => {
    const { sent } = show({ routes })
    const field = await box()
    typeIn(field, 'done :tad')
    await screen.findByRole('option', { name: /:tada:/ })
    pressEnter(field)
    expect(said(field)).toBe('done \u{1f389} ')
    expect(sent('POST', `${BASE}/messages`)).toHaveLength(0)
  })

  it('R2 a closed name turns into its emoji; a time and an unknown name do not', async () => {
    show()
    const field = await box()
    typeIn(field, ':ta')
    await screen.findByRole('option', { name: /:tada:/ })
    typeIn(field, 'da: at 10:30:15 :nosuch:')
    expect(said(field)).toBe('\u{1f389} at 10:30:15 :nosuch:')
  })

  it('a face turns as it is typed, and Backspace gives it back', async () => {
    show()
    const field = await box()
    typeIn(field, 'hi :)')
    expect(said(field)).toBe('hi \u{1f642}')
    typeIn(field, ' :D')
    expect(said(field)).toBe('hi \u{1f642} :D')
    typeIn(field, ' ')
    expect(said(field)).toBe('hi \u{1f642} \u{1f604} ')
    fireEvent.keyDown(field, { key: 'Backspace' })
    expect(said(field)).toBe('hi \u{1f642} :D ')
  })

  it('no face in code, a time, an address or a word', async () => {
    show()
    const field = await box()
    const words = 'f(x:) at 10:30 http://a.test `:) '
    typeIn(field, words)
    expect(said(field)).toBe(words)
  })

  it('a message sent on its last face sends the emoji', async () => {
    const { sent } = show({ routes })
    const field = await box()
    typeIn(field, 'great :D')
    pressEnter(field)
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(body(sent('POST', `${BASE}/messages`)[0]?.[1]).body).toBe('great \u{1f604}')
  })

  it('R2 the picker finds any emoji by name', async () => {
    const { user } = show()
    await box()
    await user.click(screen.getByRole('button', { name: 'Add an emoji' }))
    await user.type(await screen.findByRole('searchbox', { name: 'Search emoji' }), 'flamingo')
    expect(await screen.findByRole('button', { name: 'flamingo' })).toBeVisible()
  })

  it('an emoji typed in the picker goes in the message, and does not send it', async () => {
    const { user, sent } = show({ routes })
    const field = await box()
    typeIn(field, 'hi ')
    await user.click(screen.getByRole('button', { name: 'Add an emoji' }))
    await user.type(await screen.findByRole('textbox', { name: 'Any emoji' }), '\u{1f9a9}{Enter}')
    await waitFor(() => expect(said(field)).toBe('hi \u{1f9a9}'))
    expect(sent('POST', `${BASE}/messages`)).toHaveLength(0)
  })
})

describe('reading', () => {
  it('R1 a message is drawn as it was formatted, and never as HTML', async () => {
    show({
      items: [
        message(1, {
          body: '*Plan*\n1. go\n2. stop\n> said <i>she</i>\n```\n*raw*\n  x\n```\n<b>end</b>',
        }),
      ],
    })
    const list = await messages()
    expect(within(list).getByText('Plan').tagName).toBe('STRONG')
    expect(within(list).getByText('stop').closest('ol')).toBeInTheDocument()
    expect(within(list).getByText('said <i>she</i>').closest('blockquote')).toBeInTheDocument()
    expect(list.querySelector('pre')?.textContent).toBe('*raw*\n  x')
    expect(within(list).getByText('<b>end</b>')).toBeVisible()
  })

  it('an older message opened to edit and saved unchanged is not saved', async () => {
    const { sent } = show({ items: [mine(1, { body: 'a *b c* d_e \\ -x' })] })
    fireEvent.click(await screen.findByRole('button', { name: 'Edit message' }))
    pressEnter(await screen.findByRole('combobox', { name: 'Edit your message' }))
    expect(sent('PATCH', `${BASE}/messages/${message(1).id}`)).toHaveLength(0)
  })
})

it('the box holds any message and gives it back', () => {
  const bodies = [
    '',
    'a',
    '\n\na\n',
    '- a\n- *b*\n\n3. c\n> q\n> r',
    '```\na\n\nb\n```',
    '`a` _b *c*_ <@echo>',
    'see *[the _n_](https://a.test/A_(b))*, [x](http://b.test)',
  ]
  for (const one of bodies) expect(toDraft(toDoc(one, [])).body).toBe(one)
})

it('a message is changed in the message box, marked in the list, and the draft comes back', async () => {
  const { user } = show({ items: [mine(1, { body: 'first *words*' })] })
  typeIn(await box(), 'half a thought')
  fireEvent.click(await screen.findByRole('button', { name: 'Edit message' }))
  const edit = await screen.findByRole('combobox', { name: 'Edit your message' })
  expect(said(edit)).toBe('first words')
  expect(screen.queryByRole('combobox', { name: 'Message #general' })).not.toBeInTheDocument()
  const row = within(await messages())
    .getByText('words')
    .closest('li')
  expect(row).toHaveAttribute('data-editing')
  await user.click(screen.getByRole('button', { name: 'Cancel editing' }))
  expect(said(await box())).toBe('half a thought')
  expect(await box()).toHaveFocus()
  expect(row).not.toHaveAttribute('data-editing')
})
