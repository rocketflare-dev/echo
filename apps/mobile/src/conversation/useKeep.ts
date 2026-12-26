/** Saves the newest page of the open conversation, as it is now and not as it was when it was opened. */
import { useMobile, useQueryClient } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { channelKeys } from '@rocketflare/shared/messaging/query-keys'
import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { type FeedWindow, type HeldChannel, MOST_SAVED, savedName, toSave } from './feed'
import { BUILD } from './useConversation'

/** Each time asks the server who this is, so a busy channel is not saved at every message. */
const EVERY_MS = 30_000

export function useKeep(channel: Channel | null, data: FeedWindow | undefined) {
  const { saved, confirm } = useMobile()
  const queries = useQueryClient()
  const latest = useRef({ channel, data })
  latest.current = { channel, data }
  const kept = useRef<FeedWindow>(undefined)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const keep = useRef(() => {})
  keep.current = () => {
    clearTimeout(timer.current)
    timer.current = undefined
    const { channel, data } = latest.current
    const record = channel && data !== kept.current && toSave(channel, data, BUILD)
    if (!record) return
    kept.current = data
    const { id } = record.channel
    void confirm().then(sure => {
      // Closed because the server said it is not there: nothing of it stays.
      const open = queries.getQueryData<HeldChannel>(channelKeys.detail(id))?.channel
      if (sure && open) void saved?.write(savedName(id), record, { most: MOST_SAVED })
    })
  }

  const ready = Boolean(channel && data && toSave(channel, data))
  // The first at once, for somebody who loses the signal a moment after opening it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `data` says there is something new to save
  useEffect(() => {
    if (!ready) return
    if (!kept.current) keep.current()
    else timer.current ??= setTimeout(() => keep.current(), EVERY_MS)
  }, [ready, data])

  useEffect(() => {
    const sub = AppState.addEventListener('change', now => {
      if (now === 'background') keep.current()
    })
    return () => {
      sub.remove()
      keep.current()
    }
  }, [])
}
