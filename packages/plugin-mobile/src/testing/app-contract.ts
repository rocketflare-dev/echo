/**
 * The app's own half of the shape record: the routes its native screens call and the live events they
 * read, with its own version (`identity.ts`). `apps/mobile/contract.ts` lists them, `contract.shapes.json`
 * beside it is the record, and a test of the app's own compares the two.
 */
import type { z } from 'zod'
import type { ClientRoute } from '../contracts/client-routes'
import {
  type RouteShape,
  type ShapeRecord,
  shapeChanges,
  shapeOf,
  shapesOf,
  stepCovers,
} from './shapes'

export interface AppContract {
  routes: readonly ClientRoute[]
  /** What an event carries, as the screens read it, by its `entity`. */
  events?: Readonly<Record<string, z.ZodType>>
}

/** An event is sent by the server and read by the phone. */
export const liveShape = (name: string, reads: z.ZodType): RouteShape => ({
  method: 'LIVE',
  path: name,
  auth: 'signed-in',
  encoding: 'json',
  answer: 'json',
  query: null,
  body: null,
  response: shapeOf(reads),
  events: {},
})

export function appShapes({ routes, events = {} }: AppContract): Record<string, RouteShape> {
  const ids = routes.map(({ route }) => route.id)
  const twice = ids.find((id, i) => ids.indexOf(id) !== i)
  if (twice) throw new Error(`two routes in the app's contract are called ${twice}`)
  return {
    ...shapesOf(routes),
    ...Object.fromEntries(
      Object.entries(events).map(([entity, schema]) => [
        `live.${entity}`,
        liveShape(entity, schema),
      ])
    ),
  }
}

export const RECORD_APP_COMMAND =
  'pnpm exec tsx packages/plugin-mobile/scripts/record-shapes.ts --app'

const NO_VERSION = "Give the app a version of its own: `api: '1.0.0'` in apps/mobile/identity.ts"
const RECORD_IT = `Record it, from the root of the app: ${RECORD_APP_COMMAND}`

/**
 * `breaks` fails the app's gate: an installed app would stop working, or the version and the record do
 * not agree. `added` breaks nothing, and is worth a line. Each is null when there is nothing to say.
 */
export function appContractProblems(
  record: ShapeRecord,
  current: ShapeRecord['routes'],
  version: string | undefined
): { breaks: string | null; added: string | null } {
  const changes = shapeChanges(record.routes, current)
  const breaking = changes.filter(c => c.level === 'breaking')
  const additions = changes.filter(c => c.level === 'addition')
  const list = (some: typeof changes) => some.map(c => `  ${c.route}: ${c.what}`)
  if (!version) return { breaks: NO_VERSION, added: null }
  if (breaking.length > 0 && !stepCovers(record.version, version, breaking))
    return {
      breaks: [
        `Apps already installed (made with ${record.version}) would not understand this server:`,
        ...list(breaking),
        '',
        'Best: keep what they need. Leave the old field, value or route as it is, add the new one beside it',
        'as optional, and take the old one out 90 days after an app that does without it is released.',
        '',
        'If it has to go now, or installed apps may show "Update to see this" in its place:',
        `  1. raise \`api\` in apps/mobile/identity.ts (now ${version}) by a major`,
        `  2. ${RECORD_APP_COMMAND}`,
        '  3. only if older apps cannot be used at all: release the new app first, then set',
        '     MOBILE_MIN_APP_API_VERSION to its version, which stops them until they update',
      ].join('\n'),
      added: null,
    }
  if (breaking.length > 0 || record.version !== version)
    return {
      breaks: `The app's own API is ${version} and its shapes are recorded at ${record.version}. ${RECORD_IT}`,
      added: null,
    }
  return {
    breaks: null,
    added:
      additions.length === 0
        ? null
        : [
            "The app's own routes or events have grown. Installed apps still work:",
            ...list(additions),
            `Before the next app is built, raise \`api\` in apps/mobile/identity.ts by a minor. ${RECORD_IT}`,
          ].join('\n'),
  }
}

/** Why this record may not be written over the last, or null when it may. */
export function appRecordProblem(
  record: ShapeRecord | null,
  current: ShapeRecord['routes'],
  version: string | undefined
): string | null {
  if (!version) return NO_VERSION
  if (!record) return null
  const changes = shapeChanges(record.routes, current)
  if (stepCovers(record.version, version, changes)) return null
  const { breaks, added } = appContractProblems(record, current, version)
  return breaks ?? added
}
