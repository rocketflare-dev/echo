import { emojiToken } from '@rocketflare/shared/custom-emoji/index'
import { type EmojiList, findEmoji, loadEmoji } from '@rocketflare/shared/reactions/names'
import { useEffect, useState } from 'react'
import { useOwnEmoji } from '../emoji/OwnEmojiProvider'
import { ownNamed } from '../emoji/own'
import type { OwnEmoji } from '../server/read'

export interface EmojiOption {
  /** What is written in the message. */
  emoji: string
  name: string
  own?: OwnEmoji
}
const MOST = 8

/** The emoji a name could mean, the workspace's own first, and the one it is. The standard list is loaded when a name is first typed. */
export function useEmojiOptions(name: string | null) {
  const { items, find } = useOwnEmoji()
  const [list, setList] = useState<EmojiList>()
  const wanted = name !== null && !list
  useEffect(() => {
    if (!wanted) return
    let here = true
    loadEmoji().then(
      list => here && setList(list),
      () => {}
    )
    return () => {
      here = false
    }
  }, [wanted])
  if (name === null) return { found: [], named: undefined }
  const lower = name.toLowerCase()
  const own = ownNamed(items, lower)
    .slice(0, MOST)
    .map((one): EmojiOption => ({ emoji: emojiToken(one.name), name: one.name, own: one }))
  const standard = (list ? findEmoji(list, name, MOST) : []).map(
    ({ emoji, names }): EmojiOption => ({ emoji, name: names[0] ?? '' })
  )
  return {
    found: [...own, ...standard].slice(0, MOST),
    named: list?.byName.get(lower) ?? (find(lower) && emojiToken(lower)),
  }
}
