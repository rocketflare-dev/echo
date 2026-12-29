/** The workspace's own emoji on the phone: reading the list, finding one, and what a newer server may send. */
import { emojiPictureUrl } from '@rocketflare/shared/custom-emoji/index'
import { describe, expect, it } from 'vitest'
import { emojiIn } from '../../../../mobile/src/conversation/box'
import { finder, ownIn, ownNamed } from '../../../../mobile/src/emoji/own'
import { emojiReader } from '../../../../mobile/src/server/read'
import { routes, to } from '../../../../mobile/src/server/routes'
import { idOf } from './phone'

const own = ['big-party', 'party', 'party-parrot', '2fast'].map((name, i) => ({
  id: idOf(i),
  name,
}))
const names = (q: string) => ownNamed(own, q).map(one => one.name)

describe('the workspace’s own emoji on the phone', () => {
  it('reads those it can, whatever else is said of them', () => {
    const sent = {
      items: [{ ...own[0], addedBy: 7, shape: 'new' }, { id: 'x' }, null],
      canAdd: 'maybe',
    }
    expect(emojiReader.parse(sent)).toEqual({ items: [own[0]] })
  })

  it('finds by the start of a name first, however it is typed', () => {
    expect(names('party')).toEqual(['party', 'party-parrot', 'big-party'])
    expect(names(':Party p')).toEqual(['party-parrot'])
    expect(names('')).toHaveLength(4)
    expect(names('nothing')).toEqual([])
  })

  it('is one only when it is all of a reaction', () => {
    const find = finder(own)
    expect(ownIn(':party:', find)).toBe(own[1])
    for (const text of ['party', ':party: ', ':gone:', '🎉'])
      expect(ownIn(text, find)).toBeUndefined()
  })

  it('may have a name that starts with a number, which a time is not', () => {
    const at = (q: string) => emojiIn({ indicator: ':', q })
    expect([at('2fast'), at('2fast:'), at('30'), at('30:15')]).toEqual([
      '2fast',
      '2fast',
      null,
      null,
    ])
  })

  it('asks for its picture where the web app does', () => {
    expect(to(routes.emojiPicture, { id: idOf(1) })).toBe(emojiPictureUrl(idOf(1)))
  })
})
