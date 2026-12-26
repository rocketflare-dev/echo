import { type EmojiList, findEmoji, loadEmoji } from '@rocketflare/shared/reactions/names'
import { useEffect, useState } from 'react'

/** The emoji a name could mean, and the one it is. The list is loaded when a name is first typed. */
export function useEmojiOptions(name: string | null) {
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
  if (name === null || !list) return { found: [], named: undefined }
  return { found: findEmoji(list, name, 8), named: list.byName.get(name.toLowerCase()) }
}
