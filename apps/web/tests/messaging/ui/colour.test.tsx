import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { IDS } from '@rocketflare/kit-testkit/integration'
import { within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PERSON_COLOURS, personColour } from '@/messaging/ui/people/colour'
import {
  CHANNEL,
  message,
  messages,
  mine,
  reply,
  rootWith,
  SAM,
  show,
  thread,
  uuid,
} from './harness'

const colourOf = (row: HTMLElement) =>
  row.querySelector('.person-avatar')?.getAttribute('data-colour')

describe('what the colours mean', () => {
  it('R12 a person keeps one colour, taken from their id and not their name', async () => {
    show({
      items: [
        message(1),
        mine(2),
        message(3, { author: { id: SAM.id, name: 'Sam Renamed', avatarUrl: null } }),
      ],
    })
    const rows = [...(await messages()).querySelectorAll<HTMLElement>('[data-row]')]
    expect(rows.map(colourOf)).toEqual(
      [SAM.id, IDS.user, SAM.id].map(id => String(personColour(id)))
    )
  })

  it('every colour is used, and the stylesheets declare each', () => {
    const used = new Set(Array.from({ length: 200 }, (_, n) => personColour(uuid(n))))
    const all = Array.from({ length: PERSON_COLOURS }, (_, n) => n + 1)
    expect([...used].sort((a, b) => a - b)).toEqual(all)
    const read = (file: string) => readFileSync(resolve('src/ui', file), 'utf8')
    for (const n of all) {
      expect(read('theme.css')).toContain(`--person-${n}:`)
      expect(read('index.css')).toContain(`[data-colour="${n}"]`)
    }
  })

  it('a day line stands above the first message of each day, and ends a run of one person', async () => {
    const at = (day: number, hour: number, minute: number) => new Date(2025, 0, day, hour, minute)
    show({
      items: [
        message(1, { createdAt: at(1, 23, 57) }),
        message(2, { createdAt: at(1, 23, 59) }),
        message(3, { createdAt: at(2, 0, 1) }),
      ],
    })
    const list = await messages()
    expect([...list.children].map(row => row.textContent)).toEqual([
      '1 Jan 2025',
      expect.stringContaining('message 1'),
      expect.stringContaining('message 2'),
      '2 Jan 2025',
      expect.stringContaining('message 3'),
    ])
    expect(within(list).getAllByText(SAM.name)).toHaveLength(2)
  })

  it('R13 the thread is a sheet of its own, and the bar and its search field are olive', async () => {
    const root = rootWith(1)
    show({ route: `/channels/${CHANNEL}?thread=${root.id}`, items: [root], replies: [reply(1)] })
    expect(await thread()).toHaveClass('thread-sheet')

    const css = readFileSync(resolve('src/ui/index.css'), 'utf8')
    expect(css).toMatch(/\.app-header \{\s*background: var\(--sidebar-surface\)/)
    // The hooks the rules hang on are the kit's and the search plugin's: they must still be there.
    const source = (path: string) => readFileSync(resolve('../../packages', path), 'utf8')
    expect(source('kit-ui/src/components/shell/Layout.tsx')).toContain('className="app-header ')
    expect(source('kit-ui/src/components/shell/WebSocketStatus.tsx')).toContain('data-status=')
    expect(source('plugin-global-search/src/ui/header/GlobalSearchTrigger.tsx')).toContain(
      'aria-keyshortcuts="Meta+K '
    )
  })
})
