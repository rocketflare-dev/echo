/** What the phone's box holds, as a message and back. */
import {
  type Block,
  type Inline,
  parseLine,
  parseMessage,
} from '@rocketflare/shared/messages/format'
import { bodyOf, htmlOf, namesIn } from '@rocketflare/shared/messages/html'
import { describe, expect, it } from 'vitest'
import { ANA, awkward } from './awkward'

const NAMES = [{ id: ANA, name: 'Ana "A" <Ito>' }]
const there = (body: string) => bodyOf(htmlOf(body, NAMES))

describe('from the box', () => {
  it('R1: reads what the box writes on Android', () => {
    const html = `<html>\n<p>Hi <b>big</b> <code>x_y</code> <mention text="@Ana Ito" indicator="@" id="${ANA}">@Ana Ito</mention> &#127881;</p>\n<br>\n<ul>\n<li>one</li>\n<li><i>two</i></li>\n</ul>\n<ol>\n<li>a</li>\n<li>b</li>\n</ol>\n<codeblock>\n<p>a &lt; b</p>\n<br>\n<p>*c*</p>\n</codeblock>\n<blockquote>\n<p>said</p>\n</blockquote>\n</html>`
    expect(bodyOf(html)).toBe(
      `Hi *big* \`x_y\` <@${ANA}> \u{1f389}\n\n- one\n- _two_\n1. a\n2. b\n\`\`\`\na < b\n\n*c*\n\`\`\`\n> said`
    )
    expect(namesIn(html)).toEqual([{ id: ANA, name: 'Ana Ito' }])
  })

  it('R1: marks that are typed count, and one after a \\ does not', () => {
    const typed = (...lines: string[]) => bodyOf(lines.map(line => `<p>${line}</p>`).join(''))
    expect(typed('*hi* `x`', '- a', '&gt; b', '3. c')).toBe('*hi* `x`\n- a\n> b\n3. c')
    expect(typed('```', 'a *b*  c', '```')).toBe('```\na *b*  c\n```')
    expect(typed('\\*hi\\*', '\\- a')).toBe('\\*hi\\*\n\\- a')
    expect(typed('snake_case 2*3*4 5*')).toBe('snake_case 2*3*4 5\\*')
  })

  it('R1: an emoji from the list is only that emoji', () => {
    expect(
      bodyOf('<p>Hi <mention text="&#127881;" indicator=":" id="emoji">&#127881;</mention> you</p>')
    ).toBe('Hi \u{1f389} you')
  })

  it('R1: @echo typed out and followed on asks Echo, where it can be asked', () => {
    expect(bodyOf('<p>@echo why?</p>', true)).toBe('<@echo> why?')
    expect(bodyOf('<p>@echo why?</p>')).toBe('@echo why?')
    expect(bodyOf('<p>ann@echo why <code>@echo x</code></p>', true)).toBe('ann@echo why `@echo x`')
  })

  it('R1: what a message has no words for goes, and its text stays', () => {
    expect(
      bodyOf(
        '<h1>Big</h1><p><u>a</u> <a href="javascript:x">b</a><img src="x"/><script>c</script></p><mention id="x" indicator="@" text="@No one">@No one</mention>'
      )
    ).toBe('Big\na bc\n@No one')
    expect(bodyOf('')).toBe('')
  })
})

describe('to the box and back', () => {
  it.each([
    'Hi *Ana*, _see_ ~this~ `x`',
    `*<@${ANA}>* and <@channel>, <@echo> why?`,
    'a\n\n- b\n- c\n\n1. d\n2. e\n4. f',
    '> a\n> b\n```\nif (a  <  b) {\n  "c" & d\n}\n```\nend',
    '\\*not bold\\* and - this',
    '\\- not a list',
    'snake_case 2*3 \u{1f389}  two spaces',
  ])('R1: %s', body => expect(there(body)).toBe(body))

  it('R1: any message opened in the box and saved looks as it did', () => {
    const seenLine = (content: readonly Inline[]) =>
      content.flatMap(part =>
        part.kind === 'text'
          ? [...part.text].map(char => (/\s/.test(char) ? char : char + [...part.marks].sort()))
          : [part.kind + [...part.marks].sort()]
      )
    const seen = (blocks: Block[]) =>
      blocks.map(block => {
        if (block.kind === 'line') return ['line', seenLine(block.content)]
        if (block.kind === 'quote') return ['quote', block.lines.map(seenLine)]
        if (block.kind === 'code') return ['code', block.text.replace(/``` $/gm, '```')]
        return [block.kind, 'start' in block && block.start, block.items.map(seenLine)]
      })
    // Code with a ` in it cannot be written anywhere (`writeLine`).
    const unwritable = (body: string) =>
      body
        .split('\n')
        .some(line =>
          parseLine(line).some(
            part => part.kind === 'text' && part.marks.includes('code') && part.text.includes('`')
          )
        )
    for (let seed = 0; seed < 10_000; seed++) {
      const { next, words } = awkward(seed)
      const body = Array.from({ length: 1 + next(4) }, () => words(7)).join('\n')
      if (unwritable(body)) continue
      expect(seen(parseMessage(there(body))), JSON.stringify([body, htmlOf(body, NAMES)])).toEqual(
        seen(parseMessage(body))
      )
    }
  })
})
