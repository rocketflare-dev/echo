import { router } from 'expo-router'

/** Opens a thread over the screen the reader is on, at one of its replies when `target` is given. */
export const openThread = (channelId: string, rootId: string, target?: number) =>
  router.push({
    pathname: '/conversation/[id]/thread/[thread]',
    params: { id: channelId, thread: rootId, ...(target && { message: target }) },
  })
