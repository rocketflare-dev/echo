/**
 * The reader's Home: what needs them, what they said they would do and what they are waiting on, which are only
 * their own, and the cards in their channels that wait for someone. Nothing here is written by a model.
 */
import { SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import type { Home, HomeItem } from '@rocketflare/shared/home/index'
import { useState } from 'react'
import { Link } from 'react-router'
import { HomeRow, UndoLine } from './HomeRow'
import { HomeSection } from './HomeSection'
import { HOME_LISTS, type HomeList, itemKey, useHome, useRestore, useSettle } from './useHome'
import { WaitingForSomeone } from './WaitingForSomeone'

/** Where the reading is turned on and off. */
export const READING_SWITCH = '/profile?tab=privacy'

const TITLES: Record<HomeList, string> = {
  needsYou: 'Needs you',
  promised: 'You said you would',
  waiting: 'Waiting on others',
}
const FAILED = "That didn't save. Try again."

/** An item said done on this visit: its place holds Undo for a while. */
interface Settled {
  list: HomeList
  item: HomeItem
  index: number
  saving: boolean
  failed: boolean
}

const today = () =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date()
  )

export function HomePage() {
  const home = useHome()
  if (home.data) return <Lists home={home.data} />
  return (
    <div className="mx-auto w-full max-w-3xl">
      {home.isError ? (
        <div role="alert" className="space-y-2 text-sm">
          <p>{home.error.message}</p>
          <button
            type="button"
            className="btn btn-sm pointer-coarse:min-h-11"
            onClick={() => home.refetch()}
          >
            Try again
          </button>
        </div>
      ) : (
        <SkeletonRows rows={5} />
      )}
    </div>
  )
}

function Lists({ home }: { home: Home }) {
  const settle = useSettle()
  const restore = useRestore()
  const [settled, setSettled] = useState<ReadonlyMap<string, Settled>>(new Map())
  /** Items whose Done did not save. */
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set())

  const keep = (key: string, entry: Settled | null) =>
    setSettled(map => {
      const next = new Map(map)
      if (entry) next.set(key, entry)
      else next.delete(key)
      return next
    })
  const mark = (key: string, on: boolean) =>
    setFailed(set => {
      const next = new Set(set)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })

  const done = async (list: HomeList, item: HomeItem, index: number) => {
    const key = itemKey(item)
    const entry = { list, item, index, saving: true, failed: false }
    mark(key, false)
    keep(key, entry)
    try {
      await settle(item, true)
      keep(key, { ...entry, saving: false })
    } catch {
      keep(key, null)
      mark(key, true)
    }
  }

  const undo = async (entry: Settled) => {
    const key = itemKey(entry.item)
    const saved = settle(entry.item, false)
    keep(key, null)
    restore(entry.list, entry.item, entry.index)
    try {
      await saved
    } catch {
      keep(key, { ...entry, saving: false, failed: true })
    }
  }

  const sections = HOME_LISTS.map(list => {
    const rows: (HomeItem | Settled)[] = home[list].filter(item => !settled.has(itemKey(item)))
    const count = rows.length
    for (const entry of [...settled.values()]
      .filter(one => one.list === list)
      .sort((a, b) => a.index - b.index))
      rows.splice(entry.index, 0, entry)
    return { list, rows, count }
  }).filter(section => section.rows.length > 0)
  const waitingOnMe = sections.find(section => section.list === 'needsYou')?.count ?? 0

  const cards = home.waitingForSomeone
  /** What the line at the foot is about: apps' cards were not found by reading. */
  const found = cards.items.length ? sections.length > 0 && 'the rest' : 'these'
  const drawn = (list: HomeList) => {
    const section = sections.find(one => one.list === list)
    return (
      section && (
        <HomeSection id={list} title={TITLES[list]} count={section.count}>
          {section.rows.map((row, index) =>
            'saving' in row ? (
              <UndoLine
                key={itemKey(row.item)}
                saving={row.saving}
                error={row.failed ? FAILED : undefined}
                onUndo={() => undo(row)}
                onExpire={() => keep(itemKey(row.item), null)}
              />
            ) : (
              <HomeRow
                key={itemKey(row)}
                item={row}
                error={failed.has(itemKey(row)) ? FAILED : undefined}
                onDone={() => done(list, row, index)}
              />
            )
          )}
        </HomeSection>
      )
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-7">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold leading-tight">{today()}</h1>
        {waitingOnMe > 0 && (
          <p className="text-muted">
            {waitingOnMe === 1 ? '1 thing needs you.' : `${waitingOnMe} things need you.`}
          </p>
        )}
      </header>

      {!home.reading && (
        <p className="text-sm">
          Echo is not reading your conversations, so this shows only mentions, unread direct
          messages and what apps are waiting for.{' '}
          {home.readingAllowed ? (
            <Link to={READING_SWITCH} className="link">
              Turn reading on
            </Link>
          ) : (
            'Your workspace has turned this off.'
          )}
        </p>
      )}

      {sections.length === 0 && !cards.items.length && (
        <p className="text-muted">You're all caught up. Nothing needs you right now.</p>
      )}

      {drawn('needsYou')}
      <WaitingForSomeone cards={cards} />
      {drawn('promised')}
      {drawn('waiting')}

      <p className="text-muted text-xs">
        {found && `Echo found ${found} in conversations you can open. `}Only you see this page.
        {found && ' It can miss things, or get them wrong.'}{' '}
        <Link to={READING_SWITCH} className="link">
          Choose what Echo reads
        </Link>
      </p>
    </div>
  )
}
