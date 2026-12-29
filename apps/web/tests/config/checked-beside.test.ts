/** What is read beside a check is given out only once the check has passed (`messaging/server/access.ts`). */
import { describe, expect, it } from 'vitest'
import { checkedBeside } from '@/messaging/server/access'

const later = <T>(ms: number, end: () => T) =>
  new Promise<T>((resolve, reject) =>
    setTimeout(() => {
      try {
        resolve(end())
      } catch (error) {
        reject(error)
      }
    }, ms)
  )
const fails = (words: string) => () => {
  throw new Error(words)
}

describe('checkedBeside', () => {
  it('gives both when the check passes', async () => {
    expect(
      await checkedBeside(
        Promise.resolve('in'),
        later(1, () => 'read')
      )
    ).toEqual(['in', 'read'])
  })

  it('answers the refusal, though the reading came first', async () => {
    await expect(
      checkedBeside(later(5, fails('refused')), Promise.resolve('read'))
    ).rejects.toThrow('refused')
  })

  it('answers the refusal, though the reading failed first', async () => {
    await expect(
      checkedBeside(later(5, fails('refused')), later(1, fails('broken')))
    ).rejects.toThrow('refused')
  })

  it('answers a failed reading when the check passes', async () => {
    await expect(checkedBeside(Promise.resolve('in'), later(1, fails('broken')))).rejects.toThrow(
      'broken'
    )
  })
})
