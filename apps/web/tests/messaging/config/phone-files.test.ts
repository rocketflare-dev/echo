/** Pictures and files in the phone app: what is taken, how it is laid out, and one of each however sending goes. */
import type { CreateUploadResponse } from '@rocketflare/kit-contracts/uploads'
import {
  MESSAGE_FILE_MAX_BYTES,
  MESSAGE_FILES_MAX,
  type MessageFile,
} from '@rocketflare/shared/files/index'
import { arranged, imageBox, stripBox } from '@rocketflare/shared/files/show'
import type { Message } from '@rocketflare/shared/messages/index'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createOutbox,
  OUTBOX,
  savedSchema,
  type Unsent,
} from '../../../../mobile/src/conversation/outbox'
import { createChosen, type Found } from '../../../../mobile/src/files/chosen'
import { pictureSize } from '../../../../mobile/src/files/picture-size'
import {
  bytesOf,
  MOST_WAITING_BYTES,
  type SendingFile,
  uploadedId,
} from '../../../../mobile/src/files/sending'
import { createShown, failureOf, safeName } from '../../../../mobile/src/files/shown'
import { uploadFile } from '../../../../mobile/src/files/upload'
import { whereIs } from '../../../../mobile/src/files/where-is'
import { saysSize } from '../../../../mobile/src/files/words'
import { fitted, held, tappedTwice, WHOLE, zoomed } from '../../../../mobile/src/files/zoom'
import { CHANNEL, fakeDisk, fakeServer, idOf } from './phone'

const WHO = { origin: 'https://echo.test', userId: 'olivia', tenantId: 'acme' }
const PLACE = { channelId: CHANNEL, rootId: null }
const settle = () => new Promise(done => setTimeout(done, 5))
const refusal = (status: number, code?: string, words = '') =>
  Object.assign(new Error(words), { status, code })
const offline = () => new Error('offline')

const sending = (n: number, part: Partial<SendingFile> = {}): SendingFile => ({
  key: idOf(n),
  name: `photo ${n}.jpg`,
  contentType: 'image/jpeg',
  sizeBytes: 1000,
  width: 40,
  height: 30,
  ...part,
})
const found = (name: string, part: Partial<Found> = {}): Found => ({
  uri: `content://${name}`,
  name,
  size: 1000,
  contentType: 'image/png',
  ...part,
})

type Step = 'ask' | 'bytes' | 'confirm' | 'send'
let phone: ReturnType<typeof fakeDisk>
let far: ReturnType<typeof fakeServer>
/** The copies in the app's own storage. */
let copies: Set<string>
/** The server's uploads by id, confirmed or not. */
let uploads: Map<string, { name: string; confirmed: boolean }>
let ids: number
/** What goes wrong, once, at a step. `lost`: the server did it, and its answer never arrives. */
let trouble: Partial<Record<Step, 'down' | 'lost' | 'hangs' | Error>>
let asked: string[]

/** Does `work` as the server would, with whatever trouble there is on the way. */
async function through<T>(step: Step, work: () => T): Promise<T> {
  asked.push(step)
  const wrong = trouble[step]
  delete trouble[step]
  if (wrong === 'hangs') return new Promise(() => {})
  if (wrong === 'down') throw offline()
  if (wrong instanceof Error) throw wrong
  const done = work()
  if (wrong === 'lost') throw offline()
  return done
}

const server = {
  has: async ({ key }: SendingFile) => copies.has(key),
  post(path: string, body?: unknown) {
    if (path === '/api/uploads')
      return through('ask', () => {
        const uploadId = idOf(ids++)
        uploads.set(uploadId, { name: (body as { name: string }).name, confirmed: false })
        return {
          uploadId,
          mode: 'direct',
          url: 'https://bucket.elsewhere.test/put?signed=1',
          method: 'PUT',
          headers: { 'content-type': 'image/jpeg' },
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }
      })
    return through('confirm', () => {
      const id = path.split('/')[3] as string
      const upload = uploads.get(id)
      if (!upload || upload.confirmed) throw refusal(409, 'upload_not_pending')
      upload.confirmed = true
      return { ...sending(0), id, name: upload.name }
    })
  },
  put: async (_: CreateUploadResponse, file: SendingFile, how: { onSent(bytes: number): void }) => {
    await through('bytes', () => how.onSent(file.sizeBytes))
    return 200
  },
}

const post = (unsent: Unsent, fileIds: string[]): Promise<Message> =>
  through('send', () => {
    const { clientId, body, rootId } = unsent
    // The server's order: a message it has is answered before its files are looked at.
    const saved = far.messages.find(m => m.clientId === clientId)
    if (saved) return saved
    if (fileIds.some(id => !uploads.get(id)?.confirmed)) throw refusal(409, 'file_unavailable')
    const files = fileIds.map(id => ({ ...sending(0), id, name: uploads.get(id)?.name }))
    return far.say({ clientId, body, rootId, files: files as unknown as MessageFile[] })
  })

async function openApp(who = WHO) {
  const { createSavedStore } = await import(
    /* @vite-ignore */ new URL(
      '../../../../../packages/plugin-mobile/src/native/saved/store.ts',
      import.meta.url
    ).href
  )
  const saved = createSavedStore(phone.options).open(who)
  const outbox = createOutbox({
    newId: () => idOf(ids++),
    read: async () => (await saved.read(OUTBOX, savedSchema))?.value,
    write: all => (all.length ? saved.write(OUTBOX, all) : saved.remove(OUTBOX)),
    upload: (file, { channelId }, how) => uploadFile(server, file, channelId, how),
    post,
    drop: files => {
      for (const { key } of files) copies.delete(key)
    },
    keepOnly: files => {
      const keys = new Set(files.map(file => file.key))
      for (const key of [...copies]) if (!keys.has(key)) copies.delete(key)
    },
    saved: () => {},
    refused: () => {},
  })
  const stop = outbox.start()
  await settle()
  return { outbox, saved, stop }
}
type App = Awaited<ReturnType<typeof openApp>>

function send(app: App, files: SendingFile[], body = '') {
  for (const { key } of files) copies.add(key)
  return app.outbox.send(PLACE, body, [], files)
}
const first = (app: App) => app.outbox.all()[0] as Unsent
const retry = async (app: App) => {
  app.outbox.retry(first(app).clientId)
  await settle()
}
const sent = () => far.messages.slice(3)
const namesOf = (m?: Message) => m?.files.map(file => file.name)
const times = (step: Step) => asked.filter(one => one === step).length

beforeEach(() => {
  phone = fakeDisk()
  far = fakeServer(3)
  copies = new Set()
  uploads = new Map()
  ids = 500
  trouble = {}
  asked = []
})

describe('sending files', () => {
  it('R3: files alone are a message, in the order they were chosen, and their copies go', async () => {
    const app = await openApp()
    void send(app, [sending(1), sending(2)])
    await settle()
    expect(sent()).toHaveLength(1)
    expect(namesOf(sent()[0])).toEqual(['photo 1.jpg', 'photo 2.jpg'])
    expect(app.outbox.all()).toEqual([])
    expect(copies.size).toBe(0)
  })

  it('R3: says how much of them has gone, and only while they are going', async () => {
    const app = await openApp()
    const seen: (number | undefined)[] = []
    void send(app, [sending(1), sending(2, { sizeBytes: 3000 })])
    const { clientId } = first(app)
    app.outbox.watch(() => seen.push(app.outbox.gone(clientId)))
    await settle()
    expect(seen).toEqual([0, 0.25, 0.25, 1, undefined])
  })

  const failures = [
    ['the server is not reached', 'ask', 'down'],
    ['the answer to asking is lost', 'ask', 'lost'],
    ['the upload is cut', 'bytes', 'down'],
    ['the end of the upload is lost', 'bytes', 'lost'],
    ['confirming fails', 'confirm', 'down'],
    ['the answer to confirming is lost', 'confirm', 'lost'],
    ['sending fails', 'send', 'down'],
    ['the answer to sending is lost', 'send', 'lost'],
  ] as const
  it.each(failures)(
    'R4: %s: it waits for a tap, and a retry leaves one message with one of each file',
    async (_, step, wrong) => {
      const app = await openApp()
      trouble[step] = wrong
      void send(app, [sending(1), sending(2)], 'look')
      await settle()
      expect(first(app).failed).toBe(true)
      expect(copies.size).toBe(2)
      const before = asked.length
      await settle()
      expect(asked).toHaveLength(before)
      await retry(app)
      expect(sent()).toHaveLength(1)
      expect(namesOf(sent()[0])).toEqual(['photo 1.jpg', 'photo 2.jpg'])
      expect(app.outbox.all()).toEqual([])
      expect(copies.size).toBe(0)
    }
  )

  it.each([
    ['ask', 'hangs'],
    ['bytes', 'hangs'],
    ['confirm', 'hangs'],
    ['send', 'hangs'],
    ['send', 'lost'],
  ] as const)(
    'R4: the app is closed at "%s" (%s): it is there again, and a retry leaves one',
    async (step, wrong) => {
      const app = await openApp()
      trouble[step] = wrong
      void send(app, [sending(1), sending(2)])
      await settle()
      const again = await openApp()
      expect(first(again)).toMatchObject({ failed: true, files: [{ key: idOf(1) }, {}] })
      expect(copies.size).toBe(2)
      await retry(again)
      expect(sent()).toHaveLength(1)
      expect(namesOf(sent()[0])).toEqual(['photo 1.jpg', 'photo 2.jpg'])
      expect(copies.size).toBe(0)
    }
  )

  it('R4: a file that did arrive is not uploaded again, even by the app opened anew', async () => {
    const app = await openApp()
    trouble.send = 'down'
    void send(app, [sending(1)])
    await settle()
    await retry(await openApp())
    expect(times('bytes')).toBe(1)
    expect(sent()).toHaveLength(1)
  })

  it('R4: a retry after the server has tidied an upload away sends it again from the phone', async () => {
    const app = await openApp()
    trouble.send = 'down'
    void send(app, [sending(1)])
    await settle()
    uploads.clear()
    await retry(app)
    expect(times('bytes')).toBe(2)
    expect(namesOf(sent()[0])).toEqual(['photo 1.jpg'])
  })

  it('R4: an upload is not relied on near the day the server keeps it, nor when the clock was changed', () => {
    const at = new Date('2027-01-04T09:00:00Z')
    const file = sending(1, { uploaded: { id: idOf(7), at } })
    const later = (hours: number) => uploadedId(file, at.getTime() + hours * 3_600_000)
    expect(later(19)).toBe(idOf(7))
    expect(later(21)).toBeUndefined()
    expect(later(-1)).toBeUndefined()
  })

  it('R4: cancelled on its way: it waits, not sent, and a retry sends it', async () => {
    const app = await openApp()
    let stopped = false
    trouble.bytes = 'hangs'
    void send(app, [sending(1)])
    await settle()
    const { clientId } = first(app)
    app.outbox.subscribe(() => {
      stopped = first(app)?.failed ?? stopped
    })
    app.outbox.stop(clientId)
    expect(stopped).toBe(true)
    expect(app.outbox.gone(clientId)).toBeUndefined()
    await settle()
    expect(sent()).toEqual([])
    expect(copies.size).toBe(1)
    await retry(await openApp())
    expect(sent()).toHaveLength(1)
  })

  it('R4: once its files have gone it cannot be cancelled: the server may have the message', async () => {
    const app = await openApp()
    trouble.send = 'hangs'
    void send(app, [sending(1)])
    await settle()
    app.outbox.stop(first(app).clientId)
    expect(first(app).failed).toBe(false)
  })

  it('R4: deleted, its copies go; and one that no message has goes when the app next opens', async () => {
    const app = await openApp()
    trouble.bytes = 'down'
    void send(app, [sending(1)])
    await settle()
    app.outbox.forget(new Set([first(app).clientId]))
    expect(copies.size).toBe(0)
    copies.add(idOf(77))
    await openApp()
    expect(copies.size).toBe(0)
  })

  it.each([
    ['too large', 'ask', refusal(413, 'payload_too_large'), /photo 1.jpg is too large/, 'never'],
    ['not taken', 'ask', refusal(400), /did not accept photo 1.jpg/, 'never'],
    ['not a member', 'ask', refusal(403, 'not_in_channel'), /not in this channel/, 'left'],
    ['the upload has run out', 'confirm', refusal(409, 'x'), /did not upload/, undefined],
    ['the server is unwell', 'ask', refusal(500), undefined, undefined],
  ] as const)('R3: refused, %s: says so of the file', async (_, step, error, words, cannot) => {
    const app = await openApp()
    trouble[step] = error
    void send(app, [sending(1)])
    await settle()
    expect(first(app)).toMatchObject({ failed: true })
    expect(first(app).cannot).toBe(cannot)
    if (words) expect(first(app).reason).toMatch(words)
    else expect(first(app).reason).toBeUndefined()
  })

  it('R4: a copy that is gone from the phone is said, and not tried for ever', async () => {
    const app = await openApp()
    trouble.bytes = 'down'
    void send(app, [sending(1)])
    await settle()
    copies.clear()
    await retry(app)
    expect(first(app)).toMatchObject({ cannot: 'never' })
    expect(first(app).reason).toMatch(/not on this phone/)
  })
})

describe('choosing files', () => {
  const chooser = (waiting = 0) => {
    const kept: Found[] = []
    const dropped: string[] = []
    let n = 1
    const chosen = createChosen({
      keep: async file => {
        if (file.name === 'unreadable') throw new Error('no')
        kept.push(file)
        return sending(n++, { name: file.name, sizeBytes: file.size })
      },
      drop: files => dropped.push(...files.map(file => file.name)),
      waiting: () => waiting,
    })
    return { chosen, kept, dropped }
  }

  it('R3: too large, empty or badly named is refused by name before anything is copied', async () => {
    const { chosen, kept } = chooser()
    await chosen.add('box', [
      found('big.mov', { size: MESSAGE_FILE_MAX_BYTES + 1 }),
      found('nothing.txt', { size: 0 }),
      found('a/b.txt'),
      found('good.png'),
    ])
    const { items, refused, adding } = chosen.inBox('box')
    expect(refused).toEqual([
      'big.mov is too large. A file can be up to 100 MB.',
      'nothing.txt is empty.',
      expect.stringContaining('a/b.txt was not added. Rename it'),
    ])
    expect(items.map(file => file.name)).toEqual(['good.png'])
    expect(kept).toHaveLength(1)
    expect(adding).toBe(0)
  })

  it('R3: a message holds ten, those still being copied counted', async () => {
    const { chosen } = chooser()
    const many = (n: number) => Array.from({ length: n }, (_, i) => found(`${i}.png`))
    await Promise.all([chosen.add('box', many(6)), chosen.add('box', many(6))])
    expect(chosen.inBox('box').items).toHaveLength(MESSAGE_FILES_MAX)
    expect(chosen.inBox('box').refused).toEqual([
      '4.png was not added. A message holds 10 files.',
      '5.png was not added. A message holds 10 files.',
    ])
  })

  it('R4: what waits on the phone has a limit, the outbox and every box together', async () => {
    const { chosen } = chooser(MOST_WAITING_BYTES - 1500)
    await chosen.add('one', [found('a.png')])
    await chosen.add('two', [found('b.png'), found('small.png', { size: 400 })])
    expect(chosen.inBox('two').items.map(file => file.name)).toEqual(['small.png'])
    expect(chosen.inBox('two').refused[0]).toMatch(/Too many files are waiting/)
  })

  it('R3: one that cannot be copied is said, and the others are taken; boxes keep apart', async () => {
    const { chosen, dropped } = chooser()
    await chosen.add('box', [found('unreadable'), found('good.png')])
    expect(chosen.inBox('box').items).toHaveLength(1)
    expect(chosen.inBox('box').refused[0]).toMatch(/unreadable was not added/)
    expect(chosen.inBox('thread').items).toEqual([])
    chosen.remove('box', idOf(1))
    expect(chosen.inBox('box').items).toEqual([])
    expect(dropped).toEqual(['good.png'])
  })
})

describe('uploading', () => {
  it('R3: the session goes to our server only: the bytes go by the client without it', async () => {
    const withSession: string[] = []
    let to = ''
    copies.add(idOf(1))
    await uploadFile(
      {
        ...server,
        post: (path, body) => {
          withSession.push(path)
          return server.post(path, body)
        },
        put: async (ticket, file, how) => {
          to = ticket.url
          expect(Object.keys(ticket.headers)).toEqual(['content-type'])
          return server.put(ticket, file, how)
        },
      },
      sending(1),
      CHANNEL,
      { signal: new AbortController().signal, onSent() {} }
    )
    expect(to).toMatch(/^https:\/\/bucket\.elsewhere/)
    expect(withSession.every(path => path.startsWith('/api/uploads'))).toBe(true)
  })

  it('R3: a photo of somebody is asked for with the session on our origin alone', () => {
    const origin = 'https://echo.test'
    expect(whereIs('/api/files/1?v=2', origin)).toEqual({ path: '/api/files/1?v=2' })
    expect(whereIs('https://echo.test/a', origin)).toEqual({ path: '/a' })
    for (const url of [
      'https://echo.test.evil/a',
      '//evil.test/a',
      'https://echo.test@evil.test/a',
    ])
      expect(whereIs(url, origin)).toHaveProperty('elsewhere')
    for (const url of ['http://evil.test/a', 'file:///data/x', 'http://['])
      expect(whereIs(url, origin)).toBeNull()
  })
})

describe('the copies of what is shown', () => {
  const store = (mostBytes = 100, atOnce = 1) => {
    const removed: string[] = []
    const asked: string[] = []
    const answers = new Map<string, (error?: Error) => void>()
    const shown = createShown({
      mostBytes,
      atOnce,
      remove: uri => removed.push(uri),
      copy: (path, { signal }) =>
        new Promise((resolve, reject) => {
          asked.push(path)
          signal.addEventListener('abort', () => reject(new Error('stopped')))
          answers.set(path, error =>
            error ? reject(error) : resolve({ uri: `file:///${path}`, bytes: 40 })
          )
        }),
    })
    const load = async (path: string) => {
      const { uri } = shown.ask(path, path)
      await settle()
      answers.get(path)?.()
      return uri
    }
    return { shown, removed, asked, answers, load }
  }

  it('R3: loaded once, however many draw it', async () => {
    const { shown, asked, answers } = store()
    const two = [shown.ask('a', 'a'), shown.ask('a', 'a')]
    await settle()
    answers.get('a')?.()
    expect(await Promise.all(two.map(one => one.uri))).toEqual(['file:///a', 'file:///a'])
    expect(shown.peek('a')).toBe('file:///a')
    expect(asked).toEqual(['a'])
  })

  it('R3: they do not pile up: the one used longest ago goes', async () => {
    const { shown, removed, load } = store(100)
    await load('a')
    await load('b')
    shown.peek('a')
    await load('c')
    expect(removed).toEqual(['file:///b'])
  })

  it('R3: the last asked for is loaded first, and one that nobody waits for is stopped', async () => {
    const { shown, asked, answers } = store()
    const a = shown.ask('a', 'a')
    const b = shown.ask('b', 'b')
    const c = shown.ask('c', 'c')
    for (const one of [a, b, c]) one.uri.catch(() => {})
    await settle()
    expect(asked).toEqual(['c'])
    b.leave()
    c.leave()
    await settle()
    expect(asked).toEqual(['c', 'a'])
    answers.get('a')?.()
    expect(await a.uri).toBe('file:///a')
  })

  it('R3: once access is lost nothing is shown from before, and one on its way is deleted', async () => {
    const { shown, removed, answers, load } = store()
    await load('a')
    const coming = shown.ask('b', 'b')
    const failed = expect(coming.uri).rejects.toThrow()
    await settle()
    shown.empty()
    answers.get('b')?.()
    await failed
    await settle()
    expect(removed).toContain('file:///a')
    expect([shown.peek('a'), shown.peek('b')]).toEqual([undefined, undefined])
  })

  it('R3: tells "no longer available" from "did not load", and a failure is not kept', async () => {
    const { shown, answers, load } = store()
    const { uri } = shown.ask('a', 'a')
    const caught = uri.catch(failureOf)
    await settle()
    answers.get('a')?.(refusal(404))
    expect(await caught).toBe('gone')
    expect(failureOf(offline())).toBe('lost')
    expect(failureOf(refusal(500))).toBe('lost')
    expect(await load('a')).toBe('file:///a')
  })

  it('R3: a name from somebody else cannot leave its folder, and keeps its ending', () => {
    expect(safeName('../../etc/passwd')).toBe('__.._etc_passwd')
    expect(safeName('..')).toBe('_')
    expect(safeName('50% of #1?.pdf')).toBe('50_ of _1_.pdf')
    expect(safeName('a\u202Efdp.exe')).toBe('a_fdp.exe')
    expect(safeName(`${'x'.repeat(200)}.pdf`)).toMatch(/^x{96}\.pdf$/)
    expect(safeName('Årsrapport 日本.pdf')).toBe('Årsrapport 日本.pdf')
  })
})

describe('layout', () => {
  const file = (n: number, part: Partial<MessageFile> = {}): MessageFile => {
    const { key: id, ...rest } = sending(n)
    return { id, ...rest, ...part }
  }

  it('R3: a picture’s room is known before it loads, and fits a narrow phone', () => {
    const phone = { width: 286, height: 256 }
    expect(imageBox({ width: 4000, height: 3000 }, phone)).toEqual({ width: 286, height: 214 })
    expect(imageBox({ width: 40, height: 30 }, phone)).toEqual({ width: 40, height: 30 })
    expect(imageBox({ width: null, height: null }, phone)).toEqual({ width: 256, height: 192 })
    expect(imageBox({ width: 50_000, height: 1 }, phone)).toEqual({ width: 286, height: 1 })
    expect(stripBox({ width: 3000, height: 4000 })).toEqual({ width: 132, height: 176 })
  })

  it('R3: several pictures share a row, and other files are listed below it', () => {
    const pdf = file(3, { contentType: 'application/pdf' })
    const two = arranged([file(1), pdf, file(2)])
    expect([two.strip.length, two.listed]).toEqual([2, [pdf]])
    expect(arranged([file(1), pdf])).toEqual({ strip: [], listed: [file(1), pdf] })
  })

  it('R3: says a size as the web app does', () => {
    expect([999, 1536, 204_800, 5_242_880].map(saysSize)).toEqual([
      '999 B',
      '1.5 KB',
      '200 KB',
      '5.0 MB',
    ])
    expect(bytesOf([sending(1), sending(2)])).toBe(2000)
  })
})

describe('a picture’s size', () => {
  const jpeg = (orientation?: number, little = false) => {
    const u16 = (n: number, le = false) => (le ? [n & 255, n >> 8] : [n >> 8, n & 255])
    const long = (n: number) => (little ? [...u16(n, true), 0, 0] : [0, 0, ...u16(n)])
    const entry = [0x0112, 3].flatMap(n => u16(n, little))
    const tiff = [
      ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
      ...u16(42, little),
      ...long(8),
      ...u16(1, little),
      ...entry,
      ...long(1),
      ...u16(orientation ?? 1, little),
      0,
      0,
    ]
    const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
    const part = orientation ? [0xff, 0xe1, ...u16(exif.length + 2), ...exif] : []
    const frame = [0xff, 0xc0, 0, 11, 8, ...u16(300), ...u16(400), 1, 0, 0, 0]
    return new Uint8Array([0xff, 0xd8, ...part, 0xff, 0xc4, 0, 3, 0, ...frame])
  }

  it('R3: a photo taken on its side has its sides changed over, whichever way its camera writes', () => {
    expect(pictureSize(jpeg())).toEqual({ width: 400, height: 300 })
    expect(pictureSize(jpeg(3))).toEqual({ width: 400, height: 300 })
    expect(pictureSize(jpeg(6))).toEqual({ width: 300, height: 400 })
    expect(pictureSize(jpeg(8, true))).toEqual({ width: 300, height: 400 })
  })

  it('R3: a GIF’s and a PNG’s; and none for what is cut short or is no picture', () => {
    const gif = new Uint8Array([...Buffer.from('GIF89a'), 0x40, 1, 0xf0, 0, 0, 0])
    expect(pictureSize(gif)).toEqual({ width: 320, height: 240 })
    const png = new Uint8Array(24)
    png.set([0x89, 0x50, 0x4e, 0x47])
    png.set([0, 0, 2, 0, 0, 0, 1, 0], 16)
    expect(pictureSize(png)).toEqual({ width: 512, height: 256 })
    expect(pictureSize(jpeg(6).subarray(0, 40))).toBeNull()
    expect(pictureSize(new Uint8Array(Buffer.from('%PDF-1.7 and then some')))).toBeNull()
    expect(pictureSize(new Uint8Array())).toBeNull()
  })
})

describe('zooming', () => {
  const screen = { width: 400, height: 800 }
  const fit = fitted({ width: 4000, height: 3000 }, screen)

  it('R3: opens whole, and what is under the fingers stays there', () => {
    expect(fit).toEqual({ width: 400, height: 300 })
    const point = { x: 100, y: 40 }
    const { scale, x, y } = zoomed(WHOLE, 2, point)
    expect({ x: (point.x - x) / scale, y: (point.y - y) / scale }).toEqual(point)
    expect(zoomed(WHOLE, 0.2, point)).toEqual(WHOLE)
    expect(zoomed(WHOLE, 99, point).scale).toBe(6)
  })

  it('R3: cannot be dragged off the screen; two taps go in, and out again', () => {
    expect(held({ scale: 2, x: 9999, y: 9999 }, fit, screen)).toEqual({ scale: 2, x: 200, y: 0 })
    const near = tappedTwice(WHOLE, { x: 0, y: 0 })
    expect(near.scale).toBeGreaterThan(2)
    expect(tappedTwice(near, { x: 50, y: 50 })).toEqual(WHOLE)
  })
})
