/**
 * Files in messages: choosing, uploading, sending and showing them, over a fake of the kit's three
 * upload calls. Who may read a file is the server's to prove.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { jsonResponse } from '@rocketflare/kit-testkit/integration'
import {
  fileUrl,
  MESSAGE_FILE_MAX_BYTES,
  type MessageFile,
  SHOWN_IMAGE_MAX_BYTES,
} from '@rocketflare/shared/files/index'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { imageBox, stripBox } from '@/messaging/ui/files/MessageFiles'
import { pastedFiles } from '@/messaging/ui/files/paste'
import {
  API,
  BASE,
  body,
  message,
  mine,
  rootWith,
  said,
  show,
  thread,
  uuid,
  write,
} from './harness'

const MB = 1024 * 1024

const file = (name: string, type = 'application/pdf', size = 2000) => {
  const made = new File(['x'], name, { type })
  Object.defineProperty(made, 'size', { value: size })
  return made
}

const shared = (n: number, patch: Partial<MessageFile> = {}): MessageFile => ({
  id: uuid(700_000 + n),
  name: 'report.pdf',
  contentType: 'application/pdf',
  sizeBytes: 2000,
  width: null,
  height: null,
  ...patch,
})
const picture = (n = 1) =>
  shared(n, { name: 'shot.png', contentType: 'image/png', width: 1200, height: 600 })

/** The upload calls: each confirms as soon as it is asked, unless held or told to fail. */
function storage({ hold = false, fail = 0 } = {}) {
  const asked: { name: string; fields: Record<string, unknown> }[] = []
  const waiting: (() => void)[] = []
  let failures = fail
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname
    if (path === '/api/uploads') {
      const request = JSON.parse(String(init?.body))
      asked.push(request)
      return jsonResponse(
        {
          uploadId: uuid(800_000 + asked.length),
          method: 'PUT',
          url: `http://localhost/store/${asked.length}`,
          headers: {},
          expiresAt: new Date(Date.now() + 60_000),
        },
        201
      )
    }
    if (path.startsWith('/store/')) {
      if (hold) await new Promise<void>(resolve => waiting.push(resolve))
      if (failures-- > 0) return new Response(null, { status: 500 })
      return new Response(null, { status: 200 })
    }
    const confirm = /^\/api\/uploads\/(.+)\/confirm$/.exec(path)
    if (confirm) {
      const n = Number(confirm[1]?.slice(-3))
      const { fields, contentType } = asked[n - 1] as unknown as {
        fields: { name: string }
        contentType: string
      }
      const { name } = fields
      return jsonResponse(shared(n, { name, contentType }), 201)
    }
    return inner(input, init)
  })
  const finish = () =>
    act(async () => {
      for (const done of waiting.splice(0)) done()
    })
  return { asked, finish }
}

/** The server's answer to a send: the files it was asked to attach. */
const saves = (files: MessageFile[]) => ({
  [`POST ${BASE}/messages`]: (_url: URL, init?: RequestInit) =>
    jsonResponse(
      {
        ...mine(5, { body: body(init).body, clientId: body(init).clientId, files }),
        notInChannel: [],
      },
      201
    ),
})

const box = () => screen.findByRole('combobox', { name: 'Message #general' })
const pane = () => screen.getByTestId('message-scroll')
const dragged = (files: File[]) => ({ dataTransfer: { types: ['Files'], files } })
const toSend = () => screen.findByRole('list', { name: 'Files to send' })
const attach = (files: File[], at = 0) =>
  fireEvent.change(screen.getAllByTestId('file-input')[at] as HTMLElement, { target: { files } })
const sendButton = () => screen.getByRole('button', { name: 'Send message' })
const ready = () => screen.findByText('Ready to send')

describe('Add to Knowledge base', () => {
  const answers = (state: object) => {
    const path = `${API}/files/${uuid(700_001)}/knowledge`
    const now = { readers: 'conversation', documentId: null, mayRemove: false, ...state }
    return { [`GET ${path}`]: now, [`POST ${path}`]: { ...now, added: true } }
  }
  const offered = (name = 'report.pdf') => `Add ${name} to Knowledge base`

  it('R2: is offered on each document sent, and never on a picture or a file nothing can read', async () => {
    show({
      items: [
        message(1, {
          files: [
            shared(1),
            picture(2),
            shared(3, { name: 'a.zip', contentType: 'application/zip' }),
          ],
        }),
      ],
    })
    expect(await screen.findByRole('button', { name: offered() })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /to Knowledge base$/ })).toHaveLength(1)
  })

  it('R3: says who will find it, and adds it', async () => {
    const { user } = show({
      items: [message(1, { files: [shared(1)] })],
      routes: answers({ added: false }),
    })
    await user.click(await screen.findByRole('button', { name: offered() }))
    const dialog = await screen.findByRole('dialog')
    expect(
      await within(dialog).findByText(/^Only the people in this conversation/)
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('R2: opens the one already there', async () => {
    const { user } = show({
      items: [message(1, { files: [shared(1)] })],
      routes: answers({ added: true, documentId: uuid(5) }),
    })
    await user.click(await screen.findByRole('button', { name: offered() }))
    expect(await screen.findByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      `/documents/${uuid(5)}`
    )
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull()
  })

  it('R4: says what is too large, and how large it may be', async () => {
    const { user } = show({ items: [message(1, { files: [shared(1, { sizeBytes: 26 * MB })] })] })
    await user.click(await screen.findByRole('button', { name: offered() }))
    expect(await screen.findByText(/takes files up to 25/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull()
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('files in messages', () => {
  it('R1 a file dropped on the conversation is shown with a drop state, then sent with no text', async () => {
    const files = [shared(1, { name: 'notes.pdf' })]
    const { sent, user } = show({ items: [message(1)], routes: saves(files) })
    const store = storage()
    await box()

    fireEvent.dragEnter(pane(), dragged([]))
    expect(screen.getByText('Drop files to share in #general')).toBeInTheDocument()
    fireEvent.drop(pane(), dragged([file('notes.pdf')]))
    expect(screen.queryByText('Drop files to share in #general')).not.toBeInTheDocument()

    expect(within(await toSend()).getByText('notes.pdf')).toBeInTheDocument()
    await ready()
    expect(store.asked[0]).toMatchObject({
      target: 'messaging.file',
      name: 'notes.pdf',
      fields: { name: 'notes.pdf' },
    })
    await user.click(sendButton())

    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(JSON.parse(String(sent('POST', `${BASE}/messages`)[0]?.[1]?.body))).toMatchObject({
      body: '',
      fileIds: [uuid(700_001)],
    })
    expect(screen.queryByRole('list', { name: 'Files to send' })).not.toBeInTheDocument()
    const link = await screen.findByRole('link', { name: /notes\.pdf/ })
    expect(link).toHaveAttribute('href', fileUrl(uuid(700_001)))
    expect(link).toHaveAttribute('download', 'notes.pdf')
    expect(link).toHaveTextContent('PDF')
  })

  it('R1 an image shows inline with its space kept, and opens large until Escape', async () => {
    const image = picture()
    show({ items: [message(1, { body: '', files: [image] })] })

    const inline = await screen.findByRole('img', { name: 'shot.png' })
    expect(inline).toHaveAttribute('src', fileUrl(image.id))
    const opener = screen.getByRole('button', { name: 'shot.png' })
    expect(opener).toHaveStyle({ width: '360px', aspectRatio: '360 / 180' })

    opener.focus()
    fireEvent.click(opener)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('img', { name: 'shot.png' })).toBeInTheDocument()
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(opener).toHaveFocus())
  })

  it('a large picture shows its small copy, and the original only when opened', async () => {
    const image = { ...picture(), sizeBytes: 5_000_000 }
    show({ items: [message(1, { body: '', files: [image] })] })
    const inline = await screen.findByRole('img', { name: 'shot.png' })
    expect(inline).toHaveAttribute('src', `/api/messaging/files/${image.id}/thumbnail`)
    fireEvent.click(screen.getByRole('button', { name: 'shot.png' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('img', { name: 'shot.png' })).toHaveAttribute(
      'src',
      fileUrl(image.id)
    )
    expect(within(dialog).getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      fileUrl(image.id)
    )
  })

  it('a picture too large to make small is a file to download', async () => {
    const image = { ...picture(), sizeBytes: SHOWN_IMAGE_MAX_BYTES + 1 }
    show({ items: [message(1, { files: [image] })] })
    expect(await screen.findByRole('link', { name: /shot\.png/ })).toHaveAttribute('download')
    expect(screen.queryByRole('img', { name: 'shot.png' })).not.toBeInTheDocument()
  })

  it('R1 an image that no longer loads says so', async () => {
    show({ items: [message(1, { files: [picture()] })] })
    fireEvent.error(await screen.findByRole('img', { name: 'shot.png' }))
    expect(screen.getByText('shot.png is no longer available')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'shot.png' })).not.toBeInTheDocument()
  })

  it('R1 an image is pasted in, and pasted text stays text', async () => {
    show({ items: [message(1)] })
    const store = storage()
    const field = await box()
    const image = file('image.png', 'image/png')
    fireEvent.paste(field, { clipboardData: { files: [image], getData: () => '' } })
    const pasted = /^Pasted image \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png$/
    expect(within(await toSend()).getByText(pasted)).toBeInTheDocument()
    await ready()
    expect(store.asked).toHaveLength(1)
    expect(store.asked[0]?.fields.name).toMatch(pasted)

    const named = file('holiday.png', 'image/png')
    const data = (text: string) => ({ files: [named], getData: () => text }) as never
    expect(pastedFiles(data('some words'))).toEqual([])
    expect(pastedFiles(data('holiday.png'))).toEqual([named])
    // What some apps put beside a picture: where it came from.
    expect(pastedFiles(data('https://x.test/holiday.png?w=2'))).toEqual([named])
    expect(pastedFiles(data('/Users/ann/My shots/holiday.png'))).toEqual([named])
    expect(pastedFiles(data('see https://x.test/holiday.png'))).toEqual([])
    const accent = file('caf\u00e9.png', 'image/png')
    expect(pastedFiles({ files: [accent], getData: () => 'cafe\u0301.png' } as never)).toEqual([
      accent,
    ])
  })

  it('a paste while nothing is being written in goes to the conversation, and one in another field does not', async () => {
    show({ items: [message(1)] })
    const store = storage()
    const field = await box()
    act(() => field.blur())
    const image = () => ({
      clipboardData: { files: [file('image.png', 'image/png')], getData: () => '' },
    })
    const other = document.body.appendChild(document.createElement('input'))
    fireEvent.paste(other, image())
    expect(screen.queryByRole('list', { name: 'Files to send' })).not.toBeInTheDocument()
    other.remove()
    fireEvent.paste(document.body, image())
    expect(within(await toSend()).getByText(/^Pasted image /)).toBeInTheDocument()
    await waitFor(() => expect(store.asked).toHaveLength(1))
    expect(document.activeElement).toBe(field)
  })

  it('beside a thread, a paste goes to the one last clicked in', async () => {
    show({
      route: `/channels/${message(1).channelId}?thread=${uuid(1)}`,
      items: [rootWith(0)],
    })
    const store = storage()
    const panel = await thread()
    const reply = await within(panel).findByRole('combobox', { name: 'Reply in thread' })
    fireEvent.pointerDown(within(panel).getByTestId('message-scroll'))
    act(() => reply.blur())
    fireEvent.paste(document.body, {
      clipboardData: { files: [file('in-thread.pdf')], getData: () => '' },
    })
    const chosen = await within(panel).findByRole('list', { name: 'Files to send' })
    expect(within(chosen).getByText('in-thread.pdf')).toBeInTheDocument()
    expect(screen.getAllByRole('list', { name: 'Files to send' })).toHaveLength(1)
    await waitFor(() => expect(store.asked).toHaveLength(1))
  })

  it('a file whose name cannot be kept is refused by name, not silently', async () => {
    show({ items: [message(1)] })
    const store = storage()
    await box()
    attach([file(`${'x'.repeat(256)}.pdf`)])
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'was not added. Rename it: a file name can be up to 255 characters, with no slashes.'
    )
    expect(store.asked).toHaveLength(0)
  })

  it('R1 a thread takes files of its own', async () => {
    show({
      route: `/channels/${message(1).channelId}?thread=${uuid(1)}`,
      items: [rootWith(0)],
    })
    const store = storage()
    const panel = await thread()
    const reply = await within(panel).findByRole('combobox', { name: 'Reply in thread' })
    fireEvent.dragEnter(reply, dragged([]))
    expect(within(panel).getByText('Drop files to share in this thread')).toBeInTheDocument()
    fireEvent.drop(reply, dragged([file('in-thread.pdf')]))
    const chosen = await within(panel).findByRole('list', { name: 'Files to send' })
    expect(within(chosen).getByText('in-thread.pdf')).toBeInTheDocument()
    expect(screen.getAllByRole('list', { name: 'Files to send' })).toHaveLength(1)
    await waitFor(() => expect(store.asked).toHaveLength(1))
  })

  it('R7 a file of 50 MB is taken and uploaded', async () => {
    show({ items: [message(1)] })
    const store = storage()
    await box()
    attach([file('film.mp4', 'video/mp4', 50 * MB)])
    await ready()
    expect(store.asked[0]).toMatchObject({ name: 'film.mp4', size: 50 * MB })
  })

  it('R11 a file over 100 MB is refused by name with the limit, and the rest stay', async () => {
    show({ items: [message(1)] })
    const store = storage()
    await box()
    attach([
      file('huge.zip', 'application/zip', MESSAGE_FILE_MAX_BYTES + 1),
      file('just-fits.zip', 'application/zip', MESSAGE_FILE_MAX_BYTES),
    ])
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'huge.zip is too large. A file can be up to 100 MB.'
    )
    const chosen = await toSend()
    expect(within(chosen).getByText('just-fits.zip')).toBeInTheDocument()
    expect(within(chosen).queryByText('huge.zip')).not.toBeInTheDocument()
    await ready()
    expect(store.asked).toHaveLength(1)
  })

  it('takes ten files and refuses the eleventh by name', async () => {
    show({ items: [message(1)] })
    storage()
    await box()
    attach(Array.from({ length: 11 }, (_, i) => file(`f${i + 1}.pdf`)))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'f11.pdf was not added. A message holds 10 files.'
    )
    expect(within(await toSend()).getAllByRole('listitem')).toHaveLength(10)
  })

  it('Send waits for the upload, and a removed file is not sent', async () => {
    const { sent, user } = show({ items: [message(1)], routes: saves([]) })
    const store = storage({ hold: true })
    const field = await box()
    write(field, 'here it is')
    attach([file('slow.pdf')])
    await screen.findByRole('progressbar', { name: 'Uploading slow.pdf' })
    expect(sendButton()).toBeDisabled()
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(sent('POST', `${BASE}/messages`)).toHaveLength(0)
    expect(said(field)).toBe('here it is')

    await user.click(screen.getByRole('button', { name: 'Remove slow.pdf' }))
    await store.finish()
    expect(screen.queryByRole('list', { name: 'Files to send' })).not.toBeInTheDocument()
    expect(field).toHaveFocus()
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(sent('POST', `${BASE}/messages`)).toHaveLength(1))
    expect(String(sent('POST', `${BASE}/messages`)[0]?.[1]?.body)).not.toContain('fileIds')
  })

  it('a failed upload says so, keeps the text, and can be tried again', async () => {
    const { user } = show({ items: [message(1)] })
    const store = storage({ fail: 1 })
    const field = await box()
    write(field, 'keep me')
    attach([file('a.pdf')])
    expect(await screen.findByText(/Not uploaded/)).toBeInTheDocument()
    expect(sendButton()).toBeDisabled()
    expect(said(field)).toBe('keep me')
    await user.click(screen.getByRole('button', { name: 'Try a.pdf again' }))
    await ready()
    expect(store.asked).toHaveLength(2)
    expect(sendButton()).toBeEnabled()
  })

  it('a failed send keeps its files, and retries with the same ids', async () => {
    let tries = 0
    const { sent, user } = show({
      items: [message(1)],
      routes: {
        [`POST ${BASE}/messages`]: () => {
          tries++
          return new Response('{}', { status: 500 })
        },
      },
    })
    storage()
    await box()
    attach([file('a.pdf')])
    await ready()
    await user.click(sendButton())

    await user.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(screen.getByRole('link', { name: /a\.pdf/ })).toBeInTheDocument()
    await waitFor(() => expect(tries).toBe(2))
    const [first, second] = sent('POST', `${BASE}/messages`).map(([, init]) =>
      JSON.parse(String(init?.body))
    )
    expect(second).toEqual(first)
    expect(first.fileIds).toEqual([uuid(700_001)])
  })

  it('R9 deleting says the files go too, and a deleted message shows none', async () => {
    const own = mine(1, { files: [shared(1)] })
    const gone = mine(2, {
      body: '',
      deletedAt: new Date(),
      files: [shared(2, { name: 'old.pdf' })],
    })
    const { user } = show({ items: [own, gone] })
    await screen.findByRole('link', { name: /report\.pdf/ })
    expect(screen.queryByRole('link', { name: /old\.pdf/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete message' }))
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Its text and files are removed for everyone, and links to the files stop working.'
    )
  })

  it('several pictures share one height, side by side, whatever their shape', () => {
    expect(stripBox({ width: 1600, height: 900 })).toEqual({ width: 313, height: 176 })
    expect(stripBox({ width: 4000, height: 100 })).toEqual({ width: 352, height: 176 })
    expect(stripBox({ width: 100, height: 4000 })).toEqual({ width: 106, height: 176 })
    expect(stripBox({ width: null, height: null }).height).toBe(176)
  })

  it('previews a chosen picture from an address the security policy allows', async () => {
    const headers = readFileSync(path.join(__dirname, '../../../src/ui/public/_headers'), 'utf8')
    const allowed = /img-src ([^;]+)/.exec(headers)?.[1]?.split(' ') ?? []
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1200, height: 600, close() {} }))
    const canvas = HTMLCanvasElement.prototype
    vi.spyOn(canvas, 'getContext').mockReturnValue({ drawImage() {} } as never)
    vi.spyOn(canvas, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA')
    show()
    storage({ hold: true })
    await screen.findByText('No messages yet')
    fireEvent.change(screen.getByTestId('file-input'), {
      target: { files: [file('shot.png', 'image/png')] },
    })
    const list = await toSend()
    await waitFor(() => expect(list.querySelector('img')).not.toBeNull())
    expect(allowed).toContain(new URL(list.querySelector('img')?.src ?? '').protocol)
  })

  it('keeps an image to a bounded box, and never enlarges it', () => {
    expect(imageBox({ width: 100, height: 4000 })).toEqual({ width: 6, height: 256 })
    expect(imageBox({ width: 40, height: 30 })).toEqual({ width: 40, height: 30 })
    expect(imageBox({ width: null, height: null })).toEqual({ width: 256, height: 192 })
  })
})
