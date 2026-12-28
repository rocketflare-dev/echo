export const ANA = '00000000-0000-4000-8000-000000000001'

/** Awkward input, the same each run. */
export function awkward(seed: number) {
  let state = seed + 1
  const next = (below: number) => {
    state = (state * 48271) % 2147483647
    return state % below
  }
  const bits = [
    '*',
    '_',
    '~',
    '`',
    '\\',
    ' ',
    ' ',
    'a',
    'b1',
    '.',
    ',',
    '(',
    ')',
    '-',
    '- ',
    '> ',
    '1. ',
    '•',
    '```',
    'https://a.test/x_y',
    'www.b.test',
    `<@${ANA}>`,
    '<@echo>',
    '\u{1f44d}',
    '\u{1f468}\u{200d}\u{1f469}',
    'é',
    '@',
    '[',
    ']',
    '](https://a.test/q)',
    '[w](https://a.test/q)',
  ]
  const words = (most: number) =>
    Array.from({ length: next(most) }, () => bits[next(bits.length)]).join('')
  return { next, words }
}
