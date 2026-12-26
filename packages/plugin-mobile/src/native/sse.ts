/** Server-sent events from text that arrives in any pieces. Returns each event's data. */
export function createSseReader(): (chunk: string) => string[] {
  let rest = ''
  let data: string[] = []
  return chunk => {
    rest += chunk
    const events: string[] = []
    for (;;) {
      const end = /\r\n|\n|\r/.exec(rest)
      // A `\r` at the very end may be half of a `\r\n`.
      if (!end || (end[0] === '\r' && end.index === rest.length - 1)) return events
      const line = rest.slice(0, end.index)
      rest = rest.slice(end.index + end[0].length)
      if (line === '') {
        if (data.length > 0) events.push(data.join('\n'))
        data = []
      } else if (line === 'data') data.push('')
      else if (line.startsWith('data:')) data.push(line.slice(line[5] === ' ' ? 6 : 5))
    }
  }
}
