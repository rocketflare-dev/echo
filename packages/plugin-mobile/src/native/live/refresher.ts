/**
 * Asking again for what events say has changed. A running request is cancelled when its key is
 * invalidated, so events that come faster than it takes would show nothing until they stopped. Here
 * the request under way finishes, then one more runs for all that came during it.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query'

/** A request that takes longer than this no longer holds back the next. */
const PATIENCE_MS = 5000

export function createRefresher(queries: QueryClient) {
  /** Key → whether another request is owed once the one under way ends. */
  const underWay = new Map<string, boolean>()
  return async (queryKey: QueryKey) => {
    const id = JSON.stringify(queryKey)
    if (underWay.has(id)) {
      underWay.set(id, true)
      return
    }
    do {
      // A first load is joined, not started over, and may have been answered before this event.
      const joins = queries
        .getQueryCache()
        .findAll({ queryKey, fetchStatus: 'fetching' })
        .some(query => query.state.data === undefined)
      underWay.set(id, joins)
      const refreshed = queries.invalidateQueries({ queryKey })
      if (queries.isFetching({ queryKey }) === 0) break
      let timer: ReturnType<typeof setTimeout> | undefined
      const patience = new Promise<void>(resolve => {
        timer = setTimeout(resolve, PATIENCE_MS)
      })
      await Promise.race([refreshed, patience])
      clearTimeout(timer)
    } while (underWay.get(id))
    underWay.delete(id)
  }
}

/** Runs at once, then no more often than this, with one more at the end for all that came between. */
export function createSeldom(run: () => void, everyMs: number) {
  let next = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const go = () => {
    timer = undefined
    next = Date.now() + everyMs
    run()
  }
  return {
    ask() {
      if (timer !== undefined) return
      const wait = next - Date.now()
      // A clock set back must not hold it up for longer.
      if (wait <= 0 || wait > everyMs) go()
      else timer = setTimeout(go, wait)
    },
    stop() {
      clearTimeout(timer)
      timer = undefined
    },
  }
}
