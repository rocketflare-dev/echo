/**
 * One screen for each conversation and thread, and none of them ever changes its place on the stack. The
 * router moves the screen of a conversation that is open further down to the top, and Android's native
 * stack cannot: going Back then closes the app. So the old one is taken out and a new one put on top,
 * which draws at once from what is held.
 */
interface Routes {
  index: number
  routes: readonly { key: string }[]
}
interface Result {
  state: Routes
  affectedRouteKey?: string
}

/** One of the two is never on the stack while the other is. */
const otherKey = (key: string) => (key.endsWith('~') ? key.slice(0, -1) : `${key}~`)

export function withFreshTop<T extends Result>(before: Routes, result: T): T {
  const { state } = result
  const top = state.routes[state.index]
  const was = before.routes.findIndex(route => route.key === top?.key)
  // New, or prepared ahead; or still in its place, on top already or gone back to.
  if (!top || was < 0 || was > before.index || was === state.index) return result
  const key = otherKey(top.key)
  const routes = state.routes.map(route => (route === top ? { ...route, key } : route))
  return { ...result, state: { ...state, routes }, affectedRouteKey: key }
}
