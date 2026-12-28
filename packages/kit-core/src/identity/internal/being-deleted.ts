/**
 * App edit (Echo). An account its owner has asked to delete (`../delete-own-account.ts`): blocked, with a
 * source that says why and whether their messages go too. Nothing lifts it, and such a person counts as
 * nobody's other owner or member. Private to kit-core.
 */
import { inArray, type SQL } from 'drizzle-orm'
import { users } from '../tables/users'

export const DELETING = 'account_deletion'
export const DELETING_WITH_MESSAGES = 'account_deletion:messages'
export const DELETING_SOURCES = [DELETING, DELETING_WITH_MESSAGES] as const

export const isBeingDeleted = (user: { blockedSource: string | null }) =>
  (DELETING_SOURCES as readonly (string | null)[]).includes(user.blockedSource)

/** For a query with `users` in its `from`. */
export const beingDeleted = (): SQL => inArray(users.blockedSource, [...DELETING_SOURCES])
