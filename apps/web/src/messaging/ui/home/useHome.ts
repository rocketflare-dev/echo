/** The reader's Home (`@rocketflare/shared/home`): the page, and saying that one thing is done. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { type Home, homeSchema, type SettleItem } from '@rocketflare/shared/home/index'
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { homeKeys } from '../query-keys'

const BASE = '/api/messaging/home'
export const HOME_LISTS = ['needsYou', 'promised', 'waiting'] as const
export type HomeList = (typeof HOME_LISTS)[number]

type Key = Pick<SettleItem, 'kind' | 'messageId'>
export const itemKey = (item: Key) => `${item.kind}:${item.messageId}`

/**
 * What this browser has said is done. An answer asked for before the server heard it still has the
 * item, and it must not come back from that.
 */
const settled = new WeakMap<QueryClient, Set<string>>()
function doneHere(client: QueryClient) {
  let keys = settled.get(client)
  if (!keys) {
    keys = new Set()
    settled.set(client, keys)
  }
  return keys
}

/** `Landing` has just read it to choose where to go: the page it opens takes that answer. */
const JUST_READ_MS = 5000

export function useHome({ enabled = true, retry }: { enabled?: boolean; retry?: false } = {}) {
  const hidden = doneHere(useQueryClient())
  return useQuery({
    queryKey: homeKeys.all,
    queryFn: () => api.get(BASE, { schema: homeSchema }),
    enabled,
    ...(retry === false && { retry }),
    // Fresh each time it is opened. `Landing` waits for an answer of its own.
    refetchOnMount: ({ state }) =>
      retry !== false && !state.isInvalidated && Date.now() - state.dataUpdatedAt < JUST_READ_MS
        ? false
        : 'always',
    meta: { refetchOnSocketOpen: true },
    select: (home: Home): Home => ({
      ...home,
      needsYou: home.needsYou.filter(item => !hidden.has(itemKey(item))),
      promised: home.promised.filter(item => !hidden.has(itemKey(item))),
      waiting: home.waiting.filter(item => !hidden.has(itemKey(item))),
    }),
  })
}

/** Done with it, or (`done: false`) bring it back. Both reject when the server did not take it. */
export function useSettle() {
  const client = useQueryClient()
  return async (item: Home[HomeList][number], done: boolean) => {
    const hidden = doneHere(client)
    const key = itemKey(item)
    if (done) hidden.add(key)
    else hidden.delete(key)
    try {
      await api.put<void>(
        `${BASE}/items`,
        { kind: item.kind, messageId: item.messageId, done } satisfies SettleItem,
        { showErrorToast: false }
      )
    } catch (error) {
      if (done) hidden.delete(key)
      else hidden.add(key)
      throw error
    }
    // Cancels an answer on its way, which may be from before this.
    void client.invalidateQueries({ queryKey: homeKeys.all })
  }
}

/** Puts an undone item back where it was, without waiting to be told. */
export function useRestore() {
  const client = useQueryClient()
  return (list: HomeList, item: Home[HomeList][number], index: number) =>
    client.setQueryData<Home>(homeKeys.all, home => {
      if (!home || home[list].some(one => itemKey(one) === itemKey(item))) return home
      const items = [...home[list]]
      items.splice(index, 0, item)
      return { ...home, [list]: items }
    })
}
