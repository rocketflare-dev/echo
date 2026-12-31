/**
 * An app's key. Only its SHA-256 is kept, and the key alone says which workspace it is for, so finding it reads
 * across them all as the database owner. A wrong, revoked or replaced one finds nothing. Never logged.
 */
import { DomainUnavailableError, requireUnitOn } from '@rocketflare/kit-sdk/auth'
import { asDatabaseOwner } from '@rocketflare/kit-sdk/db'
import { tenants } from '@rocketflare/kit-sdk/schema-symbols'
import type { Database } from '@rocketflare/kit-sdk/types'
import { APP_KEY_PREFIX, appKeyPattern } from '@rocketflare/shared/apps/index'
import type { AppService } from '@rocketflare/shared/apps/services'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm'
import { messagingApps } from '../../db/schema'

export const hashOf = async (key: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')

/** A new key, and what is kept of it. */
export async function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const encoded = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
  const key = `${APP_KEY_PREFIX}${encoded}`
  return { key, keyHash: await hashOf(key), keyHint: key.slice(-4) }
}

export interface FoundApp {
  tenantId: string
  workspaceName: string
  id: string
  name: string
  mayNotify: boolean
  /** What it is ready-made for, and what of that is posted. */
  service: AppService | null
  events: string[]
}

/** Null too where the workspace is suspended or has turned messaging off. */
export async function findByKey(db: Database, key: string): Promise<FoundApp | null> {
  if (!appKeyPattern.test(key)) return null
  const hash = await hashOf(key)
  const a = messagingApps
  return asDatabaseOwner(db, async owner => {
    const [found] = await owner
      .select({
        tenantId: a.tenantId,
        workspaceName: tenants.name,
        id: a.id,
        name: a.name,
        mayNotify: a.mayNotify,
        service: a.service,
        events: a.events,
      })
      .from(a)
      .innerJoin(tenants, and(eq(tenants.id, a.tenantId), eq(tenants.status, 'active')))
      .where(
        and(
          or(eq(a.keyHash, hash), and(eq(a.oldKeyHash, hash), gt(a.oldKeyUntil, sql`now()`))),
          isNull(a.revokedAt)
        )
      )
    if (!found) return null
    try {
      await requireUnitOn({ db: owner, tenantId: found.tenantId }, MESSAGING_ID)
    } catch (err) {
      if (err instanceof DomainUnavailableError) return null
      throw err
    }
    return found
  })
}
