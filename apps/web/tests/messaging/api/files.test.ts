/**
 * Files in messages over the real app: uploading, attaching on send, who may open a link, deletion
 * of rows and bytes, the size limits, and nothing crossing a channel's or a workspace's edge.
 */
import { files } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createExecutionContext,
  createTestEnv,
  directUpload,
  json,
  request,
  runCron,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
  type TestUploadFile,
  waitOnExecutionContext,
} from '@rocketflare/kit-testkit/integration'
import {
  MESSAGE_FILE_MAX_BYTES,
  messageFileSchema,
  THUMBNAIL_MIN_BYTES,
  UNSENT_FILE_HOURS,
} from '@rocketflare/shared/files/index'
import {
  messageSchema,
  type SentMessage,
  sentMessageSchema,
} from '@rocketflare/shared/messages/index'
import { DELETE_FILES_JOB } from '@rocketflare/shared/messaging/index'
import { eq, inArray } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { messagingFiles } from '@/messaging/db/schema'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { person, workspace, channel, leave, url, call, page } = conversation(db)

const env = createTestEnv()
let a: Awaited<ReturnType<typeof workspace>>
let b: Awaited<ReturnType<typeof workspace>>
beforeAll(async () => {
  a = await workspace()
  b = await workspace()
})

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6])
const image = { bytes: PNG, name: 'photo.png', type: 'image/png' }
const note = { bytes: 'plain words', name: 'notes.txt', type: 'text/plain' }

async function upload(who: Person, channelId: string, file: TestUploadFile = note, fields = {}) {
  const res = await directUpload(env, who.headers, 'messaging.file', file, {
    channelId,
    name: file.name,
    ...fields,
  })
  expect(res.status).toBe(201)
  return messageFileSchema.parse(await json(res))
}

const post = (who: Person, channelId: string, fileIds: string[], body = '', more = {}) =>
  call(who, 'POST', url(channelId), { clientId: crypto.randomUUID(), body, fileIds, ...more }, env)

async function send(
  who: Person,
  channelId: string,
  fileIds: string[],
  body = '',
  more = {}
): Promise<SentMessage> {
  const res = await post(who, channelId, fileIds, body, more)
  expect(res.status).toBe(201)
  return sentMessageSchema.parse(await json(res))
}

const open = (who: Person | null, fileId: string) =>
  request(`/api/files/${fileId}`, { headers: who?.headers ?? {} }, { env })

async function status(who: Person | null, fileId: string) {
  const res = await open(who, fileId)
  await res.arrayBuffer()
  return res.status
}

const remove = (who: Person, channelId: string, messageId: string, on = env) =>
  call(who, 'DELETE', `${url(channelId)}/${messageId}`, undefined, on)

/** A file's storage key. */
const keyOf = async (fileId: string) => {
  const [row] = await db.select({ key: files.key }).from(files).where(eq(files.id, fileId))
  return row?.key ?? ''
}

const stored = (key: string) => stubs(env).files.objects.has(key)

type Job = { type: string; payload: { keys: string[] } }
const queuedDeletes = () =>
  stubs(env)
    .queue.messages.map(m => m.body as Job)
    .filter(job => job.type === DELETE_FILES_JOB)

/** Every queued deletion, through the real consumer. */
async function runDeletes() {
  const ran = await runQueuedJobs(env, db, DELETE_FILES_JOB)
  expect(ran.every(job => job.outcome === 'ack')).toBe(true)
  return ran.length
}

describe('sharing a file', () => {
  it('R1 an image shows inline and another file downloads, in the order attached', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann, a.ben])
    const text = await upload(a.ann, room, note)
    const picture = await upload(a.ann, room, image, { width: 20, height: 10 })
    const sent = await send(a.ann, room, [picture.id, text.id])
    expect(sent.body).toBe('')
    expect(sent.files).toEqual([picture, text])
    expect(picture).toMatchObject({ name: 'photo.png', width: 20, height: 10 })
    expect((await page(a.ben, room)).items.at(-1)?.files).toEqual([picture, text])

    const shown = await open(a.ben, picture.id)
    expect(shown.headers.get('Content-Disposition')).toBe('inline')
    expect(shown.headers.get('Content-Type')).toBe('image/png')
    expect(shown.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(new Uint8Array(await shown.arrayBuffer())).toEqual(PNG)
    const kept = await open(a.ben, text.id)
    expect(kept.headers.get('Content-Disposition')).toContain('attachment')
    expect(await kept.text()).toBe('plain words')
  })

  it('R1 a file that lies about being an image is never shown inline', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    for (const type of ['image/png', 'image/jpeg', 'image/gif', 'image/webp']) {
      const fake = await upload(
        a.ann,
        room,
        { bytes: '<script>alert(1)</script>', name: 'fake', type },
        { width: 5, height: 5 }
      )
      expect(fake).toMatchObject({
        contentType: 'application/octet-stream',
        width: null,
        height: null,
      })
      const res = await open(a.ann, fake.id)
      expect(res.headers.get('Content-Disposition')).toContain('attachment')
      await res.arrayBuffer()
    }
  })

  it('R1 only the four image types show inline: a PDF, an SVG and an HTML file download', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann, a.ben])
    const files = [
      { bytes: '%PDF-1.7\n', name: 'paper.pdf', type: 'application/pdf' },
      { bytes: '<svg xmlns="http://www.w3.org/2000/svg"/>', name: 'v.svg', type: 'image/svg+xml' },
      { bytes: '<script>alert(1)</script>', name: 'page.html', type: 'text/html' },
    ]
    for (const file of files) {
      const shared = await upload(a.ann, room, file)
      await send(a.ann, room, [shared.id])
      const res = await open(a.ben, shared.id)
      expect(res.status).toBe(200)
      expect(res.headers.get('Content-Disposition')).toBe(`attachment; filename="${file.name}"`)
      expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(res.headers.get('X-Frame-Options')).not.toBe('SAMEORIGIN')
      expect(await res.text()).toBe(file.bytes)
    }
  })

  it('R1 a file keeps the name the person gave it, in the message and on download', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const name = 'Résumé (final) 履歴.pdf'
    const file = await upload(a.ann, room, { bytes: 'x', name, type: 'application/pdf' })
    expect(file.name).toBe(name)
    expect((await send(a.ann, room, [file.id])).files[0]?.name).toBe(name)
    expect((await page(a.ann, room)).items.at(-1)?.files[0]?.name).toBe(name)
    const res = await open(a.ann, file.id)
    expect(res.headers.get('Content-Disposition')).toContain(
      `filename*=UTF-8''R%C3%A9sum%C3%A9%20%28final%29%20%E5%B1%A5%E6%AD%B4.pdf`
    )
    await res.arrayBuffer()
    for (const bad of ['a/b.txt', 'a\\b.txt', 'a\nb.txt', 'x'.repeat(256)]) {
      const refused = await directUpload(env, a.ann.headers, 'messaging.file', note, {
        channelId: room,
        name: bad,
      })
      expect(refused.status).toBe(400)
    }
  })

  it('R1 a retried send answers the saved message with its files, and editing keeps them', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const file = await upload(a.ann, room)
    const clientId = crypto.randomUUID()
    const first = await send(a.ann, room, [file.id], 'here', { clientId })
    const retry = await post(a.ann, room, [file.id], 'here', { clientId })
    expect(retry.status).toBe(200)
    expect(sentMessageSchema.parse(await json(retry))).toMatchObject({
      id: first.id,
      files: [file],
    })

    const edited = await call(a.ann, 'PATCH', `${url(room)}/${first.id}`, { body: 'there' }, env)
    expect(sentMessageSchema.parse(await json(edited)).files).toEqual([file])
    const reply = await upload(a.ann, room)
    expect((await send(a.ann, room, [reply.id], '', { rootId: first.id })).files).toEqual([reply])
  })

  it('R1 refuses a file that is not the sender’s own unsent upload here, posting nothing', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann, a.ben])
    const other = await channel(a.tenantId, 'public', [a.ann])
    const theirs = await upload(a.ben, room)
    const elsewhere = await upload(a.ann, other)
    const mine = await upload(a.ann, room)
    const used = await upload(a.ann, room)
    await send(a.ann, room, [used.id])
    const foreignRoom = await channel(b.tenantId, 'public', [b.ann])
    const foreign = await upload(b.ann, foreignRoom)
    const before = (await page(a.ann, room)).items.length

    for (const bad of [theirs.id, elsewhere.id, used.id, foreign.id, crypto.randomUUID()]) {
      const res = await post(a.ann, room, [mine.id, bad], 'x')
      expect(res.status).toBe(409)
      expect(await json(res)).toMatchObject({ code: 'file_unavailable' })
    }
    expect((await page(a.ann, room)).items).toHaveLength(before)
    expect((await send(a.ann, room, [mine.id])).seq).toBe(before + 1)
  })
})

describe('who may open a file', () => {
  it('R3 someone not in a private channel or direct message gets the 404 an absent file gives', async () => {
    for (const kind of ['private', 'dm'] as const) {
      const room = await channel(a.tenantId, kind, [a.ann, a.ben])
      const file = await upload(a.ann, room, image)
      // Unsent: the uploader's alone.
      expect(await status(a.ann, file.id)).toBe(200)
      expect(await status(a.ben, file.id)).toBe(404)
      await send(a.ann, room, [file.id])
      expect(await status(a.ben, file.id)).toBe(200)

      const absent = await open(a.cat, crypto.randomUUID())
      const hidden = await open(a.cat, file.id)
      expect(hidden.status).toBe(404)
      const { requestId: _1, ...hiddenBody } = (await json(hidden)) as Record<string, unknown>
      const { requestId: _2, ...absentBody } = (await json(absent)) as Record<string, unknown>
      expect(hiddenBody).toEqual(absentBody)

      await leave(room, a.ben)
      expect(await status(a.ben, file.id)).toBe(404)
    }
  })

  it('R3 nobody uploads to a channel they are not in', async () => {
    const room = await channel(a.tenantId, 'private', [a.ann])
    const res = await directUpload(env, a.cat.headers, 'messaging.file', note, {
      channelId: room,
      name: note.name,
    })
    expect(res.status).toBe(404)
    const unjoined = await channel(a.tenantId, 'public', [a.ann])
    const refused = await directUpload(env, a.cat.headers, 'messaging.file', note, {
      channelId: unjoined,
      name: note.name,
    })
    expect(refused.status).toBe(403)
  })

  it('R5 an owner, admin or platform admin outside a private channel gets the 404 too', async () => {
    const room = await channel(a.tenantId, 'private', [a.ann])
    const file = await upload(a.ann, room)
    await send(a.ann, room, [file.id])
    const memberAdmin = await person(a.tenantId, 'member', true)
    const visitor = await person(a.tenantId, null, true)
    // A visiting platform admin may read no file at all: the same answer for one that is not there.
    const nothing = await status(visitor, crypto.randomUUID())
    expect([403, 404]).toContain(nothing)
    expect(await status(visitor, file.id)).toBe(nothing)
    for (const who of [a.owner, a.admin, memberAdmin]) {
      expect(await status(who, file.id)).toBe(404)
      const res = await request(
        `/api/files/${file.id}`,
        { method: 'DELETE', headers: who.headers },
        { env }
      )
      expect(res.status).toBe(404)
    }
    expect(await status(a.ann, file.id)).toBe(200)
  })

  it('R10 a link needs a session, the workspace and the conversation', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const file = await upload(a.ann, room)
    await send(a.ann, room, [file.id])
    expect(await status(null, file.id)).toBe(401)
    expect(await status(a.cat, file.id)).toBe(200)
    for (const who of [b.ann, b.owner]) expect(await status(who, file.id)).toBe(404)

    // Its own link is the only way in: the kit's delete refuses it, and no upload crosses over.
    const del = await request(
      `/api/files/${file.id}`,
      { method: 'DELETE', headers: a.ann.headers },
      { env }
    )
    expect(del.status).toBe(409)
    const crossed = await directUpload(env, b.ann.headers, 'messaging.file', note, {
      channelId: room,
      name: note.name,
    })
    expect(crossed.status).toBe(404)
  })
})

describe('deleting', () => {
  it('R9 deleting a message stops its links at once, and the job removes the bytes', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann, a.ben])
    const one = await upload(a.ann, room)
    const two = await upload(a.ann, room, image)
    const keys = [await keyOf(one.id), await keyOf(two.id)]
    // The job carries these: ids, and nothing of the file's name.
    for (const key of keys)
      expect(key).toMatch(new RegExp(`^tenants/${a.tenantId}/messaging/[0-9a-f-]{36}$`))
    const sent = await send(a.ann, room, [one.id, two.id])
    await runDeletes()

    // Another workspace cannot delete it.
    expect((await remove(b.owner, room, sent.id)).status).toBe(404)
    const res = await remove(a.owner, room, sent.id)
    expect(messageSchema.parse(await json(res)).files).toEqual([])
    for (const file of [one, two]) expect(await status(a.ann, file.id)).toBe(404)
    expect(
      await db
        .select()
        .from(messagingFiles)
        .where(inArray(messagingFiles.fileId, [one.id, two.id]))
    ).toEqual([])

    expect(queuedDeletes()).toMatchObject([{ payload: { keys: expect.any(Array) } }])
    const [job] = stubs(env).queue.messages.filter(m => (m.body as Job).type === DELETE_FILES_JOB)
    expect(keys.every(stored)).toBe(true)
    expect(await runDeletes()).toBe(1)
    expect(keys.some(stored)).toBe(false)
    // Delivered twice is harmless.
    stubs(env).queue.messages.push(job as never)
    expect(await runDeletes()).toBe(1)
  })

  it('R9 the job refuses a key outside the organisation’s prefix', async () => {
    const room = await channel(b.tenantId, 'public', [b.ann])
    const theirs = await keyOf((await upload(b.ann, room)).id)
    const mine = await channel(a.tenantId, 'public', [a.ann])
    const file = await upload(a.ann, mine)
    const sent = await send(a.ann, mine, [file.id])
    await remove(a.ann, mine, sent.id)
    for (const message of stubs(env).queue.messages) {
      const job = message.body as Job
      if (job.type === DELETE_FILES_JOB) job.payload.keys = [theirs]
    }
    expect(await runDeletes()).toBe(1)
    expect(stored(theirs)).toBe(true)
  })

  it('R9 the bytes are still deleted when the job cannot be queued', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const file = await upload(a.ann, room)
    const key = await keyOf(file.id)
    const sent = await send(a.ann, room, [file.id])
    const refuse = async () => {
      throw new Error('queue down')
    }
    const broken = { ...env, JOBS_QUEUE: { send: refuse, sendBatch: refuse } as unknown as Queue }
    expect((await remove(a.ann, room, sent.id, broken)).status).toBe(200)
    await vi.waitFor(() => expect(stored(key)).toBe(false))
  })

  it(`R9 an upload never sent goes after ${UNSENT_FILE_HOURS} hours, and nothing else`, async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const stale = await upload(a.ann, room)
    const fresh = await upload(a.ann, room)
    const sentFile = await upload(a.ann, room)
    const keys = [await keyOf(stale.id), await keyOf(fresh.id), await keyOf(sentFile.id)]
    await send(a.ann, room, [sentFile.id])
    await db
      .update(messagingFiles)
      .set({ createdAt: new Date(Date.now() - (UNSENT_FILE_HOURS + 1) * 3_600_000) })
      .where(inArray(messagingFiles.fileId, [stale.id, sentFile.id]))

    const ctx = createExecutionContext()
    const reports = await runCron('16 * * * *', env, ctx, {
      unit: 'messaging',
      tasks: ['messaging.delete-unsent-files'],
      tenants: [a.tenantId],
    })
    await waitOnExecutionContext(ctx)
    expect(reports.map(r => r.status)).toEqual(['ok'])
    expect(keys.map(stored)).toEqual([false, true, true])
    const left = await db
      .select({ id: messagingFiles.fileId })
      .from(messagingFiles)
      .where(eq(messagingFiles.channelId, room))
    expect(left.map(f => f.id).sort()).toEqual([fresh.id, sentFile.id].sort())
  })
})

describe('the small copy a conversation shows', () => {
  const LARGE = new Uint8Array(THUMBNAIL_MIN_BYTES)
  LARGE.set(PNG)
  const photo = { ...image, bytes: LARGE }
  const SMALL = new Uint8Array([1, 2, 3])

  /** Cloudflare Images as it is called: what it was asked for, and a small answer or a refusal. */
  function images({ refuses = false } = {}) {
    const asked: object[] = []
    const binding = {
      input: (stream: ReadableStream) => ({
        transform: (box: object) => ({
          output: async (options: object) => {
            await new Response(stream).arrayBuffer()
            asked.push({ ...box, ...options })
            if (refuses) throw new Error('refused')
            return { response: () => new Response(SMALL) }
          },
        }),
      }),
    }
    return { asked, on: { ...env, IMAGES: binding as unknown as ImagesBinding } }
  }
  const small = async (who: Person | null, fileId: string, on: typeof env = env, etag = '') => {
    const headers = { ...who?.headers, ...(etag && { 'If-None-Match': etag }) }
    const res = await request(`/api/messaging/files/${fileId}/thumbnail`, { headers }, { env: on })
    return { res, status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) }
  }
  const smallKey = async (fileId: string) => `${await keyOf(fileId)}.thumb-720.webp`

  it('is made once, keeps a GIF moving, and is asked about every time', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann, a.ben])
    const file = await upload(a.ann, room, photo)
    await send(a.ann, room, [file.id])
    const { asked, on } = images()
    const first = await small(a.ben, file.id, on)
    expect(first.bytes).toEqual(SMALL)
    expect(first.res.headers.get('Content-Type')).toBe('image/webp')
    expect(first.res.headers.get('Cache-Control')).toBe('private, no-cache')
    const second = await small(a.cat, file.id, on)
    expect(second.bytes).toEqual(SMALL)
    expect(asked).toEqual([
      expect.objectContaining({ width: 720, height: 512, fit: 'scale-down', anim: true }),
    ])
    const etag = first.res.headers.get('ETag') ?? ''
    expect(second.res.headers.get('ETag')).toBe(etag)
    expect((await small(a.ben, file.id, on, etag)).status).toBe(304)
  })

  it('is ready after the upload, before anyone asks', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const { asked, on } = images()
    const res = await directUpload(on, a.ann.headers, 'messaging.file', photo, {
      channelId: room,
      name: photo.name,
    })
    const { id } = messageFileSchema.parse(await json(res))
    const key = await smallKey(id)
    await vi.waitFor(() => expect(stored(key)).toBe(true))
    expect(asked).toHaveLength(1)
  })

  it('opens only for who may read the original', async () => {
    const room = await channel(a.tenantId, 'private', [a.ann, a.ben])
    const file = await upload(a.ann, room, photo)
    const { on } = images()
    // Not sent yet: its uploader's alone.
    expect((await small(a.ben, file.id, on)).status).toBe(404)
    await send(a.ann, room, [file.id])
    expect((await small(a.ben, file.id, on)).status).toBe(200)
    const visitor = await person(a.tenantId, null, true)
    for (const who of [a.cat, a.owner, a.admin, b.owner])
      expect((await small(who, file.id, on)).status).toBe(404)
    expect([403, 404]).toContain((await small(visitor, file.id, on)).status)
    expect((await small(null, file.id, on)).status).toBe(401)
    await leave(room, a.ben)
    expect((await small(a.ben, file.id, on)).status).toBe(404)
  })

  it('goes with the message, and with an upload never sent', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const file = await upload(a.ann, room, photo)
    const sent = await send(a.ann, room, [file.id])
    const { on } = images()
    const etag = (await small(a.ann, file.id, on)).res.headers.get('ETag') ?? ''
    const key = await smallKey(file.id)
    expect(stored(key)).toBe(true)
    await remove(a.ann, room, sent.id)
    expect((await small(a.ann, file.id, on, etag)).status).toBe(404)
    await runDeletes()
    expect(stored(key)).toBe(false)

    const unsent = await upload(a.ann, room, photo)
    await small(a.ann, unsent.id, on)
    const left = await smallKey(unsent.id)
    expect(stored(left)).toBe(true)
    await db
      .update(messagingFiles)
      .set({ createdAt: new Date(Date.now() - (UNSENT_FILE_HOURS + 1) * 3_600_000) })
      .where(eq(messagingFiles.fileId, unsent.id))
    const ctx = createExecutionContext()
    await runCron('16 * * * *', env, ctx, {
      unit: 'messaging',
      tasks: ['messaging.delete-unsent-files'],
      tenants: [a.tenantId],
    })
    await waitOnExecutionContext(ctx)
    expect(stored(left)).toBe(false)
  })

  it('is not left behind when the message is deleted while it is made', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const file = await upload(a.ann, room, photo)
    const sent = await send(a.ann, room, [file.id])
    const key = await smallKey(file.id)
    const { on } = images()
    const { input } = on.IMAGES
    on.IMAGES.input = (...given) => {
      const made = input(...given)
      const { transform } = made
      made.transform = box => {
        const boxed = transform(box)
        const { output } = boxed
        boxed.output = async options => {
          const result = await output(options)
          await remove(a.ann, room, sent.id)
          await runDeletes()
          return result
        }
        return boxed
      }
      return made
    }
    await small(a.ann, file.id, on)
    expect(stored(key)).toBe(false)
  })

  it('is the original when no copy can be made, and nothing is kept', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const file = await upload(a.ann, room, photo)
    await send(a.ann, room, [file.id])
    for (const on of [env, images({ refuses: true }).on]) {
      const shown = await small(a.ann, file.id, on)
      expect(shown.bytes).toEqual(LARGE)
      expect(shown.res.headers.get('Content-Type')).toBe('image/png')
    }
    expect(stored(await smallKey(file.id))).toBe(false)
  })

  it('is not there for a file that is no picture', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const page = { bytes: 'x'.repeat(THUMBNAIL_MIN_BYTES), name: 'a.html', type: 'text/html' }
    const file = await upload(a.ann, room, page)
    await send(a.ann, room, [file.id])
    expect((await small(a.ann, file.id, images().on)).status).toBe(404)
  })
})

describe('a copy the browser holds', () => {
  /** A conditional GET with the ETag of an earlier answer. */
  const again = async (who: Person, fileId: string, etag: string) => {
    const res = await request(
      `/api/files/${fileId}`,
      { headers: { ...who.headers, 'If-None-Match': etag } },
      { env }
    )
    await res.arrayBuffer()
    return res.status
  }

  async function opened(who: Person, fileId: string) {
    const res = await open(who, fileId)
    await res.arrayBuffer()
    expect(res.headers.get('Cache-Control')).toBe('private, no-cache')
    return res.headers.get('ETag') ?? ''
  }

  it('R9 is asked about every time, and is a 404 once the message is deleted', async () => {
    const room = await channel(a.tenantId, 'public', [a.ann, a.ben])
    const file = await upload(a.ann, room, image)
    const sent = await send(a.ann, room, [file.id])
    const etag = await opened(a.ben, file.id)
    expect(await again(a.ben, file.id, etag)).toBe(304)
    await remove(a.ann, room, sent.id)
    expect(await again(a.ben, file.id, etag)).toBe(404)
  })

  it('R3 is a 404 once the person is removed from the private channel', async () => {
    const room = await channel(a.tenantId, 'private', [a.ann, a.ben])
    const file = await upload(a.ann, room, image)
    await send(a.ann, room, [file.id])
    const etag = await opened(a.ben, file.id)
    expect(await again(a.ben, file.id, etag)).toBe(304)
    await leave(room, a.ben)
    expect(await again(a.ben, file.id, etag)).toBe(404)
  })

  it('R10 a file the kit itself owns is asked about every time too', async () => {
    const res = await directUpload(env, a.ann.headers, 'uploads', note)
    const { id } = (await json(res)) as { id: string }
    const got = await open(a.ann, id)
    await got.arrayBuffer()
    expect(got.headers.get('Cache-Control')).toBe('private, no-cache')
    expect(got.headers.get('Content-Disposition')).toBe('attachment; filename="notes.txt"')
  })
})

describe('size', () => {
  const MB = 1024 * 1024
  const keys = {
    R2_ACCOUNT_ID: 'account',
    R2_ACCESS_KEY_ID: 'key-id',
    R2_SECRET_ACCESS_KEY: 'secret',
    FILES_BUCKET_NAME: 'bucket',
  }
  /** The declaration alone: the size is all the check needs, so no bytes move. */
  const declare = async (size: number, overrides: Record<string, string>) => {
    const room = await channel(a.tenantId, 'public', [a.ann])
    const res = await request(
      '/api/uploads',
      { method: 'POST', headers: a.ann.headers },
      {
        env: createTestEnv({ APP_ENV: 'production', ...overrides } as never),
        json: {
          target: 'messaging.file',
          name: 'big.zip',
          contentType: 'application/zip',
          size,
          fields: { channelId: room, name: 'big.zip' },
        },
      }
    )
    return { status: res.status, body: (await json(res)) as Record<string, unknown> }
  }

  it('R7 a file of 50 MB is accepted', async () => {
    const { status, body } = await declare(50 * MB, keys)
    expect(status).toBe(201)
    expect(String(body.url)).toContain('r2.cloudflarestorage.com')
  })

  it('R11 100 MB is accepted and one byte more is not', async () => {
    expect(MESSAGE_FILE_MAX_BYTES).toBe(100 * MB)
    expect((await declare(100 * MB, keys)).status).toBe(201)
    const over = await declare(100 * MB + 1, keys)
    expect(over.status).toBe(413)
    expect(over.body).toMatchObject({ details: { maxBytes: 100 * MB } })
  })

  it('R11 production without the R2 key pair stops at 10 MB', async () => {
    expect((await declare(10 * MB, {})).status).toBe(201)
    const over = await declare(10 * MB + 1, {})
    expect(over.status).toBe(413)
    expect(over.body).toMatchObject({ details: { maxBytes: 10 * MB, directUploads: false } })
  })
})
