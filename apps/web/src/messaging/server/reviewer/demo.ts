/**
 * The workspace a store's reviewer sees: one channel, and two made-up people talking in it, one of whom they
 * can report and block. Its ids are fixed, so making it again fills in only what is missing.
 */
import { tenants, tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { messagingChannelMembers, messagingChannels, messagingMessages } from '../../db/schema'
import type { Db } from '../store'

const id = (n: number) => `5e0de300-0000-4000-8000-${String(n).padStart(12, '0')}`

export const DEMO_TENANT_ID = id(1)
const CHANNEL_ID = id(2)
/** Plain members with addresses that no mail reaches: nobody signs in as them, and no report is mailed to them. */
const MAYA = { id: id(11), name: 'Maya Lindqvist', email: 'maya@echo-demo.invalid' }
const TOM = { id: id(12), name: 'Tom Okafor', email: 'tom@echo-demo.invalid' }

const SAID = [
  [MAYA, 'Morning! The new menu goes live on Friday. Could someone check the prices?'],
  [TOM, 'I will do it this afternoon. Is the soup still on it?'],
  [MAYA, 'Yes, and the *pumpkin ravioli* is back for the winter.'],
  [TOM, 'Prices checked. Two were out of date, both fixed now.'],
] as const

/** `db` is the owner's handle: the person has no workspace yet. */
export async function makeDemoWorkspace(db: Db): Promise<void> {
  await db.transaction(async tx => {
    await tx
      .insert(tenants)
      .values({ id: DEMO_TENANT_ID, name: 'Demo Kitchen', slug: 'demo-kitchen-5e0de3' })
      .onConflictDoNothing()
    await tx.insert(users).values([MAYA, TOM]).onConflictDoNothing()
    await tx
      .insert(tenantUsers)
      .values(
        [MAYA, TOM].map(who => ({
          tenantId: DEMO_TENANT_ID,
          userId: who.id,
          role: 'member' as const,
        }))
      )
      .onConflictDoNothing()
    const [channel] = await tx
      .insert(messagingChannels)
      .values({
        id: CHANNEL_ID,
        tenantId: DEMO_TENANT_ID,
        kind: 'public',
        name: 'general',
        createdByUserId: MAYA.id,
        // Whoever is new to the workspace is put in it.
        isStarting: true,
        lastSeq: SAID.length,
        lastRev: SAID.length,
      })
      .onConflictDoNothing()
      .returning({ id: messagingChannels.id })
    if (!channel) return
    await tx.insert(messagingChannelMembers).values(
      [MAYA, TOM].map(who => ({
        tenantId: DEMO_TENANT_ID,
        channelId: CHANNEL_ID,
        userId: who.id,
        lastReadSeq: SAID.length,
      }))
    )
    const start = Date.now() - SAID.length * 60_000
    await tx.insert(messagingMessages).values(
      SAID.map(([who, body], i) => ({
        tenantId: DEMO_TENANT_ID,
        channelId: CHANNEL_ID,
        authorUserId: who.id,
        clientId: crypto.randomUUID(),
        seq: i + 1,
        rev: i + 1,
        body,
        createdAt: new Date(start + i * 60_000),
      }))
    )
  })
}
