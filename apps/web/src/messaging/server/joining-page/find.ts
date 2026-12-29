/**
 * A community channel by its page's address (`@rocketflare/shared/joining-page`), for whoever is signed out: the
 * page and the sign-in that starts there. The address is one across every workspace and is asked before any
 * workspace is known, so this reads as the database owner. Each query after the first names the channel's own.
 */
import { DomainUnavailableError, requireUnitOn } from '@rocketflare/kit-sdk/auth'
import { asDatabaseOwner } from '@rocketflare/kit-sdk/db'
import { tenants } from '@rocketflare/kit-sdk/schema-symbols'
import type { Database } from '@rocketflare/kit-sdk/types'
import { COMMUNITY_MAX_PEOPLE } from '@rocketflare/shared/community/index'
import type { JoiningPage } from '@rocketflare/shared/joining-page/index'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { and, count, eq } from 'drizzle-orm'
import { messagingChannelMembers, messagingChannels } from '../../db/schema'

export interface FoundPage {
  tenantId: string
  channelId: string
  name: string
  about: string
  workspaceName: string
  pictureFileId: string | null
  people: number
  state: JoiningPage['state']
}

/** Null when there is none, or its workspace is suspended or has turned messaging off. */
export async function findPage(db: Database, slug: string): Promise<FoundPage | null> {
  return asDatabaseOwner(db, async owner => {
    const c = messagingChannels
    const [row] = await owner
      .select({
        tenantId: c.tenantId,
        channelId: c.id,
        name: c.name,
        about: c.communityAbout,
        open: c.communityOpen,
        pictureFileId: c.pictureFileId,
        workspaceName: tenants.name,
      })
      .from(c)
      .innerJoin(tenants, eq(tenants.id, c.tenantId))
      .where(and(eq(c.communitySlug, slug), eq(c.isCommunity, true), eq(tenants.status, 'active')))
    if (!row) return null
    try {
      await requireUnitOn({ db: owner, tenantId: row.tenantId }, MESSAGING_ID)
    } catch (err) {
      if (err instanceof DomainUnavailableError) return null
      throw err
    }
    const m = messagingChannelMembers
    const [members] = await owner
      .select({ total: count() })
      .from(m)
      .where(and(eq(m.tenantId, row.tenantId), eq(m.channelId, row.channelId)))
    const people = members?.total ?? 0
    const { open, name, ...page } = row
    return {
      ...page,
      name: name ?? '',
      people,
      state: !open ? 'closed' : people >= COMMUNITY_MAX_PEOPLE ? 'full' : 'open',
    }
  })
}
