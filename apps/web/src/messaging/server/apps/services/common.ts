/**
 * What a service's webhook becomes (docs/app/apps.md). Pure. Everything read is untrusted: a wrong shape is
 * nothing, and whatever is too long is cut, never refused.
 */
import {
  CARD_TITLE_MAX,
  type CardIcon,
  cardUrlSchema,
  type NewCard,
} from '@rocketflare/shared/cards/index'
import { plainWords } from '@rocketflare/shared/cards/text'

export interface ServiceCard {
  /** Its id among the service's events (`@rocketflare/shared/apps/services`). */
  event: string
  /** One card for each thing, made from ids alone. */
  key: string
  card: NewCard
  /** False: it only changes a card that is there. */
  makes: boolean
  /** It tells only what changed: what the card there said and this one does not is kept. */
  keeps?: boolean
  /** When the service last changed the thing: an older delivery changes nothing. */
  asOf: string
  /** A status nothing takes back. */
  final?: string
  /** A status that is the end of this card: what comes after it is another. */
  ends?: string
}

type Json = Record<string, unknown>

export const object = (value: unknown): Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {}

const UNSEEN = /[^\P{Cc}\n\t]|\p{Cs}|[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu

/** A string with nothing a database refuses or a reader cannot see; '' for anything else. */
export const str = (value: unknown, max = 16_000): string =>
  typeof value === 'string'
    ? value.slice(0, max).replace(/\r\n?/g, '\n').replace(UNSEEN, '').trim()
    : ''

/** On one line, at most `max` long, never through the middle of a character. */
export function line(value: unknown, max: number): string {
  const text = str(value)
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .trim()
  return text.length <= max ? text : `${text.slice(0, max - 1).replace(/\p{Cs}$/u, '')}…`
}

export const title = (value: unknown) => line(value, CARD_TITLE_MAX)

/** An `https` address a card may hold, else nothing. */
export const link = (value: unknown): string | undefined =>
  typeof value === 'string' && !/[\s<>]/.test(value) && cardUrlSchema.safeParse(value).success
    ? value
    : undefined

export const field = (name: string, value: unknown, icon?: CardIcon, url?: unknown) => {
  const said = line(value, 500)
  const address = link(url)
  return said
    ? [{ name, value: said, ...(address && { url: address }), ...(icon && { icon }) }]
    : []
}

const EXCERPT_LINES = 1
const EXCERPT_MAX = 160

/** The first line of a description, its Markdown shown as words. */
export function excerpt(value: unknown): string | undefined {
  const lines = str(value)
    // A template's notes to whoever fills it in.
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/\bhttp:\/\//gi, '')
    .split('\n')
    .map(one => one.trim())
    .filter(Boolean)
  const kept = lines.slice(0, EXCERPT_LINES).join('\n')
  if (!kept) return
  const cut = kept.slice(0, EXCERPT_MAX).replace(/\p{Cs}$/u, '')
  return plainWords(cut.length < kept.length || lines.length > EXCERPT_LINES ? `${cut}…` : cut)
}

/** The time as one form, so that two compare as words; null where it is none. */
export function time(value: unknown): string | null {
  const at = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isNaN(at) ? null : new Date(at).toISOString()
}

/** What a card is about: a repository, or a team. */
export const source = (value: unknown, url?: unknown) => {
  const [name, address] = [line(value, 200), link(url)]
  return name ? { source: { name, ...(address && { url: address }) } } : {}
}
