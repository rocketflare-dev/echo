/**
 * The sizes Echo is measured at. Each has its own local database, seeded once and kept. To measure a
 * bigger workspace, add a profile and run `pnpm load --profile <name>`: runs are only ever compared with
 * others of the same profile.
 */
export interface Profile {
  people: number
  channels: number
  /** How many channels each person is in. */
  channelsEach: number
  busyMembers: number
  busyMessages: number
  messages: number
  /** Of the busy channel's members: with Echo open, and of those, looking at the channel. */
  online: number
  viewing: number
  /** Added to every answer from the database: the round trip a Worker sees through Hyperdrive. */
  rttMs: number
}

export const profiles: Record<string, Profile> = {
  p500: {
    people: 500,
    channels: 300,
    channelsEach: 40,
    busyMembers: 300,
    busyMessages: 250_000,
    messages: 1_000_000,
    online: 200,
    viewing: 40,
    rttMs: 6,
  },
}

export const PROFILE = process.env.LOAD_PROFILE || 'p500'

export function profile(): Profile {
  const found = profiles[PROFILE]
  if (!found) throw new Error(`pnpm load: no profile ${PROFILE} (profiles.ts)`)
  return found
}
