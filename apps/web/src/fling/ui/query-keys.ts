import { FLING_ENTITY, type FlingListQuery } from '@rocketflare/shared/fling/index'

export const flingKeys = {
  all: [FLING_ENTITY] as const,
  me: () => [FLING_ENTITY, 'me'] as const,
  connection: () => [FLING_ENTITY, 'connection'] as const,
  list: (list: FlingListQuery['list'], q: string) => [FLING_ENTITY, 'list', list, q] as const,
  card: (url: string) => [FLING_ENTITY, 'card', url] as const,
  site: (name: string) => [FLING_ENTITY, 'site', name] as const,
  updates: (name: string) => [FLING_ENTITY, 'updates', name] as const,
}

export const flingQueryKeys = { [FLING_ENTITY]: flingKeys } as const
