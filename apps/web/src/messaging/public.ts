/**
 * What another domain may do with messaging: make an app (docs/app/apps.md), tell which of a workspace's apps a
 * set of keys is of, and revoke one. Each keeps the rules the apps' own pages do.
 */
import { definePublic } from '@rocketflare/kit-sdk/auth'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import * as apps from './server/apps/service'

export const createApp = definePublic(MESSAGING_ID, apps.createApp)
export const appsOfKeys = definePublic(MESSAGING_ID, apps.appsOfKeys)
export const revokeApp = definePublic(MESSAGING_ID, apps.revokeApp)
