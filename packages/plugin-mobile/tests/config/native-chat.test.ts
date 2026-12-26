import { describe, expect, it } from 'vitest'
import { applyEvent, type ChatTurn, NEW_TURN } from '../../src/native/chat-turn'
import { parseInline, parseMarkdown } from '../../src/native/markdown-blocks'
import { createSseReader } from '../../src/native/sse'

describe('the event stream', () => {
  const text = ': hello\r\n\r\ndata: {"a":1}\r\n\r\nevent: x\ndata: one\ndata:two\n\ndata: cut'

  it('reads the same events however the text is cut', () => {
    for (const size of [1, 2, 3, 7, text.length]) {
      const read = createSseReader()
      const events: string[] = []
      for (let i = 0; i < text.length; i += size) events.push(...read(text.slice(i, i + size)))
      expect(events).toEqual(['{"a":1}', 'one\ntwo'])
    }
  })
})

describe('a chat turn', () => {
  const reply = (...events: object[]) =>
    events.reduce<ChatTurn>((turn, e) => applyEvent(turn, JSON.stringify(e)), NEW_TURN)
  const delta = (text: string) => ({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: text })

  it('gathers the text and ends', () => {
    const turn = reply(delta('Hel'), delta('lo'), {
      type: 'RUN_FINISHED',
      threadId: 't',
      runId: 'r',
    })
    expect(turn).toMatchObject({ text: 'Hello', doing: null, finished: true, error: null })
  })

  it('knows when the server saved the message', () => {
    const id = '6f1c1c0e-6a55-4d0c-9a0c-1f1f1f1f1f1f'
    const value = {
      conversationId: id,
      userMessageId: id,
      assistantMessageId: id,
      provider: 'workers_ai',
      model: 'm',
    }
    expect(NEW_TURN.accepted).toBe(false)
    expect(reply({ type: 'CUSTOM', name: 'kit.chat.ids', value }).accepted).toBe(true)
  })

  it('says what a tool is doing, and keeps the text when the run fails', () => {
    const start = { type: 'TOOL_CALL_START', toolCallId: 'c', toolCallName: 'search_knowledge' }
    expect(reply(start).doing).toBe('Searching documents…')
    expect(reply(delta('Half'), { type: 'RUN_ERROR', message: 'Too busy' })).toMatchObject({
      text: 'Half',
      error: 'Too busy',
      finished: true,
    })
  })

  it('ignores what it cannot read', () => {
    expect(applyEvent(NEW_TURN, 'not json')).toBe(NEW_TURN)
    expect(reply({ type: 'FROM_A_NEWER_SERVER' })).toBe(NEW_TURN)
  })
})

describe('markdown', () => {
  it('reads the blocks a model writes', () => {
    const blocks = parseMarkdown(
      '# Title\n\nOne\ntwo\n\n- a\n  - b\n1. c\n\n```ts\nconst x = 1\n\n```\n\n| A | B |\n|---|:-:|\n| 1 | 2 |\n\n> q\n\n---'
    )
    expect(blocks.map(b => b.type)).toEqual([
      'heading',
      'paragraph',
      'item',
      'item',
      'item',
      'code',
      'table',
      'quote',
      'rule',
    ])
    expect(blocks[3]).toMatchObject({ marker: '•', depth: 1 })
    expect(blocks[4]).toMatchObject({ marker: '1.' })
    expect(blocks[5]).toEqual({ type: 'code', text: 'const x = 1\n' })
    expect(blocks[6]).toMatchObject({
      rows: [
        [[{ text: 'A' }], [{ text: 'B' }]],
        [[{ text: '1' }], [{ text: '2' }]],
      ],
    })
  })

  it('shows a fence that is still being written', () => {
    expect(parseMarkdown('```\nhalf')).toEqual([{ type: 'code', text: 'half' }])
  })

  it('reads the marks inside a line and leaves the rest alone', () => {
    expect(parseInline('a **b *c*** `d*e*` [f](/g) snake_case_name 2 * 3')).toEqual([
      { text: 'a ' },
      { text: 'b ', bold: true },
      { text: 'c', bold: true, italic: true },
      { text: ' ' },
      { text: 'd*e*', code: true },
      { text: ' ' },
      { text: 'f', href: '/g' },
      { text: ' snake_case_name 2 * 3' },
    ])
    expect(parseInline('see https://a.test/x.')).toEqual([
      { text: 'see ' },
      { text: 'https://a.test/x', href: 'https://a.test/x' },
      { text: '.' },
    ])
  })
})
