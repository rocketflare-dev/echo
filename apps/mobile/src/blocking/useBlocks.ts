/** Whom this person has blocked in this workspace, and blocking. Kept on the phone, so offline covers them too. */
import {
  type Loaded,
  loadSaved,
  messageOf,
  useMobile,
  useQuery,
  useQueryClient,
} from '@rocketflare/plugin-mobile/native'
import { type Blocks, MESSAGING_BLOCKS_ENTITY } from '@rocketflare/shared/blocking/index'
import type { Person } from '@rocketflare/shared/channels/index'
import { useMemo } from 'react'
import { say } from '../conversation/say'
import { blocksReader } from '../server/read'
import { routes } from '../server/routes'
import { BLOCK_WARNING, nameOf, type Someone, withBlocked, withoutBlocked } from './blocked'

/** Its root is what the server's nudge names, when they block someone on another device. */
const KEY = [MESSAGING_BLOCKS_ENTITY, 'list'] as const
const NOBODY: Person[] = []

export function useBlocks() {
  const { api, saved, confirm } = useMobile()
  const { data, isFetched } = useQuery({
    queryKey: KEY,
    queryFn: (): Promise<Loaded<Blocks>> =>
      loadSaved({
        saved,
        confirm,
        name: 'blocks',
        schema: blocksReader,
        ask: async () => blocksReader.parse(await api.ask(routes.blocks)),
      }),
    // Conversations wait for the first answer, a failure included.
    retry: false,
  })
  const people = data?.data.items ?? NOBODY
  const ids = useMemo<ReadonlySet<string>>(() => new Set(people.map(one => one.id)), [people])
  /** Answered once, if only that it cannot be: an older server does not know of blocking. */
  return { people, ids, settled: isFetched }
}

export function useBlocking() {
  const { api } = useMobile()
  const queries = useQueryClient()
  return useMemo(() => {
    const change = (next: (people: readonly Person[]) => Person[]) => {
      queries.setQueryData<Loaded<Blocks>>(KEY, held => ({
        savedAt: null,
        data: { items: next(held?.data.items ?? NOBODY) },
      }))
      void queries.invalidateQueries({ queryKey: KEY })
    }
    const put = (person: Someone) =>
      api
        .ask(routes.block, { params: { userId: person.id } })
        .then(() => change(people => withBlocked(people, person)))
        .catch(error => say('Not blocked', messageOf(error)))
    return {
      /** Asks first. */
      block(person: Someone) {
        say(`Block ${nameOf(person)}?`, BLOCK_WARNING, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Block', style: 'destructive', onPress: () => void put(person) },
        ])
      },
      unblock: ({ id }: { id: string }) =>
        api
          .ask(routes.unblock, { params: { userId: id } })
          .then(() => change(people => withoutBlocked(people, id)))
          .catch(error => say('Not unblocked', messageOf(error))),
    }
  }, [api, queries])
}
