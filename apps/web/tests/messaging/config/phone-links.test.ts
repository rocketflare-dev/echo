/** Which screen of the phone app a link to a conversation opens, and what of the link is believed. */
import { expect, it } from 'vitest'
import { askedFor, pageOf } from '../../../../mobile/src/conversation/params'

const ID = '0b9f3c52-6d0e-4a53-9f7b-6f1f3b1f0a01'
const THREAD = '0b9f3c52-6d0e-4a53-9f7b-6f1f3b1f0a02'

/** By their addresses, so that this app is not type-checked against React Native. */
const load = (path: string) =>
  import(/* @vite-ignore */ new URL(`../../../../../${path}`, import.meta.url).href)
const opens = async (link: string): Promise<string> => {
  const { mobile } = await load('apps/mobile/mobile.config.ts')
  const { openedBy } = await load('packages/plugin-mobile/src/native/links.ts')
  return openedBy(link, mobile)
}

it('R1: a link to a conversation or a message in it opens the native screen', async () => {
  expect(await opens(`/channels/${ID}`)).toBe(`/conversation/${ID}`)
  expect(await opens(`/channels/${ID}?message=12`)).toBe(`/conversation/${ID}?message=12`)
  expect(await opens('/ask-echo')).toBe('/conversation/echo')
})

it('the pages for finding and making channels stay web pages', async () => {
  for (const view of ['browse', 'new', 'dm']) {
    const page = `/channels?view=${view}`
    expect(await opens(page)).toBe(`/web?path=${encodeURIComponent(page)}`)
  }
})

it('R1: a link says which message to open at, and nothing in it is taken on trust', () => {
  expect(askedFor({ id: ID, message: '12' })).toEqual({ id: ID, target: 12, thread: undefined })
  for (const message of ['0', '-3', '1.5', 'NaN', '', '9e99', ['1', '2'], undefined])
    expect(askedFor({ id: ID, message }).target).toBeUndefined()
  for (const thread of ['../x', `${THREAD}/..`, 'null', [THREAD]])
    expect(askedFor({ id: ID, thread }).thread).toBeUndefined()
  for (const id of ['', '..', `${ID}?x`, 'everything', [ID], undefined])
    expect(askedFor({ id }).id).toBeNull()
})

it('a thread’s web page is the address the web app gives it', () => {
  expect(pageOf(ID)).toBe(`/channels/${ID}`)
  expect(pageOf(ID, { target: 4 })).toBe(`/channels/${ID}?message=4`)
  expect(pageOf(ID, { thread: THREAD })).toBe(`/channels/${ID}?thread=${THREAD}`)
  const both = new URL(pageOf(ID, { thread: THREAD, target: 4 }), 'https://x.test').searchParams
  expect([both.get('thread'), both.get('message')]).toEqual([THREAD, '4'])
})

it('R1: a link to a thread, or a reply in it, opens its conversation, which opens the thread over it', async () => {
  const at = await opens(`/channels/${ID}?thread=${THREAD}&message=4`)
  const { pathname, searchParams } = new URL(at, 'https://x.test')
  expect(pathname).toBe(`/conversation/${ID}`)
  expect(askedFor({ id: ID, ...Object.fromEntries(searchParams) })).toEqual({
    id: ID,
    thread: THREAD,
    target: 4,
  })
})
