import { useMobile } from '@rocketflare/plugin-mobile/native'
import { useEffect, useState } from 'react'
import { useFiles } from './FilesProvider'
import { type Failure, failureOf } from './shown'

interface Found {
  path: string | null
  uri?: string
  /** `broken`: it came, and is no picture that this phone can show. */
  failure?: Failure | 'broken'
}

/** The phone's copy of a picture of the server's, asked for when there is none. `null`: nothing to show. */
export function useShown(path: string | null, name = 'picture') {
  const { shown } = useFiles()
  const { offline } = useMobile()
  const [found, setFound] = useState<Found>(() => ({
    path,
    uri: path ? shown.peek(path) : undefined,
  }))
  const [tries, setTries] = useState({ all: 0, broken: false })
  const now = found.path === path ? found : { path }
  const settled = now.uri !== undefined || now.failure === 'gone' || now.failure === 'broken'
  // Asked for again when the connection is back, and after a tap.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `offline` and `tries` say when
  useEffect(() => {
    if (!path || settled) return
    const { uri, leave } = shown.ask(path, name)
    let here = true
    uri.then(
      uri => here && setFound({ path, uri }),
      error => here && setFound({ path, failure: failureOf(error) })
    )
    return () => {
      here = false
      leave()
    }
  }, [shown, path, name, settled, offline, tries])
  return {
    uri: now.uri,
    failure: now.failure,
    retry: () => {
      setFound({ path })
      setTries(({ all, broken }) => ({ all: all + 1, broken }))
    },
    /** It could not be drawn. Android empties an app's cache when it needs the room, so it is asked for once more. */
    onBroken: () => {
      if (!path) return
      shown.forget(path)
      setFound(tries.broken ? { path, failure: 'broken' } : { path })
      setTries(({ all }) => ({ all, broken: true }))
    },
  }
}
