/**
 * Asking Echo about one message (`@rocketflare/shared/ask-about`), from the send to what the model is
 * given; and Echo among the faces of those who replied.
 */
import { createTestEnv, json, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import type { Message } from '@rocketflare/shared/messages/index'
import { beforeAll, describe, expect, it } from 'vitest'
import { conversation, type Person } from './conversation'
import { echoRuns, search, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, channel, send, call, page, thread, url } = conversation(db)
const { answer } = echoRuns(db)

let w: Awaited<ReturnType<typeof workspace>>
beforeAll(async () => {
  w = await workspace()
})
const open = () => channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)

const ask = (who: Person, channelId: string, rootId: string, aboutId: string, more: object = {}) =>
  call(who, 'POST', url(channelId), {
    clientId: crypto.randomUUID(),
    body: '<@echo> what does this mean?',
    rootId,
    aboutId,
    ...more,
  })
const inThread = async (who: Person, channelId: string, rootId: string, id: string) =>
  (await thread(who, channelId, rootId)).items.find(m => m.id === id)

describe('R1: asking about one message', () => {
  it('R1: the question says which, for the original and for a reply', async () => {
    const id = await open()
    const root = await send(w.ben, id, 'The zeppelin is late')
    const reply = await send(w.ann, id, `ask <@${w.ben.id}>`, root.id)
    const first = await json<Message>(await ask(w.ann, id, root.id, root.id))
    expect(first.about).toMatchObject({
      id: root.id,
      rootId: null,
      seq: root.seq,
      text: 'The zeppelin is late',
      deleted: false,
    })
    const second = await json<Message>(await ask(w.ann, id, root.id, reply.id))
    expect(second.about).toMatchObject({ id: reply.id, rootId: root.id, seq: reply.seq })
    // A name, never the token.
    expect(second.about?.text).toMatch(/^ask @/)
    expect((await inThread(w.ben, id, root.id, second.id))?.about?.id).toBe(reply.id)
    // No other message carries the field.
    expect(await inThread(w.ben, id, root.id, reply.id)).not.toHaveProperty('about')
  })

  it('R1: refuses a message of another thread, channel or workspace, and a deleted one', async () => {
    const id = await open()
    const root = await send(w.ben, id, 'here')
    const elsewhere = await send(w.ben, id, 'another thread')
    const secret = await send(w.ann, await channel(w.tenantId, 'private', [w.ann], w.ann), 'SECRET')
    const other = await workspace()
    const foreign = await send(
      other.ann,
      await channel(other.tenantId, 'public', [other.ann], other.ann),
      'FOREIGN'
    )
    const gone = await send(w.ben, id, 'gone', root.id)
    await call(w.ben, 'DELETE', url(id, `messages/${gone.id}`))
    for (const about of [elsewhere, secret, foreign, gone]) {
      const refused = await ask(w.ann, id, root.id, about.id)
      expect(refused.status).toBe(409)
      expect(await json(refused)).toMatchObject({ code: 'about_not_in_thread', statusCode: 409 })
    }
    expect((await ask(w.ann, id, root.id, root.id, { rootId: undefined })).status).toBe(409)
    // Nothing was saved by any of them.
    expect((await thread(w.ann, id, root.id)).items.map(m => m.id)).toEqual([gone.id])
    expect((await ask(other.ann, id, root.id, root.id)).status).toBe(404)
  })

  it('R1: a retry is answered with the question already saved, even once the message is gone', async () => {
    const id = await open()
    const root = await send(w.ben, id, 'here')
    const reply = await send(w.ben, id, 'soon gone', root.id)
    const clientId = crypto.randomUUID()
    const saved = await json<Message>(await ask(w.ann, id, root.id, reply.id, { clientId }))
    await call(w.ben, 'DELETE', url(id, `messages/${reply.id}`))
    const again = await ask(w.ann, id, root.id, reply.id, { clientId })
    expect(again.status).toBe(200)
    const same = await json<Message>(again)
    expect([same.id, same.about?.deleted, same.about?.text]).toEqual([saved.id, true, ''])
  })

  it('R1: editing or deleting the message reaches a tab showing the question', async () => {
    const id = await open()
    const root = await send(w.ben, id, 'first words')
    const question = await json<Message>(await ask(w.ann, id, root.id, root.id))
    const changes = async (since: number) =>
      (
        await json<{ items: Message[] }>(
          await call(w.ann, 'GET', url(id, `changes?since=${since}`))
        )
      ).items.find(m => m.id === question.id)?.about
    const { rev } = await thread(w.ann, id, root.id)
    await call(w.ben, 'PATCH', url(id, `messages/${root.id}`), { body: 'other words' })
    expect((await changes(rev))?.text).toBe('other words')
    await call(w.ben, 'DELETE', url(id, `messages/${root.id}`))
    expect(await changes(rev)).toMatchObject({ text: '', deleted: true })
  })

  it('is left out of a message that asks nothing', async () => {
    const id = await open()
    const root = await send(w.ben, id, 'here')
    const plain = await ask(w.ann, id, root.id, root.id, { body: 'just a reply' })
    expect(plain.status).toBe(201)
    expect(await json(plain)).not.toHaveProperty('about')
  })

  it('R1: Echo is given the message even far up a long thread, and a follow-up keeps it', async () => {
    // Its own workspace: the questions of the tests above are still queued in theirs.
    const w = await workspace()
    const id = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
    const env = createTestEnv()
    const root = await send(w.ben, id, 'A long talk')
    const early = await send(w.ben, id, 'The pterodactyl EARLYFACT', root.id)
    for (let i = 0; i < 40; i++) await send(w.ben, id, `filler ${i}`, root.id)
    const said = async (body: string, aboutId?: string) => {
      const input = { clientId: crypto.randomUUID(), body, rootId: root.id, aboutId }
      expect((await call(w.ann, 'POST', url(id), input, env)).status).toBe(201)
      const calls = await answer(env, w.tenantId, [submit()])
      return JSON.stringify(calls[0]?.messages)
    }
    const about = 'about this one message of it in particular'
    const first = await said('<@echo> what does this mean?', early.id)
    expect(first).toContain(about)
    expect(first).toContain('EARLYFACT')
    const followUp = await said('and why?')
    expect(followUp).toContain(about)
    // Asked afresh, it is about nothing in particular.
    expect(await said('<@echo> what is for lunch?')).not.toContain(about)
    expect(await said('and tomorrow?')).not.toContain(about)
  })

  it('R1: it can still search, and no further than any other question there', async () => {
    // Its own workspace: the questions of the tests above are still queued in theirs.
    const w = await workspace()
    const id = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
    const env = createTestEnv()
    const secret = await channel(w.tenantId, 'private', [w.ann], w.ann)
    const hidden = await send(w.ann, secret, 'The gyrocopter is HIDDENFACT')
    const fact = await send(w.ben, id, 'The gyrocopter is OPENFACT')
    const root = await send(w.ben, id, 'What about the gyrocopter?')
    const input = {
      clientId: crypto.randomUUID(),
      body: '<@echo> what is this?',
      rootId: root.id,
      aboutId: root.id,
    }
    await call(w.ann, 'POST', url(id), input, env)
    const calls = await answer(env, w.tenantId, [
      search('gyrocopter'),
      submit({ sourceIds: [fact.id, hidden.id] }),
    ])
    expect(JSON.stringify(calls)).toContain('OPENFACT')
    expect(JSON.stringify(calls)).not.toContain('HIDDENFACT')
    const reply = (await thread(w.ann, id, root.id)).items.find(m => m.echo)
    expect(reply?.echo?.sources.map(s => s.id)).toEqual([fact.id])
  })
})

describe('R2: Echo among those who replied', () => {
  it('R2: has its place among the faces, by when it replied', async () => {
    const id = await channel(w.tenantId, 'public', [w.ann, w.ben, w.cat], w.ann)
    const root = await send(w.ann, id, 'question')
    const faces = async () => {
      const found = (await page(w.ann, id)).items[0]?.thread
      return [found?.echoAt, found?.repliers.map(person => person.id)]
    }
    await send(w.ann, id, '<@echo> well?', root.id)
    expect(await faces()).toEqual([0, [w.ann.id]])
    await send(w.ben, id, 'I think so', root.id)
    expect(await faces()).toEqual([1, [w.ben.id, w.ann.id]])
    await send(w.cat, id, 'me too', root.id)
    expect(await faces()).toEqual([2, [w.cat.id, w.ben.id, w.ann.id]])
  })

  it('R2: is not there when it has not replied, or its reply was deleted', async () => {
    const id = await open()
    const root = await send(w.ann, id, 'question')
    await send(w.ben, id, 'answer', root.id)
    const found = async () => (await page(w.ann, id)).items[0]?.thread
    expect(await found()).not.toHaveProperty('echoAt')
    await send(w.ann, id, '<@echo> well?', root.id)
    expect((await found())?.echoAt).toBe(0)
    const reply = (await thread(w.ann, id, root.id)).items.find(m => m.echo)
    await call(w.ann, 'DELETE', url(id, `messages/${reply?.id}`))
    expect(await found()).not.toHaveProperty('echoAt')
  })
})
