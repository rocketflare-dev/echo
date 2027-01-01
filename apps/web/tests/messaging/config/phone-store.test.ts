/** What the app stores ask of the phone app: policies, consent, reports, blocking and deleting the account. */
import {
  DIRECT_MESSAGE_CLOSED,
  DIRECT_MESSAGE_CLOSED_WORDS,
} from '@rocketflare/shared/blocking/index'
import { createReportSchema, reasonsFor } from '@rocketflare/shared/reports/index'
import { describe, expect, it, vi } from 'vitest'
import { deleteThenLeave, isConfirmed, refusalWords } from '../../../../mobile/src/account/deletion'
import {
  authorToBlock,
  blockedIn,
  isFromBlocked,
  withBlocked,
  withoutBlocked,
} from '../../../../mobile/src/blocking/blocked'
import { refusalOf } from '../../../../mobile/src/conversation/refusal'
import { askedOf, isAsked } from '../../../../mobile/src/policies/agreement'
import { linksOf } from '../../../../mobile/src/policies/links'
import { mayReport, reportTitle, whoSees } from '../../../../mobile/src/reports/words'
import {
  agreementReader,
  blocksReader,
  deletionReader,
  policiesReader,
} from '../../../../mobile/src/server/read'
import { ANN, CHANNEL, channel, idOf, ME, message } from './phone'

const ann = { id: ANN, name: 'Ann', email: 'ann@example.com', avatarUrl: null }
const bo = { id: idOf(77), name: 'Bo', email: 'bo@example.com', avatarUrl: null }
const mine = { author: { id: ME, name: 'Me', avatarUrl: null } }
const byEcho = { author: null, echo: { state: 'answered' as const, sources: [] } }

describe('policies and agreeing', () => {
  const policies = {
    privacyUrl: 'https://a.test/privacy',
    termsUrl: 'https://a.test/terms',
    deleteAccountUrl: null,
  }
  const agreement = {
    policies,
    needed: true,
    agreedBefore: false,
    termsVersion: '2027-01-01',
    aiCompany: 'Acme AI',
  }
  const here = { offline: false, passed: null }

  it('R1: the links are those the server has, and only web addresses', () => {
    const read = (sent: unknown) => linksOf(policiesReader.parse(sent)).map(link => link.label)
    expect(read(policies)).toEqual(['Privacy policy', 'Terms of service'])
    expect(read({ ...policies, privacyUrl: null })).toEqual(['Terms of service'])
    expect(read({ privacyUrl: 'javascript:alert(1)', termsUrl: 'tel:1' })).toEqual([])
    expect(linksOf(undefined)).toEqual([])
  })

  it('R1: the agreement covers the app only while the server says it is needed', () => {
    expect(isAsked(agreementReader.parse(agreement), here)).toBe(true)
    expect(isAsked({ ...agreement, needed: false }, here)).toBe(false)
  })

  it('R1: nobody is shut out by a failed request, an older server or no connection', () => {
    expect(isAsked(undefined, here)).toBe(false)
    expect(isAsked(agreement, { ...here, offline: true })).toBe(false)
    expect(isAsked(agreement, { ...here, passed: askedOf(agreement) })).toBe(false)
    // An answer this app cannot read is a failure too.
    expect(agreementReader.safeParse({ policies, needed: true }).success).toBe(false)
  })

  it('R1: other terms, or another company, ask again', () => {
    const passed = askedOf(agreement)
    expect(isAsked({ ...agreement, termsVersion: '2027-02-01' }, { ...here, passed })).toBe(true)
    expect(isAsked({ ...agreement, aiCompany: 'Other AI' }, { ...here, passed })).toBe(true)
  })
})

describe('reporting', () => {
  it('R1: anyone’s message but one’s own, and an answer of Echo’s, can be reported', () => {
    expect(mayReport(message(1), ME)).toBe(true)
    expect(mayReport(message(1, { author: null }), ME)).toBe(true)
    expect(mayReport(message(1, byEcho), ME)).toBe(true)
    expect(mayReport(message(1, mine), ME)).toBe(false)
    expect(mayReport(message(1, { deletedAt: new Date() }), ME)).toBe(false)
    const thinking = { author: null, echo: { state: 'thinking' as const, sources: [] } }
    expect(mayReport(message(1, thinking), ME)).toBe(false)
  })

  it('R1: it says who will see it, and that the person is not told', () => {
    expect(reportTitle(message(1))).toBe('Report message')
    expect(reportTitle(message(1, byEcho))).toBe('Report this answer')
    expect(whoSees(message(1))).toMatch(/owners and admins.*run this Echo.*Ann is not told\.$/)
    expect(whoSees(message(1, byEcho))).not.toContain('not told')
  })

  it('R1: every reason offered is one the server takes', () => {
    for (const reason of reasonsFor(true))
      expect(
        createReportSchema.safeParse({
          kind: 'message',
          channelId: CHANNEL,
          messageId: idOf(1),
          reason,
          note: '',
        }).success
      ).toBe(true)
  })
})

describe('blocking', () => {
  const ids = new Set([ANN])

  it('R1: covers what a blocked person wrote, and nothing of anyone else’s or Echo’s', () => {
    expect(isFromBlocked(message(1), ids)).toBe(true)
    expect(isFromBlocked(message(1), new Set())).toBe(false)
    expect(isFromBlocked(message(1, mine), ids)).toBe(false)
    expect(isFromBlocked(message(1, byEcho), ids)).toBe(false)
    expect(isFromBlocked(message(1, { deletedAt: new Date() }), ids)).toBe(false)
  })

  it('R1: closes the direct message of just the two, and no other conversation', () => {
    expect(blockedIn(channel({ kind: 'dm', people: [ann] }), ids)).toEqual(ann)
    expect(blockedIn(channel({ kind: 'dm', people: [ann, bo] }), ids)).toBeUndefined()
    expect(blockedIn(channel({ kind: 'dm', people: [bo] }), ids)).toBeUndefined()
    expect(blockedIn(channel({ kind: 'private', people: [ann] }), ids)).toBeUndefined()
    expect(blockedIn(channel({ kind: 'dm', withEcho: true }), ids)).toBeUndefined()
  })

  it('R1: is offered for another person only', () => {
    expect(authorToBlock(message(1), ME)?.id).toBe(ANN)
    expect(authorToBlock(message(1, mine), ME)).toBeNull()
    expect(authorToBlock(message(1, byEcho), ME)).toBeNull()
    expect(authorToBlock(message(1, { author: null }), ME)).toBeNull()
    // Someone this app cannot place.
    expect(
      authorToBlock(message(1, { author: { id: '', name: 'X', avatarUrl: null } }), ME)
    ).toBeNull()
  })

  it('R1: the list changes at once, each person once, and reads what it can', () => {
    expect(withBlocked(withBlocked([], ann), ann)).toHaveLength(1)
    expect(withoutBlocked([ann, bo], ANN)).toEqual([bo])
    const { items } = blocksReader.parse({ items: [{ id: ANN }, { id: 'nonsense' }] })
    expect(items.map(one => one.id)).toEqual([ANN])
  })

  it('R1: a closed direct message is refused in words, whoever blocked', () => {
    const error = { status: 403, code: DIRECT_MESSAGE_CLOSED, message: 'closed' }
    expect(refusalOf(error, 'hello')).toEqual({
      reason: DIRECT_MESSAGE_CLOSED_WORDS,
      cannot: 'never',
    })
  })
})

describe('deleting the account', () => {
  const plan = { refused: null, handOver: [], alone: [], leaves: [] }

  it('R1: a refusal is in words, one from a newer server included', () => {
    expect(refusalWords(deletionReader.parse(plan))).toBeNull()
    expect(refusalWords({ refused: 'platform_admin' })).toContain('platform admin')
    expect(refusalWords({ refused: 'hand_over_first' })).toContain('only owner')
    expect(refusalWords(deletionReader.parse({ ...plan, refused: 'legal_hold' }))).toBeTruthy()
    // Not said at all is not a yes.
    expect(deletionReader.safeParse({ ...plan, refused: undefined }).success).toBe(false)
  })

  it('R1: nothing but DELETE confirms it', () => {
    expect(['DELETE', ' DELETE '].map(isConfirmed)).toEqual([true, true])
    expect(['', 'delete', 'DELET'].map(isConfirmed)).toEqual([false, false, false])
  })

  it('R1: then the phone is emptied as at sign-out, and not when it was refused', async () => {
    const signOut = vi.fn(async () => {})
    const refresh = vi.fn(async () => true)
    const refused = async () => Promise.reject(new Error('409'))
    await expect(deleteThenLeave({ remove: refused, signOut, refresh })).rejects.toThrow('409')
    expect(signOut).not.toHaveBeenCalled()

    await deleteThenLeave({ remove: async () => null, signOut, refresh })
    expect([signOut.mock.calls.length, refresh.mock.calls.length]).toEqual([1, 0])

    signOut.mockRejectedValueOnce(new Error('500'))
    await deleteThenLeave({ remove: async () => null, signOut, refresh })
    expect(refresh).toHaveBeenCalledOnce()
  })
})

it('R1: the Update button opens the app’s own page in Google Play', async () => {
  // By its address, so that this app is not type-checked against React Native.
  const config = new URL('../../../../mobile/mobile.config.ts', import.meta.url).href
  const { mobile, ids } = await import(/* @vite-ignore */ config)
  expect(mobile.updateUrl).toBe(`https://play.google.com/store/apps/details?id=${ids.android}`)
})

it('the iPhone app names no other store', async () => {
  vi.stubEnv('EXPO_OS', 'ios')
  vi.resetModules()
  const config = new URL('../../../../mobile/mobile.config.ts', import.meta.url).href
  const { mobile } = await import(/* @vite-ignore */ `${config}?ios`)
  vi.unstubAllEnvs()
  expect(mobile.updateUrl).toBeUndefined()
})

it('settings for Apple alone do not stop installed Android apps taking updates', async () => {
  const file = new URL('../../../../mobile/fingerprint.config.js', import.meta.url).href
  const { fileHookTransform } = (await import(/* @vite-ignore */ file)).default
  const source = { type: 'contents', id: 'expoConfig' }
  const ios = { bundleIdentifier: 'a.b' }
  const picker = (photosPermission: string | false) => [
    'expo-router',
    ['expo-image-picker', { cameraPermission: 'x', photosPermission }],
  ]
  const extra = { eas: { projectId: 'p' } }
  const before = JSON.stringify({
    android: { package: 'a.b' },
    ios,
    extra,
    plugins: picker(false),
  })
  const after = JSON.stringify({
    android: { package: 'a.b' },
    ios: {
      appleTeamId: 'ABCDE12345',
      ...ios,
      config: { usesNonExemptEncryption: false },
      entitlements: { 'aps-environment': 'production' },
      infoPlist: { PushKeychainGroup: 'x' },
    },
    extra: { eas: { projectId: 'p', build: { experimental: {} } } },
    plugins: picker('Choose pictures to send'),
  })
  expect(fileHookTransform(source, after)).toBe(before)
  expect(fileHookTransform(source, before)).toBe(before)
})
