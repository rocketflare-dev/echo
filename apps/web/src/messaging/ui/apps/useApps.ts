/**
 * The workspace's apps (`@rocketflare/shared/apps`): their lists and what changes them.
 *
 * A change is not a mutation of the query client's: an answer that holds a key would be kept there. It is held by
 * the screen that shows it, and by nothing else.
 */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import {
  appKeySchema,
  appListSchema,
  appSchema,
  type CreateApp,
  channelAppsSchema,
  type UpdateApp,
} from '@rocketflare/shared/apps/index'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { appKeys } from '../query-keys'

export const APPS_URL = '/api/messaging/apps'
const channelUrl = (channelId: string) =>
  `/api/messaging/channels/${encodeURIComponent(channelId)}/apps`
const quiet = { showErrorToast: false }

export function useAppList() {
  return useQuery({
    queryKey: appKeys.list(),
    queryFn: () => api.get(APPS_URL, { schema: appListSchema, ...quiet }),
    refetchOnMount: 'always',
    meta: { refetchOnSocketOpen: true },
  })
}

export function useChannelApps(channelId: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: appKeys.channel(channelId),
    queryFn: () => api.get(channelUrl(channelId), { schema: channelAppsSchema, ...quiet }),
    refetchOnMount: 'always',
    meta: { refetchOnSocketOpen: true },
  })
}

export const appCalls = {
  create: (app: CreateApp) => api.post(APPS_URL, app, { schema: appKeySchema, ...quiet }),
  update: (id: string, change: UpdateApp) =>
    api.patch(`${APPS_URL}/${id}`, change, { schema: appSchema, ...quiet }),
  newKey: (id: string, keepOld: boolean) =>
    api.post(`${APPS_URL}/${id}/key`, { keepOld }, { schema: appKeySchema, ...quiet }),
  addChannel: (id: string, channelId: string) =>
    api.put(`${APPS_URL}/${id}/channels/${channelId}`, undefined, { schema: appSchema, ...quiet }),
  removeChannel: (id: string, channelId: string) =>
    api.delete(`${APPS_URL}/${id}/channels/${channelId}`, undefined, quiet),
  revoke: (id: string) => api.delete(`${APPS_URL}/${id}`, undefined, quiet),
}

/** One change at a time: whether it is going, what it was refused with, and the lists read again after it. */
export function useChange() {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<{ message: string; code?: string }>()
  const run = async <T>(call: () => Promise<T>): Promise<{ value: T } | null> => {
    setBusy(true)
    setRefusal(undefined)
    try {
      const value = await call()
      return { value }
    } catch (failure) {
      setRefusal({
        message: failure instanceof Error ? failure.message : 'That did not work. Try again.',
        code: failure instanceof ApiError ? failure.code : undefined,
      })
      return null
    } finally {
      // After a refusal too: of several steps, the first may have been made.
      void client.invalidateQueries({ queryKey: appKeys.all })
      setBusy(false)
    }
  }
  return {
    busy,
    error: refusal?.message,
    code: refusal?.code,
    run,
    reset: () => setRefusal(undefined),
  }
}
