/**
 * What this app's own native screens say to its server: every route of Echo's they call, and every live
 * event they read. An installed app stays on a phone for months, so a test
 * (`apps/web/src/plugins/mobile/tests/config/app-contract.test.ts`) keeps a change to the server from
 * breaking it: `docs/app/mobile.md`. The web screens and the plugin's own routes do not belong here.
 *
 * Tests and the command that records it load this file. It must reach no phone library.
 */
import type { AppContract } from '@rocketflare/plugin-mobile/testing'
import { echoStepsHintSchema } from '@rocketflare/shared/echo-steps/index'
import {
  changedHintSchema,
  changesHintSchema,
  channelHintSchema,
  MESSAGING_CHANGED_ENTITY,
  MESSAGING_CHANNELS_ENTITY,
  MESSAGING_ECHO_STEPS_ENTITY,
  MESSAGING_THREADS_ENTITY,
  MESSAGING_TYPING_ENTITY,
  messagingChangesEntity,
  threadReadHintSchema,
} from '@rocketflare/shared/messaging/index'
import { MESSAGING_PRESENCE_ENTITY, presenceHintSchema } from '@rocketflare/shared/presence/index'
import { typingHintSchema } from '@rocketflare/shared/typing/index'
import { routes } from './src/server/routes'

export const contract: AppContract = {
  routes: Object.values(routes).map(route => ({ route })),
  events: {
    [MESSAGING_CHANNELS_ENTITY]: channelHintSchema,
    [messagingChangesEntity(':id')]: changesHintSchema,
    [MESSAGING_CHANGED_ENTITY]: changedHintSchema,
    [MESSAGING_THREADS_ENTITY]: threadReadHintSchema,
    [MESSAGING_TYPING_ENTITY]: typingHintSchema,
    [MESSAGING_PRESENCE_ENTITY]: presenceHintSchema,
    [MESSAGING_ECHO_STEPS_ENTITY]: echoStepsHintSchema,
  },
}
