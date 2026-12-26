/** The files of the person signed in: what waits to be sent, and what was loaded to be shown. They go with them. */
import { useMobile } from '@rocketflare/plugin-mobile/native'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react'
import { createPhoneFiles, type PhoneFiles } from './device'
import { createShown, type Shown } from './shown'

const MB = 1024 * 1024

interface Files {
  phone: PhoneFiles
  shown: Shown
}
const Context = createContext<Files | null>(null)

export function FilesProvider({ children }: { children: ReactNode }) {
  const { api, saved } = useMobile()
  // Whoever signs in next has a tree of their own, and so another of these.
  const [files] = useState((): Files => {
    const phone = createPhoneFiles(saved, api)
    const { copy, remove } = phone
    return { phone, shown: createShown({ copy, remove, mostBytes: 200 * MB, atOnce: 3 }) }
  })
  const [ready, setReady] = useState(false)
  useEffect(() => {
    files.phone.ready().then(
      () => setReady(true),
      () => {}
    )
    return () => files.shown.empty()
  }, [files])
  // Told again once the folder is known, for whoever draws a file from it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ready` is what changed
  const value = useMemo(() => ({ ...files }), [files, ready])
  return <Context value={value}>{children}</Context>
}

export function useFiles(): Files {
  const files = useContext(Context)
  if (!files) throw new Error('This belongs inside <FilesProvider>')
  return files
}
