/** Faces typed with punctuation, in a whole message and on the phone. */
import { emoticon, withEmoticons, withLastEmoticon } from '@rocketflare/shared/reactions/emoticons'
import { describe, expect, it } from 'vitest'
import { faceIn } from '../../../../mobile/src/conversation/box'

describe('typed faces', () => {
  it('turns those that stand as a word, wherever in a message', () => {
    expect(withEmoticons(':) hi :-( (ok ;)) <3!')).toBe(
      '\u{1f642} hi \u{1f641} (ok \u{1f609}) \u2764\ufe0f!'
    )
    expect(withEmoticons('- one :D\n- two :P')).toBe('- one \u{1f604}\n- two \u{1f61b}')
    expect(withEmoticons("*good :)* :'(")).toBe('*good \u{1f642}* \u{1f622}')
  })

  it('leaves everything else to the letter', () => {
    for (const body of [
      '10:30 https://a.test/:) f(x:) :party: <30 ratio 3:0',
      '`:)` and `a :D b`',
      '*bold*:) :D*bold*',
      '```\n:)\n```',
      '[see :)](https://a.test)',
      '  odd   spacing *x',
    ])
      expect(withEmoticons(body)).toBe(body)
  })

  it('at the end, turns only one that nothing had ended', () => {
    expect(withLastEmoticon(':D then :D')).toBe(':D then \u{1f604}')
    expect(withLastEmoticon('put back :)')).toBe('put back :)')
    expect(withLastEmoticon('`:D`')).toBe('`:D`')
  })

  it('knows a curled quote, as phones write it', () => {
    expect(emoticon(':\u2019(')).toBe('\u{1f622}')
  })

  it('on the phone, turns what follows a colon at once, and waits for a name', () => {
    const at = (q: string) => faceIn({ indicator: ':', q })
    expect([at(')'), at('-('), at('D'), at('tada'), at('30')]).toEqual([
      '\u{1f642}',
      '\u{1f641}',
      undefined,
      undefined,
      undefined,
    ])
    expect(faceIn({ indicator: '@', q: ')' })).toBeUndefined()
  })
})
