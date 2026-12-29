import { type EmojiList, loadEmoji } from '@rocketflare/shared/reactions/names'
import { useEffect, useState } from 'react'

/** The names standard emoji have, which nothing else may take. Undefined until the list is here. */
export function useStandardNames() {
  const [names, setNames] = useState<EmojiList['byName']>()
  useEffect(
    () =>
      void loadEmoji().then(
        list => setNames(list.byName),
        () => {}
      ),
    []
  )
  return names
}
