/** The workspace's own emoji: drawn in messages and reactions, offered, and added from files and from Slack. */
import { renderWithProviders, stubFetch } from '@rocketflare/kit-testkit/integration'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { zipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmojiText } from '@/messaging/ui/custom-emoji/EmojiImage'
import { isAnimated, readPicture } from '@/messaging/ui/custom-emoji/pictures'
import { batches } from '@/messaging/ui/custom-emoji/pile'
import { openZip } from '@/messaging/ui/custom-emoji/zip'
import { API, BASE, message, said, show, typeIn, uuid } from './harness'

const EMOJI = `${API}/emoji`
const own = (n: number, name: string, canRemove = false) => ({
  id: uuid(700_000 + n),
  name,
  addedBy: { id: uuid(900_010), name: 'Sam Other' },
  canRemove,
})
const PARROT = own(1, 'party-parrot', true)
const SHIPIT = own(2, 'shipit')
const list = (items = [PARROT, SHIPIT], canAdd = true) => ({ items, canAdd })

const GIF = new Uint8Array([71, 73, 70, 56, 57, 97, 1, 0, 1, 0])
const gif = (name: string) => new File([GIF], name, { type: 'image/gif' })

const hidden = { hidden: true }
const box = () => screen.findByRole('combobox', { name: 'Message #general' })
const sentBody = (init: RequestInit | undefined) => JSON.parse(String(init?.body))

async function openWindow(view: ReturnType<typeof show>) {
  await screen.findByText('message 1')
  await view.user.click(screen.getByRole('button', { name: 'Add reaction' }))
  await view.user.click(await screen.findByRole('button', { name: 'Add emoji', ...hidden }))
  await screen.findByRole('button', { name: 'From Slack', ...hidden })
}
const choose = (...files: File[]) =>
  fireEvent.change(screen.getByTestId('emoji-files'), { target: { files } })
const nameOf = (file: string) =>
  screen.findByRole('textbox', { name: `Name for ${file}`, ...hidden })

afterEach(() => vi.unstubAllGlobals())

describe('custom emoji', () => {
  it('R4 a message draws the workspace’s names, not in code, a link or a time', async () => {
    show({
      items: [
        message(1, {
          body: 'go :party-parrot: at 10:shipit:45 `:shipit:` https://x.test/:shipit: :nobody:',
        }),
      ],
      routes: { [`GET ${EMOJI}`]: list() },
    })
    const picture = await screen.findByRole('img', { name: ':party-parrot:' })
    expect(picture).toHaveAttribute('src', `${EMOJI}/${PARROT.id}/picture`)
    expect(screen.queryByRole('img', { name: ':shipit:' })).not.toBeInTheDocument()
    expect(screen.getByText(/:nobody:/)).toBeInTheDocument()
  })

  it('R4 many rows ask for the list once', async () => {
    const { sent } = show({
      items: [1, 2, 3, 4, 5].map(n => message(n, { body: `n${n} :shipit:` })),
      routes: { [`GET ${EMOJI}`]: list() },
    })
    expect(await screen.findAllByRole('img', { name: ':shipit:' })).toHaveLength(5)
    expect(sent('GET', EMOJI)).toHaveLength(1)
  })

  it('R4 a reaction with one is its picture, and one since removed its words', async () => {
    show({
      items: [
        message(1, {
          reactions: [
            { emoji: ':shipit:', count: 1, mine: false, names: ['Sam Other'] },
            { emoji: ':gone:', count: 1, mine: false, names: ['Sam Other'] },
          ],
        }),
      ],
      routes: { [`GET ${EMOJI}`]: list() },
    })
    const chip = await screen.findByRole('button', { name: /^:shipit: 1/ })
    expect(await within(chip).findByRole('img', { name: ':shipit:' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^:gone: 1/ })).toHaveTextContent(':gone:')
  })

  it('R4 the picker finds one by name and reacts with its words', async () => {
    const url = `${BASE}/messages/${uuid(1)}/reactions`
    const view = show({
      items: [message(1)],
      routes: { [`GET ${EMOJI}`]: list(), [`PUT ${url}`]: message(1, { rev: 2 }) },
    })
    await screen.findByText('message 1')
    await view.user.click(screen.getByRole('button', { name: 'Add reaction' }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search emoji', ...hidden }), {
      target: { value: 'ship' },
    })
    await view.user.click(await screen.findByRole('button', { name: 'shipit', ...hidden }))
    await waitFor(() => expect(view.sent('PUT', url)).toHaveLength(1))
    expect(sentBody(view.sent('PUT', url)[0]?.[1])).toEqual({ emoji: ':shipit:', on: true })
  })

  it('R4 typing :par offers the workspace’s first and writes its name', async () => {
    show({ items: [message(1)], routes: { [`GET ${EMOJI}`]: list() } })
    const field = await box()
    typeIn(field, ':par')
    const offered = await screen.findByRole('listbox', { name: 'Emoji' })
    await waitFor(() =>
      expect(within(offered).getAllByRole('option')[0]).toHaveTextContent(':party-parrot:')
    )
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(said(field)).toBe(':party-parrot: ')
  })

  it('R1 a guest sees the pictures and is not offered to add any', async () => {
    const { user } = show({
      role: 'guest',
      items: [message(1, { body: 'hi :shipit:' })],
      routes: { [`GET ${EMOJI}`]: list([{ ...SHIPIT, addedBy: null }] as never, false) },
    })
    await screen.findByRole('img', { name: ':shipit:' })
    await user.click(screen.getByRole('button', { name: 'Add reaction' }))
    await screen.findByRole('button', { name: 'shipit', ...hidden })
    expect(screen.queryByRole('button', { name: 'Add emoji', ...hidden })).not.toBeInTheDocument()
  })

  it('R1 a member removes only what they may, after being asked', async () => {
    const gone = `${EMOJI}/${PARROT.id}`
    const view = show({
      items: [message(1)],
      routes: {
        [`GET ${EMOJI}`]: list(),
        [`DELETE ${gone}`]: () => new Response(null, { status: 204 }),
      },
    })
    await openWindow(view)
    await view.user.click(screen.getByRole('button', { name: 'In this workspace', ...hidden }))
    expect(
      screen.queryByRole('button', { name: 'Remove :shipit:', ...hidden })
    ).not.toBeInTheDocument()
    await view.user.click(screen.getByRole('button', { name: 'Remove :party-parrot:', ...hidden }))
    expect(view.sent('DELETE', gone)).toHaveLength(0)
    await view.user.click(screen.getByRole('button', { name: 'Remove', ...hidden }))
    await waitFor(() => expect(view.sent('DELETE', gone)).toHaveLength(1))
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Remove :party-parrot:', ...hidden })
      ).not.toBeInTheDocument()
    )
  })

  it('R2 files are named after themselves, checked, and added together; a refused one stays', async () => {
    const view = show({
      items: [message(1)],
      routes: {
        [`GET ${EMOJI}`]: list(),
        [`POST ${EMOJI}`]: (init: RequestInit | undefined) => ({
          items: sentBody(init).items.map((one: { name: string }) => ({
            name: one.name,
            refused: one.name === 'late' ? 'name_taken' : null,
          })),
        }),
      },
    })
    await openWindow(view)
    choose(
      gif('Party Dog.gif'),
      gif('shipit.gif'),
      gif('tada.gif'),
      gif('late.gif'),
      gif('x.gif'),
      new File(['hello'], 'notes.png', { type: 'image/png' })
    )
    expect(await nameOf('Party Dog.gif')).toHaveValue('party-dog')
    expect(await screen.findByText('This name is taken')).toBeInTheDocument()
    await screen.findByText('A standard emoji has this name')
    expect(screen.getByText('Not a PNG, GIF, JPEG or WebP picture')).toBeInTheDocument()
    expect(screen.getByText(/Use 2 to 50 small letters/)).toBeInTheDocument()
    fireEvent.change(await nameOf('x.gif'), { target: { value: 'party-dog' } })
    expect(screen.getByText('Twice in this pile')).toBeInTheDocument()
    fireEvent.change(await nameOf('x.gif'), { target: { value: 'ex' } })
    await view.user.click(screen.getByRole('button', { name: 'Add 3 emoji', ...hidden }))
    expect(await screen.findByText('Added 2 emoji.')).toBeInTheDocument()
    expect(sentBody(view.sent('POST', EMOJI)[0]?.[1]).items.map((i: { name: string }) => i.name)) //
      .toEqual(['party-dog', 'late', 'ex'])
    expect(screen.queryByRole('textbox', { name: 'Name for Party Dog.gif', ...hidden })) //
      .not.toBeInTheDocument()
    expect(await nameOf('late.gif')).toHaveAttribute('aria-invalid', 'true')
    await view.user.click(screen.getByRole('button', { name: 'Leave out late.gif', ...hidden }))
    expect(screen.queryByRole('textbox', { name: 'Name for late.gif', ...hidden })) //
      .not.toBeInTheDocument()
  })

  it('R2 a zip gives its pictures and says how many it left out', async () => {
    const zipped = zipSync({
      'set/blob-cat.gif': GIF,
      'set/readme.txt': new Uint8Array([1]),
      'set/huge.png': new Uint8Array(600 * 1024),
      '__MACOSX/set/blob-cat.gif': GIF,
      'set/.hidden.gif': GIF,
    })
    const file = new File([zipped], 'set.zip')
    const opened = await openZip(file)
    expect(opened.files.map(one => one.name)).toEqual(['blob-cat.gif'])
    expect(opened.left).toBe(2)
    const view = show({ items: [message(1)], routes: { [`GET ${EMOJI}`]: list() } })
    await openWindow(view)
    choose(file)
    expect(await nameOf('blob-cat.gif')).toHaveValue('blob-cat')
    expect(screen.getByText(/2 files were left out/)).toBeInTheDocument()
  })

  it('R2 a large still picture is made small, keeping its shape; an animated one is sent as it is', async () => {
    const drawn = vi.fn()
    vi.stubGlobal('createImageBitmap', async () => ({ width: 512, height: 256, close() {} }))
    const canvas = HTMLCanvasElement.prototype
    vi.spyOn(canvas, 'getContext').mockReturnValue({ drawImage: drawn } as never)
    vi.spyOn(canvas, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA')
    const jpeg = new File([new Uint8Array([255, 216, 255, 0])], 'a.jpg')
    expect(await readPicture(jpeg)).toEqual({ data: 'AAAA', type: 'image/png', problem: null })
    expect(drawn.mock.calls[0]?.slice(1)).toEqual([0, 0, 128, 64])
    expect((await readPicture(gif('a.gif'))).type).toBe('image/gif')
    expect(drawn).toHaveBeenCalledTimes(1)
    const chunk = (name: string) => [0, 0, 0, 0, ...Buffer.from(name), 0, 0, 0, 0]
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('acTL')])
    expect(isAnimated('image/png', png)).toBe(true)
    vi.restoreAllMocks()
  })

  it('R2 pictures go in batches by number and by size', () => {
    expect(batches([...Array(45).keys()]).map(one => one.length)).toEqual([20, 20, 5])
    expect(batches([500_000, 500_000, 300_000], n => n).map(one => one.length)).toEqual([1, 2])
  })

  it('R3 Slack’s are listed with a token that is let go, and the ticked ones imported', async () => {
    const at = (name: string) => `https://emoji.slack-edge.com/T1/${name}.gif`
    const view = show({
      items: [message(1)],
      routes: {
        [`GET ${EMOJI}`]: list(),
        [`POST ${EMOJI}/slack/list`]: {
          items: ['shipit', 'blob', 'cat'].map(name => ({ name, url: at(name) })),
          left: 2,
        },
        [`POST ${EMOJI}/slack/import`]: {
          items: [{ name: 'blob', refused: 'not_fetched' }],
        },
      },
    })
    await openWindow(view)
    await view.user.click(screen.getByRole('button', { name: 'From Slack', ...hidden }))
    const token = screen.getByLabelText('Slack token')
    expect(token).toHaveAttribute('type', 'password')
    expect(token).toHaveAttribute('autocomplete', 'off')
    expect(screen.getByText('Echo uses it once and does not keep it.')).toBeInTheDocument()
    fireEvent.change(token, { target: { value: 'xoxp-1234567890-abc' } })
    await view.user.click(screen.getByRole('button', { name: 'See the emoji', ...hidden }))
    const tick = (name: string) =>
      screen.getByRole('checkbox', { name: new RegExp(`:${name}:`), ...hidden })
    expect(await screen.findByText(/3 from Slack/)).toBeInTheDocument()
    expect(screen.queryByDisplayValue('xoxp-1234567890-abc')).not.toBeInTheDocument()
    expect(tick('shipit')).not.toBeChecked()
    expect(tick('shipit')).toBeDisabled()
    await view.user.click(screen.getByRole('button', { name: 'Tick none', ...hidden }))
    expect(tick('blob')).not.toBeChecked()
    await view.user.click(tick('blob'))
    await view.user.click(screen.getByRole('button', { name: 'Import 1 emoji', ...hidden }))
    expect(await screen.findByText('Slack did not send this picture')).toBeInTheDocument()
    expect(sentBody(view.sent('POST', `${EMOJI}/slack/import`)[0]?.[1])).toEqual({
      items: [{ name: 'blob', url: at('blob') }],
    })
  })
})

describe('standard emoji beside them', () => {
  it.each([
    ['ship it 🎉 now', ['🎉']],
    ['👍🏽👩‍💻🇬🇧 and 1️⃣ and ❤️', ['👍🏽👩‍💻🇬🇧', '1️⃣', '❤️']],
    ['call 12 #3 at 10:30, Echo™ *', []],
  ])('R4 %s has its emoji drawn larger, and the words as they are', (text, larger) => {
    stubFetch({ [EMOJI]: list([]) })
    const { container } = renderWithProviders(
      <p data-testid="words">
        <EmojiText text={text} />
      </p>
    )
    const words = within(container).getByTestId('words')
    expect(words.textContent).toBe(text)
    expect([...words.querySelectorAll('.emoji')].map(one => one.textContent)).toEqual(larger)
  })

  it('R4 the message box draws them larger too, not in code, and sends the words as typed', async () => {
    const view = show({ items: [message(1)] })
    const field = await box()
    await typeIn(field, 'done 🎉 `in 🚀 code` ok')
    const larger = () => [...field.querySelectorAll('.emoji')].map(one => one.textContent)
    await waitFor(() => expect(larger()).toEqual(['🎉']))
    await view.user.keyboard('{Enter}')
    const posts = () => view.sent('POST', `${BASE}/messages`)
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(sentBody(posts()[0]?.[1]).body).toBe('done 🎉 `in 🚀 code` ok')
  })
})

describe('in the message box', () => {
  const drawn = (field: HTMLElement) =>
    [...field.querySelectorAll('img[data-emoji]')].map(one => one.getAttribute('data-emoji'))
  const open = async (routes = {}) => {
    const view = show({ items: [message(1)], routes: { [`GET ${EMOJI}`]: list(), ...routes } })
    return { ...view, field: await box() }
  }
  const posts = (view: { sent: ReturnType<typeof show>['sent'] }) =>
    view.sent('POST', `${BASE}/messages`)

  it('R4 one that is chosen is a picture there, and is sent as its name', async () => {
    const view = await open()
    typeIn(view.field, 'go :part')
    await screen.findByRole('option', { name: /:party-parrot:/ })
    await view.user.keyboard('{Enter}')
    await waitFor(() => expect(drawn(view.field)).toEqual(['party-parrot']))
    expect(view.field.querySelector('img[data-emoji]')).toHaveAttribute(
      'src',
      expect.stringContaining(PARROT.id)
    )
    typeIn(view.field, 'on')
    await view.user.keyboard('{Enter}')
    await waitFor(() => expect(posts(view)).toHaveLength(1))
    expect(sentBody(posts(view)[0]?.[1]).body).toBe('go :party-parrot: on')
  })

  it('R4 one typed out is a picture too, alone it can be sent, and a word against it is kept apart', async () => {
    const view = await open()
    typeIn(view.field, ':shipit:')
    await waitFor(() => expect(drawn(view.field)).toEqual(['shipit']))
    typeIn(view.field, 'now :nobody: `:shipit:` 10:shipit:')
    expect(drawn(view.field)).toEqual(['shipit'])
    await view.user.keyboard('{Enter}')
    await waitFor(() => expect(posts(view)).toHaveLength(1))
    expect(sentBody(posts(view)[0]?.[1]).body).toBe(':shipit: now :nobody: `:shipit:` 10:shipit:')
    typeIn(view.field, ':shipit:')
    await view.user.keyboard('{Enter}')
    await waitFor(() => expect(posts(view)).toHaveLength(2))
    expect(sentBody(posts(view)[1]?.[1]).body).toBe(':shipit:')
  })
})
