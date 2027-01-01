/**
 * The list itself: opens where it is told to, and from then on what is being read stays where it is,
 * whatever loads around it. At the bottom it follows new messages.
 */
import { TextButton, useColors } from '@rocketflare/plugin-mobile/native'
import { useIsFocused } from 'expo-router'
import {
  type ReactElement,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { ActivityIndicator, FlatList, type ListViewToken, View } from 'react-native'
import { createOnScreen, OnScreen } from './on-screen'
import { type Measured, runningOut, staysAtBottom } from './place'
import { newestShown, type Row } from './rows'

export interface End {
  more: boolean
  loading: boolean
  failed: boolean
  load: () => Promise<void>
}

export interface ListHandle {
  toBottom(): void
  toRow(index: number): void
}

/** Every row of the first page is drawn at once: it can only be opened at a row whose place is known. */
const DRAWN_AHEAD = 60
const NOWHERE: Measured = { y: 0, viewport: 0, content: 0 }
/** The day above the first message moves when older ones come: the message itself is what is held. */
const HOLD = { minIndexForVisible: 1 }
/** Any part of a row counts. */
const SEEN = { viewAreaCoveragePercentThreshold: 0 }

export function MessageList({
  ref,
  rows,
  openAt,
  atBottom,
  older,
  newer,
  empty,
  onFollowing,
  onShown,
  renderRow,
}: {
  ref: Ref<ListHandle>
  rows: Row[]
  /** The row to open at; `-1` for the bottom. */
  openAt: number
  /** Whether the reader is at the newest message, for whoever adds to the list. */
  atBottom: RefObject<boolean>
  older: End
  newer: End
  empty: ReactElement
  onFollowing: (following: boolean) => void
  /** The newest message that has been on screen. */
  onShown: (seq: number) => void
  renderRow: (row: Row) => ReactElement
}) {
  const list = useRef<FlatList<Row>>(null)
  const [first] = useState({ row: openAt, drawn: Math.max(DRAWN_AHEAD, rows.length) })
  const [landed, setLanded] = useState(false)
  const isLanded = useRef(false)
  const c = useColors()
  const last = useRef(NOWHERE)
  const onScreen = useRef(0)
  /** Where a jump is on its way to, while rows on that way are still being measured. */
  const heading = useRef<number>(null)

  const latest = useRef({ older, newer, onFollowing, onShown })
  latest.current = { older, newer, onFollowing, onShown }

  const follow = useCallback(
    (following: boolean) => {
      if (atBottom.current === following) return
      atBottom.current = following
      latest.current.onFollowing(following)
    },
    [atBottom]
  )

  const measure = useCallback(
    (now: Measured) => {
      const before = last.current
      last.current = now
      if (!isLanded.current) return
      const { older, newer } = latest.current
      follow(!newer.more && staysAtBottom(atBottom.current, before, now))
      const out = runningOut(now)
      if (older.loading || newer.loading) return
      if (out.older && older.more && !older.failed) void older.load()
      else if (out.newer && newer.more && !newer.failed) void newer.load()
    },
    [atBottom, follow]
  )

  const toRow = useCallback((index: number) => {
    heading.current = index
    list.current?.scrollToIndex({ index, animated: false, viewPosition: 0 })
  }, [])

  /** The view's own end. The list's is worked out from its rows, and some may not be measured yet. */
  const end = useCallback(
    () => list.current?.getScrollResponder()?.scrollToEnd({ animated: false }),
    []
  )

  const land = useCallback(() => {
    if (first.row >= 0) toRow(first.row)
    else end()
  }, [first, toRow, end])

  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  const again = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(
    () => () => {
      clearTimeout(settle.current)
      clearTimeout(again.current)
    },
    []
  )
  /** To the end, and once more: Android may carry out the first before the new row is in place. */
  const stay = useCallback(() => {
    end()
    clearTimeout(again.current)
    again.current = setTimeout(() => {
      if (atBottom.current) end()
    }, 60)
  }, [atBottom, end])

  const onContent = (_width: number, content: number) => {
    if (isLanded.current) {
      if (atBottom.current) stay()
      measure({ ...last.current, content })
      return
    }
    last.current = { ...last.current, content }
    land()
    // Once more when the rows have stopped changing size, and only then is it shown.
    clearTimeout(settle.current)
    settle.current = setTimeout(() => {
      land()
      isLanded.current = true
      const { viewport, content } = last.current
      const isEnd = first.row < 0 || content <= viewport
      atBottom.current = isEnd && !latest.current.newer.more
      latest.current.onFollowing(atBottom.current)
      setLanded(true)
      latest.current.onShown(onScreen.current)
    }, 50)
  }

  // A message below the fold is not seen; one that is followed is.
  useEffect(() => {
    if (landed && atBottom.current) onShown(newestShown(rows))
  }, [landed, atBottom, rows, onShown])

  // Another screen over this one covers them all.
  const focused = useIsFocused()
  const [visible] = useState(createOnScreen)
  useEffect(() => visible.uncover(landed && focused), [visible, landed, focused])
  useEffect(() => visible.stop, [visible])

  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const shown = viewableItems.map(token => token.item as Row)
    visible.show(shown.flatMap(row => ('message' in row ? [row.message.id] : [])))
    onScreen.current = newestShown(shown)
    if (isLanded.current) latest.current.onShown(onScreen.current)
  })

  useImperativeHandle(
    ref,
    () => ({
      toRow,
      toBottom() {
        follow(true)
        stay()
      },
    }),
    [follow, toRow, stay]
  )

  return (
    <OnScreen value={visible}>
      <FlatList
        ref={list}
        data={rows}
        keyExtractor={row => row.key}
        renderItem={({ item }) => renderRow(item)}
        style={{
          flex: 1,
          opacity: landed || rows.length === 0 ? 1 : 0,
          backgroundColor: c.surface,
        }}
        contentContainerStyle={{ flexGrow: 1, paddingVertical: 8 }}
        initialNumToRender={first.drawn}
        maxToRenderPerBatch={DRAWN_AHEAD}
        maintainVisibleContentPosition={HOLD}
        // A tap on a button counts with the keyboard up; one beside them closes it.
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) =>
          measure({
            y: contentOffset.y,
            viewport: layoutMeasurement.height,
            content: contentSize.height,
          })
        }
        onContentSizeChange={onContent}
        onLayout={({ nativeEvent: { layout } }) => {
          last.current = { ...last.current, viewport: layout.height }
          if (isLanded.current && atBottom.current) stay()
        }}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false })
          setTimeout(() => {
            if (heading.current === index) toRow(index)
          }, 50)
        }}
        onScrollBeginDrag={() => {
          heading.current = null
        }}
        viewabilityConfig={SEEN}
        onViewableItemsChanged={onViewable}
        // A thread has its original above them, so there it is a row.
        ListHeaderComponent={
          rows[0]?.kind === 'day' && rows[1]?.kind === 'root' ? undefined : (
            <EndOfList end={older} what="Older" />
          )
        }
        ListFooterComponent={<EndOfList end={newer} what="Newer" />}
        ListEmptyComponent={empty}
      />
    </OnScreen>
  )
}

/** Says a page is on its way, or that it did not come. */
export function EndOfList({ end, what }: { end: End; what: 'Older' | 'Newer' }) {
  const c = useColors()
  if (!end.more) return null
  return (
    <View style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}>
      {end.failed && !end.loading ? (
        <TextButton
          label={`${what} messages did not load. Try again`}
          onPress={() => void end.load()}
        />
      ) : (
        <ActivityIndicator
          accessibilityLabel={`Loading ${what.toLowerCase()} messages`}
          color={c.brand}
        />
      )}
    </View>
  )
}
