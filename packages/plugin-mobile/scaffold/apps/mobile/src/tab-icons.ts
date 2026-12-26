/**
 * The tabs' icons on Android. The tab bar's own `md` icons are drawn into a new file each time the bar is, at every
 * change of a badge, and nothing deletes them. These are drawn once in a run of the app, after the last run's are gone.
 */
import { Directory, File, Paths } from 'expo-file-system'
import { type AndroidSymbol, unstable_getMaterialSymbolSourceAsync } from 'expo-symbols'
import { useEffect, useState } from 'react'
import { type ImageSourcePropType, Platform } from 'react-native'

const DRAWN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.png$/

function clearDrawn() {
  try {
    for (const one of new Directory(Paths.cache).list())
      if (one instanceof File && DRAWN.test(one.name)) one.delete()
  } catch {
    // They are in the cache: Android empties it when it needs the room.
  }
}

type Icons = Partial<Record<AndroidSymbol, ImageSourcePropType>>
let drawn: Promise<Icons> | undefined

async function draw(names: readonly AndroidSymbol[]): Promise<Icons> {
  clearDrawn()
  const all = await Promise.all(
    names.map(async name => {
      const source = await unstable_getMaterialSymbolSourceAsync(name, 24, 'white').catch(
        () => null
      )
      return source ? { [name]: source } : {}
    })
  )
  return Object.assign({}, ...all)
}

/** Empty until they are drawn, and on an iPhone, which has its own. */
export function useTabIcons(names: readonly AndroidSymbol[]): Icons {
  const [icons, setIcons] = useState<Icons>({})
  // biome-ignore lint/correctness/useExhaustiveDependencies: the tabs are always the same
  useEffect(() => {
    if (Platform.OS !== 'android') return
    drawn ??= draw(names)
    void drawn.then(setIcons)
  }, [])
  return icons
}
