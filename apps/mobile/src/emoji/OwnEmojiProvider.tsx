/** The workspace's own emoji: one list for every row, kept on the phone so offline draws them too. */
import { type Loaded, loadSaved, useMobile, useQuery } from '@rocketflare/plugin-mobile/native'
import { CUSTOM_EMOJI_ENTITY } from '@rocketflare/shared/custom-emoji/index'
import { createContext, type ReactNode, useContext, useMemo } from 'react'
import { emojiReader, type OwnEmoji } from '../server/read'
import { routes } from '../server/routes'
import { finder } from './own'

/** Its root is what the server's nudge names, when one is added or removed. */
const KEY = [CUSTOM_EMOJI_ENTITY, 'list'] as const
const NONE: OwnEmoji[] = []

interface Own {
  items: readonly OwnEmoji[]
  find(name: string): OwnEmoji | undefined
}
const Context = createContext<Own>({ items: NONE, find: () => undefined })

export function OwnEmojiProvider({ children }: { children: ReactNode }) {
  const { api, saved, confirm } = useMobile()
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: (): Promise<Loaded<{ items: OwnEmoji[] }>> =>
      loadSaved({
        saved,
        confirm,
        name: 'emoji',
        schema: emojiReader,
        ask: async () => emojiReader.parse(await api.ask(routes.emoji)),
      }),
    // An older server has none: their names are shown.
    retry: false,
  })
  const items = data?.data.items ?? NONE
  const value = useMemo(() => ({ items, find: finder(items) }), [items])
  return <Context value={value}>{children}</Context>
}

export const useOwnEmoji = () => useContext(Context)
