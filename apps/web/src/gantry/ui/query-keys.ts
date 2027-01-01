import { GANTRY_ENTITY } from '@rocketflare/shared/gantry/index'

/** `reader`: whose connection it was read with. What one person was shown is never another's. */
export const gantryKeys = {
  all: [GANTRY_ENTITY] as const,
  me: () => [GANTRY_ENTITY, 'me'] as const,
  thing: (reader: string, url: string) => [GANTRY_ENTITY, 'thing', reader, url] as const,
  act: (url: string) => [GANTRY_ENTITY, 'act', url] as const,
}
