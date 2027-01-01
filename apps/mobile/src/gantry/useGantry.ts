/** Gantry as the reader has it, what is behind a link, and doing something with it: as on the web, `docs/app/gantry.md`. */
import {
  ApiError,
  type MobileApi,
  useMobile,
  useMutation,
  useQuery,
  useQueryClient,
  useSession,
} from '@rocketflare/plugin-mobile/native'
import {
  GANTRY_ENTITY,
  GANTRY_ID,
  GANTRY_NOT_CONNECTED,
  type GantryDone,
} from '@rocketflare/shared/gantry/index'
import { thingLoader } from '@rocketflare/shared/gantry/load'
import type { GantryAct } from '@rocketflare/shared/gantry/offer'
import { useEffect, useRef } from 'react'
import { gantryDoneReader, gantryLinksReader, gantryStatusReader } from '../server/read'
import { routes } from '../server/routes'

const ME = [GANTRY_ENTITY, 'me'] as const

/** Undefined where this person has none: in a workspace without it, for a guest, and on a server from before 0.37.0. */
export function useGantry(wanted: boolean) {
  const { api, state, offline } = useMobile()
  const has = state.status === 'signed-in' && (state.session.domains?.includes(GANTRY_ID) ?? false)
  const { data } = useQuery({
    queryKey: ME,
    queryFn: async () => gantryStatusReader.parse(await api.ask(routes.gantry)),
    staleTime: 5 * 60 * 1000,
    // They may have been to the browser to connect.
    refetchOnWindowFocus: query => (query.state.data?.state === 'connected' ? true : 'always'),
    retry: false,
    enabled: has && wanted && !offline,
  })
  return has ? data : undefined
}

const loaders = new WeakMap<MobileApi, ReturnType<typeof thingLoader>>()
function loaderOf(api: MobileApi) {
  const held = loaders.get(api)
  if (held) return held
  const made = thingLoader(
    async urls =>
      gantryLinksReader.parse(await api.ask(routes.gantryLinks, { body: { urls } })).things
  )
  loaders.set(api, made)
  return made
}

const useThingKey = (url: string) => {
  const { user, tenant } = useSession()
  return [GANTRY_ENTITY, 'thing', `${tenant?.id}:${user.id}`, url] as const
}

/**
 * What is behind a link, for a minute. Read again when the app comes back to the front and when `changes` does (the
 * posted card), and never while the message is off the screen. Nothing of it is saved on the phone.
 */
export function useThing(
  url: string,
  { onScreen, changes }: { onScreen: boolean; changes: string }
) {
  const { api, offline } = useMobile()
  const queries = useQueryClient()
  const queryKey = useThingKey(url)
  const found = useQuery({
    queryKey,
    queryFn: () => loaderOf(api)(url),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: 'always',
    retry: false,
    enabled: onScreen && !offline,
  })
  const read = useRef(changes)
  useEffect(() => {
    if (read.current === changes) return
    read.current = changes
    void queries.invalidateQueries({ queryKey })
  })
  const lost = found.error instanceof ApiError && found.error.code === GANTRY_NOT_CONNECTED
  useEffect(() => {
    if (lost) void queries.invalidateQueries({ queryKey: ME })
  }, [lost, queries])
  return found
}

function send(api: MobileApi, url: string, act: GantryAct): Promise<unknown> {
  switch (act.route) {
    case 'answer':
      return api.ask(routes.gantryAnswer, { body: { url, ...act.body } })
    case 'note':
      return api.ask(routes.gantryNote, { body: { url, ...act.body } })
    case 'upgrade':
      return api.ask(routes.gantryUpgrade, { body: { url, ...act.body } })
    case 'end':
      return api.ask(routes.gantryEnd, { body: { url } })
    case 'again':
      return api.ask(routes.gantryAgain, { body: { url } })
    case 'work':
      return api.ask(routes.gantryWork, { body: { url } })
    case 'triage':
      return api.ask(routes.gantryTriage, { body: { url } })
  }
}

/** One thing at a time with each link, wherever its buttons are: a second press while it is under way does nothing. */
export function useAct(url: string) {
  const { api } = useMobile()
  const queries = useQueryClient()
  const queryKey = useThingKey(url)
  const mutationKey = [GANTRY_ENTITY, 'act', url]
  const act = useMutation({
    mutationKey,
    mutationFn: async (what: GantryAct): Promise<GantryDone> =>
      gantryDoneReader.parse(await send(api, url, what)),
    // Also after a refusal: somebody was first, or it is over. The buttons wait until it is known.
    onSettled: () => queries.invalidateQueries({ queryKey }),
  })
  const start = (what: GantryAct, on?: Parameters<typeof act.mutate>[1]): boolean => {
    if (queries.isMutating({ mutationKey })) return false
    act.mutate(what, on)
    return true
  }
  return { start, busy: act.isPending }
}
