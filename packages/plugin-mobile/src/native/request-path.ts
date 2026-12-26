import {
  type AnyRouteContract,
  pathOf,
  type QueryValue,
} from '@rocketflare/kit-contracts/routes/contract'

/** A contract's path with its holes and query filled in. Empty query values are left out. */
export function requestPath(
  route: AnyRouteContract,
  params: Readonly<Record<string, string>> = {},
  query: Readonly<Record<string, QueryValue>> = {}
): string {
  const search = Object.entries(query)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&')
  // A contract nobody named has no holes to its type, so the values pass untyped here.
  const path = (pathOf as (route: AnyRouteContract, params: object) => string)(route, params)
  return search ? `${path}?${search}` : path
}
