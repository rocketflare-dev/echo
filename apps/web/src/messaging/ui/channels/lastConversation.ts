/**
 * The conversations a person opened last, newest first, kept on this computer for each workspace
 * and person. The landing at `/` reads it (`../home/Landing`). Storage may be blocked: then nothing
 * is remembered, and nothing fails.
 */
import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { useEffect } from 'react'

/** A few, so that leaving the last one falls back to the one before. */
const KEPT = 10

const keyFor = (tenantId: string, userId: string) => `echo.conversations.${tenantId}.${userId}`

export function recentConversations(tenantId: string, userId: string): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(keyFor(tenantId, userId)) ?? '[]')
    return Array.isArray(kept) ? kept.filter(id => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function rememberConversation(tenantId: string, userId: string, channelId: string) {
  const rest = recentConversations(tenantId, userId).filter(id => id !== channelId)
  try {
    localStorage.setItem(
      keyFor(tenantId, userId),
      JSON.stringify([channelId, ...rest].slice(0, KEPT))
    )
  } catch {
    // Blocked or full: the landing falls back to what the server lists.
  }
}

/** Remembers the open conversation, once the person is in it: reading a channel is not belonging. */
export function useRememberConversation({ id, isMember }: Channel) {
  const { tenant, user } = useAuth()
  const tenantId = tenant?.id
  const userId = user?.id
  useEffect(() => {
    if (isMember && tenantId && userId) rememberConversation(tenantId, userId, id)
  }, [isMember, tenantId, userId, id])
}

/**
 * Where someone lands: the newest remembered conversation they are still in, else one with
 * something unread, else the first the server lists. `undefined` for someone in none.
 */
export function landingConversation(mine: readonly Channel[], recent: readonly string[]) {
  const held = new Set(mine.map(c => c.id))
  return recent.find(id => held.has(id)) ?? (mine.find(c => c.unread) ?? mine[0])?.id
}
