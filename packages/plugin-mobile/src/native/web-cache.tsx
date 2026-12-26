/**
 * Emptying what web pages left in the app's cache folder. The server lets files and pictures stay
 * there for an hour, and only a web view can delete them, so one is made for it, with no size.
 */
import { type ReactNode, useCallback, useRef, useState } from 'react'
import { View } from 'react-native'
import { WebView } from 'react-native-webview'

/** The web view does not say when it has finished, so it is kept for this long. */
const FINISH_MS = 1000
const GIVE_UP_MS = 10_000

interface Job {
  id: number
  done(): void
}

export function useWebCache(): { empty(): Promise<void>; view: ReactNode } {
  const [job, setJob] = useState<Job | null>(null)
  const web = useRef<WebView<object>>(null)
  const line = useRef<Promise<void>>(Promise.resolve())
  const last = useRef(0)

  /** Rejects when no web view would do it. One at a time: a later call empties it again. */
  const empty = useCallback(() => {
    const run = () =>
      new Promise<void>((done, failed) => {
        const id = ++last.current
        const over = setTimeout(() => {
          setJob(null)
          failed(new Error('The web cache was not emptied'))
        }, GIVE_UP_MS)
        const finish = () => {
          clearTimeout(over)
          setJob(null)
          done()
        }
        setJob({ id, done: finish })
      })
    line.current = line.current.then(run, run)
    return line.current
  }, [])

  const view = job && (
    <View style={{ width: 0, height: 0 }}>
      <WebView<object>
        key={job.id}
        ref={web}
        source={{ html: '' }}
        onLoadEnd={() => {
          web.current?.clearCache?.(true)
          setTimeout(job.done, FINISH_MS)
        }}
      />
    </View>
  )
  return { empty, view }
}
