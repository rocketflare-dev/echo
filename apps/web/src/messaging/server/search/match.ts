/** Matching a name: the text anywhere in it, best first. */
import { containsPattern, prefixPattern } from '@rocketflare/kit-sdk/db'
import { type SQL, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

/** 0 the whole name, 1 its start, 2 the start of a word in it, 3 anywhere, 4 not at all. */
export const nameRank = (column: AnyPgColumn | SQL, q: string): SQL<number> => sql<number>`case
  when lower(${column}) = lower(${q}) then 0
  when ${column} ilike ${prefixPattern(q)} then 1
  when ${column} ilike ${`% ${prefixPattern(q)}`} then 2
  when ${column} ilike ${containsPattern(q)} then 3
  else 4 end`
