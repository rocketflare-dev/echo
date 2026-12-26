/**
 * The shape record: what every route a native screen calls takes and answers, and what a change to
 * it means for a phone built before the change.
 *
 * An old phone sends old requests and reads new answers, so the two directions are opposite:
 *
 * - a request is safe while everything an old phone could send is still accepted AND still read
 *   (a field the server now drops is not an error, but the phone's choice is silently lost);
 * - an answer is safe while everything the server can now send still parses on the old phone. A new
 *   field is safe (zod strips it), a new enum value or union variant is not.
 *
 * Shapes are JSON Schema, so a `.refine()` is not seen. That suits agent keys, which are a refined
 * string: the record is the same in every app, whatever agents it has.
 */
import { buildKitContracts } from '@rocketflare/kit-contracts/registry/contracts'
import { resolveSchema, type SchemaSource } from '@rocketflare/kit-contracts/routes/contract'
import { z } from 'zod'
import type { ClientRoute } from '../contracts/client-routes'

export type Shape = { [keyword: string]: unknown }

export interface RouteShape {
  method: string
  path: string
  auth: string
  encoding: string
  answer: string
  /** Null: the route takes or answers none. */
  query: Shape | null
  body: Shape | null
  response: Shape | null
  events: Record<string, Shape>
}

export interface ShapeRecord {
  /** The client API version these shapes were recorded at. */
  version: string
  routes: Record<string, RouteShape>
}

export interface ShapeChange {
  /** `breaking` needs a new major, `addition` at least a new minor. */
  level: 'breaking' | 'addition'
  route: string
  what: string
}

// ---- Reading the shapes ----------------------------------------------------------------------

const PROSE = new Set(['$schema', '$id', 'title', 'description', 'examples', 'deprecated'])
/** Keywords whose value maps names to schemas: a property may itself be called `title`. */
const MAPS = new Set(['properties', '$defs', 'patternProperties'])

function normalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalise)
  if (typeof value !== 'object' || value === null) return value
  const out: Shape = {}
  for (const [key, inner] of Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (PROSE.has(key)) continue
    // zod writes both; the pattern moves with zod's releases and means the same as the format.
    if (key === 'pattern' && 'format' in value) continue
    if (MAPS.has(key)) {
      const named = Object.entries(inner as Shape).sort(([a], [b]) => (a < b ? -1 : 1))
      out[key] = Object.fromEntries(named.map(([name, schema]) => [name, normalise(schema)]))
    } else out[key] = normalise(inner)
  }
  return out
}

/** What goes over the wire: `input`, since a phone parses an answer and a server a request. */
export function shapeOf(schema: z.ZodType): Shape {
  return normalise(
    z.toJSONSchema(schema, {
      io: 'input',
      unrepresentable: 'any',
      override({ zodSchema, jsonSchema }) {
        if (zodSchema._zod.def.type === 'date') {
          Object.assign(jsonSchema, { type: 'string', format: 'date-time' })
        }
      },
    })
  ) as Shape
}

export function shapesOf(routes: readonly ClientRoute[]): Record<string, RouteShape> {
  const contracts = buildKitContracts([])
  const shape = (source: SchemaSource | null | undefined) =>
    source ? shapeOf(resolveSchema(source, contracts)) : null
  return Object.fromEntries(
    routes.map(({ route, events = {} }) => [
      route.id,
      {
        method: route.method,
        path: route.path,
        auth: route.auth,
        encoding: route.encoding,
        answer: route.answer,
        query: shape(route.query),
        body: shape(route.body),
        response: shape(route.response),
        events: Object.fromEntries(Object.entries(events).map(([n, s]) => [n, shapeOf(s)])),
      },
    ])
  )
}

// ---- Comparing two shapes ---------------------------------------------------------------------

const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every(k => k in b && same((a as Shape)[k], (b as Shape)[k]))
  )
}

const show = (value: unknown) => JSON.stringify(value)
const at = (path: string, name: string) => (path ? `${path}.${name}` : name)

/** Keywords this file understands. Another one that differs is reported, never passed over. */
const KNOWN = new Set([
  ...['type', 'const', 'enum', 'anyOf', 'oneOf', 'allOf', '$ref', '$defs', 'default', 'format'],
  ...['pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum'],
  ...['exclusiveMaximum', 'items', 'prefixItems', 'minItems', 'maxItems', 'properties'],
  ...['required', 'additionalProperties', 'propertyNames'],
])

/** Bounds, and whether a larger number is the stricter one. */
const BOUNDS: [keyword: string, larger: boolean][] = [
  ['minLength', true],
  ['minItems', true],
  ['minimum', true],
  ['exclusiveMinimum', true],
  ['maxLength', false],
  ['maxItems', false],
  ['maximum', false],
  ['exclusiveMaximum', false],
]

type Side = { shape: Shape; root: Shape }

function resolved({ shape, root }: Side): Side {
  const ref = shape.$ref
  if (typeof ref !== 'string') return { shape, root }
  if (ref === '#') return resolved({ shape: root, root })
  const target = (root.$defs as Record<string, Shape> | undefined)?.[ref.replace('#/$defs/', '')]
  if (!target) throw new Error(`the shape record cannot follow ${ref}`)
  return resolved({ shape: target, root })
}

const isAny = (shape: Shape) => Object.keys(shape).every(k => k === 'default' || k === '$defs')
const variantsOf = (shape: Shape) => (shape.anyOf ?? shape.oneOf) as Shape[] | undefined
const typesOf = (shape: Shape): string[] | null =>
  shape.type === undefined ? null : ([shape.type].flat() as string[])
const valuesOf = (shape: Shape): unknown[] | null =>
  'const' in shape ? [shape.const] : Array.isArray(shape.enum) ? shape.enum : null
const jsonType = (value: unknown) =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value

/**
 * Why a value `from` allows would not be taken by `to`; empty when `to` takes every one of them.
 * It errs towards a reason: a wrong alarm costs a look, a missed one breaks phones.
 */
function refusals(
  fromSide: Side,
  toSide: Side,
  path: string,
  kind: 'request' | 'answer',
  open: readonly (readonly [Shape, Shape])[] = []
): string[] {
  const from = resolved(fromSide)
  const to = resolved(toSide)
  const [a, b] = [from.shape, to.shape]
  const where = path || 'the value'
  // Inside a schema that contains itself: already being compared further up.
  if (open.some(([x, y]) => x === a && y === b)) return []
  const seen = [...open, [a, b] as const]
  const deeper = (x: Shape, y: Shape, p: string) =>
    refusals({ shape: x, root: from.root }, { shape: y, root: to.root }, p, kind, seen)

  if (isAny(b)) return []
  if (same(a, b) && same(from.root.$defs, to.root.$defs)) return []

  const fromVariants = variantsOf(a)
  if (fromVariants) return fromVariants.flatMap(v => deeper(v, b, path))
  const toVariants = variantsOf(b)
  if (toVariants) {
    // Each type or value on its own: they may be spread over the alternatives.
    const values = valuesOf(a)
    if (values && values.length > 1) {
      return values.flatMap(v => deeper({ type: jsonType(v), const: v }, b, path))
    }
    const types = typesOf(a)
    if (types && types.length > 1) return types.flatMap(t => deeper({ ...a, type: t }, b, path))
    const tries = toVariants.map(v => deeper(a, v, path))
    if (tries.some(t => t.length === 0)) return []
    // The variant it was meant to be is the one that shares its discriminator.
    const tag = discriminator(a)
    const meant = tag ? toVariants.findIndex(v => discriminator(v) === tag) : -1
    if (meant >= 0) return tries[meant] as string[]
    return [`${where}: ${tag ?? describe(a)} is not one of the alternatives`]
  }
  if (Array.isArray(b.allOf)) return (b.allOf as Shape[]).flatMap(part => deeper(a, part, path))
  if (Array.isArray(a.allOf)) {
    const tries = (a.allOf as Shape[]).map(part => deeper(part, b, path))
    return tries.some(t => t.length === 0) ? [] : (tries[0] ?? [])
  }
  if (isAny(a)) return [`${where}: could be anything, now has to be ${describe(b)}`]

  const out: string[] = []
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!KNOWN.has(key) && !same(a[key], b[key])) out.push(`${where}: ${key} differs`)
  }

  const values = valuesOf(a)
  const allowed = valuesOf(b)
  if (values && allowed) {
    const extra = values.filter(v => !allowed.some(w => same(v, w)))
    if (extra.length > 0) out.push(`${where}: ${extra.map(show).join(', ')} is not accepted`)
    return out
  }
  if (allowed) return [...out, `${where}: only ${allowed.map(show).join(', ')} is accepted`]

  const fromTypes = typesOf(a) ?? (values ? [...new Set(values.map(jsonType))] : null)
  const toTypes = typesOf(b)
  if (toTypes) {
    const refused = (fromTypes ?? ['any type']).filter(
      t => !toTypes.includes(t) && !(t === 'integer' && toTypes.includes('number'))
    )
    if (refused.length > 0) {
      return [...out, `${where}: ${refused.join(', ')} is not accepted, only ${toTypes.join(', ')}`]
    }
  }

  for (const [keyword, larger] of BOUNDS) {
    const limit = b[keyword] as number | undefined
    if (limit === undefined) continue
    const had = a[keyword] as number | undefined
    if (had === undefined || (larger ? had < limit : had > limit)) {
      out.push(`${where}: ${keyword} ${limit} (was ${had ?? 'not limited'})`)
    }
  }
  for (const keyword of ['format', 'pattern']) {
    if (b[keyword] !== undefined && a[keyword] !== b[keyword]) {
      out.push(`${where}: has to match ${keyword} ${show(b[keyword])}`)
    }
  }
  if (fromTypes?.includes('array')) out.push(...arrayRefusals(a, b, path, deeper))
  if (fromTypes?.includes('object')) out.push(...objectRefusals(a, b, path, kind, deeper))
  return out
}

type Deeper = (x: Shape, y: Shape, path: string) => string[]

function arrayRefusals(a: Shape, b: Shape, path: string, deeper: Deeper): string[] {
  const [fromFixed, toFixed] = [a, b].map(s => (s.prefixItems as Shape[] | undefined) ?? []) as [
    Shape[],
    Shape[],
  ]
  const out: string[] = []
  for (let i = 0; i < Math.max(fromFixed.length, toFixed.length); i++) {
    const x = fromFixed[i] ?? (a.items as Shape | undefined) ?? {}
    const y = toFixed[i] ?? (b.items as Shape | undefined) ?? {}
    out.push(...deeper(x, y, `${path}[${i}]`))
  }
  // `items: false`, or none beside `prefixItems`, is not read as a schema by `isAny`.
  if (b.items === false && a.items !== false) out.push(`${path}[]: more items are not accepted`)
  else if (b.items && a.items !== false) {
    out.push(...deeper((a.items as Shape | undefined) ?? {}, b.items as Shape, `${path}[]`))
  }
  return out
}

function objectRefusals(
  a: Shape,
  b: Shape,
  path: string,
  kind: 'request' | 'answer',
  deeper: Deeper
): string[] {
  const [had, has] = [a, b].map(s => (s.properties as Record<string, Shape>) ?? {}) as [
    Record<string, Shape>,
    Record<string, Shape>,
  ]
  const always = new Set((a.required as string[] | undefined) ?? [])
  const required = (b.required as string[] | undefined) ?? []
  const [fromRest, toRest] = [a.additionalProperties, b.additionalProperties]
  const out: string[] = []

  for (const name of required) {
    if (name in had && always.has(name)) continue
    const now = name in had ? 'may now be missing' : 'is no longer sent'
    const why = kind === 'request' ? 'is now required' : `${now}, and an old phone needs it`
    out.push(`${at(path, name)} ${why}`)
  }
  for (const [name, shape] of Object.entries(had)) {
    const target = has[name]
    if (target) out.push(...deeper(shape, target, at(path, name)))
    else if (toRest === false) out.push(`${at(path, name)}: not accepted`)
    else if (typeof toRest === 'object' && toRest !== null) {
      out.push(...deeper(shape, toRest as Shape, at(path, name)))
    } else if (kind === 'request') out.push(`${at(path, name)}: no longer read`)
  }
  // A record's values, whatever their names.
  if (typeof fromRest === 'object' && fromRest !== null) {
    if (toRest === false) out.push(`${path || 'the value'}: other fields are not accepted`)
    else if (typeof toRest === 'object' && toRest !== null) {
      out.push(...deeper(fromRest as Shape, toRest as Shape, at(path, '*')))
    } else if (kind === 'request') out.push(`${at(path, '*')}: no longer read`)
    for (const [name, shape] of Object.entries(has)) {
      if (!(name in had)) out.push(...deeper(fromRest as Shape, shape, at(path, name)))
    }
  }
  if (b.propertyNames && !same(a.propertyNames, b.propertyNames)) {
    out.push(
      ...deeper(
        (a.propertyNames as Shape) ?? { type: 'string' },
        b.propertyNames as Shape,
        at(path, '(name)')
      )
    )
  }
  return out
}

/** `type "RUN_STARTED"`: the first field an object fixes to one value. */
function discriminator(shape: Shape): string | null {
  const properties = (shape.properties as Record<string, Shape> | undefined) ?? {}
  for (const [name, inner] of Object.entries(properties)) {
    if ('const' in inner) return `${name} ${show(inner.const)}`
  }
  return null
}

const describe = (shape: Shape) => discriminator(shape) ?? show(shape.type ?? shape)

/** Where two shapes differ, for a change that breaks nothing. */
function differences(a: unknown, b: unknown, path: string): string[] {
  if (same(a, b)) return []
  const objects = [a, b].every(v => typeof v === 'object' && v !== null && !Array.isArray(v))
  if (!objects) return [`${path || 'the value'} changed`]
  const [x, y] = [a as Shape, b as Shape]
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap(key => {
    const name = key === 'properties' ? path : at(path, key)
    if (!(key in x)) return [`${name} added`]
    if (!(key in y)) return [`${name} removed`]
    return differences(x[key], y[key], name)
  })
}

// ---- The policy -------------------------------------------------------------------------------

export function shapeChanges(
  recorded: ShapeRecord['routes'],
  current: ShapeRecord['routes']
): ShapeChange[] {
  const out: ShapeChange[] = []
  for (const route of Object.keys(current)) {
    if (!(route in recorded)) out.push({ level: 'addition', route, what: 'a new route' })
  }
  for (const [route, was] of Object.entries(recorded)) {
    const now = current[route]
    const breaking = (what: string) => out.push({ level: 'breaking', route, what })
    if (!now) {
      breaking('the route is gone')
      continue
    }
    for (const part of ['method', 'path', 'auth', 'encoding', 'answer'] as const) {
      if (was[part] !== now[part]) breaking(`${part} was ${was[part]}, is ${now[part]}`)
    }
    const compare = (
      part: string,
      kind: 'request' | 'answer',
      old: Shape | null,
      next: Shape | null
    ) => {
      if (same(old, next)) return
      const [from, to] = kind === 'request' ? [old, next] : [next, old]
      // Nothing was sent, or nothing was read: only a request that is now demanded matters.
      if (!old && (kind === 'answer' || part === 'query')) {
        const demanded = kind === 'request' ? ((next?.required as string[]) ?? []) : []
        if (demanded.length > 0) breaking(`${part}: ${demanded.join(', ')} is now required`)
        else out.push({ level: 'addition', route, what: `${part} added` })
        return
      }
      if (!from || !to) {
        breaking(`${part} ${old ? 'is gone' : 'is now required'}`)
        return
      }
      const reasons = refusals({ shape: from, root: from }, { shape: to, root: to }, '', kind)
      for (const reason of new Set(reasons)) breaking(`${part} ${reason}`)
      if (reasons.length > 0) return
      const found = differences(old, next, '')
      const more = found.length > 5 ? ` and ${found.length - 5} more` : ''
      const what = `${part}: ${found.slice(0, 5).join(', ')}${more}`
      out.push({ level: 'addition', route, what })
    }
    compare('query', 'request', was.query, now.query)
    compare('body', 'request', was.body, now.body)
    compare('response', 'answer', was.response, now.response)
    for (const name of new Set([...Object.keys(was.events), ...Object.keys(now.events)])) {
      const [old, next] = [was.events[name] ?? null, now.events[name] ?? null]
      compare(`event ${name}`, 'answer', old, next)
    }
  }
  return out
}

/** Whether going from `recorded` to `version` is a big enough step for `changes`. */
export function stepCovers(
  recorded: string,
  version: string,
  changes: readonly ShapeChange[]
): boolean {
  const [was, now] = [recorded, version].map(v => v.split('.').map(Number)) as [number[], number[]]
  const major = (now[0] as number) - (was[0] as number)
  const minor = (now[1] as number) - (was[1] as number)
  if (changes.some(c => c.level === 'breaking')) return major > 0
  if (changes.length > 0) return major > 0 || (major === 0 && minor > 0)
  return true
}

const listed = (changes: readonly ShapeChange[]) =>
  changes.map(c => `  ${c.level === 'breaking' ? '✖' : '+'} ${c.route}: ${c.what}`)

/**
 * The strict form, for this plugin's own repository, where the version can be raised: null only when
 * the committed record, the shapes as they are now and the version all agree.
 */
export function shapeProblem(
  record: ShapeRecord,
  current: ShapeRecord['routes'],
  version: string
): string | null {
  const changes = shapeChanges(record.routes, current)
  if (!stepCovers(record.version, version, changes)) {
    const breaks = changes.some(c => c.level === 'breaking')
    return [
      breaks
        ? `Phones built on client API ${record.version} would break against this server:`
        : `What phones may send or read has grown since client API ${record.version}:`,
      ...listed(changes),
      '',
      `In the plugin's own repository, raise CLIENT_API_VERSION (now ${version}) by a ${breaks ? 'major' : 'minor'} in`,
      `packages/plugin-mobile/src/contracts/client-api.ts, then: ${RECORD_COMMAND}`,
    ].join('\n')
  }
  if (changes.length > 0 || record.version !== version) {
    return `The client API is ${version} and its shapes are recorded at ${record.version}. Run: ${RECORD_COMMAND}`
  }
  return null
}

/**
 * The form for an app, which cannot raise the plugin's version: `breaks` fails its gate, `added` is
 * only worth a line. Each is null when there is nothing to say.
 */
export function appShapeProblems(
  record: ShapeRecord,
  current: ShapeRecord['routes']
): { breaks: string | null; added: string | null } {
  const changes = shapeChanges(record.routes, current)
  const breaking = changes.filter(c => c.level === 'breaking')
  const additions = changes.filter(c => c.level === 'addition')
  return {
    breaks:
      breaking.length === 0
        ? null
        : [
            'Phones that already have the app would break against this server:',
            ...listed(breaking),
            '',
            'Take the release of the mobile plugin made for this kit: pnpm plugin upgrade mobile',
            'If there is none yet, hold the kit upgrade until there is.',
          ].join('\n'),
    added:
      additions.length === 0
        ? null
        : [
            'The server now takes or sends more than this mobile plugin knows. Installed apps still work:',
            ...listed(additions),
          ].join('\n'),
  }
}

export const RECORD_COMMAND = 'pnpm exec tsx packages/plugin-mobile/scripts/record-shapes.ts'
