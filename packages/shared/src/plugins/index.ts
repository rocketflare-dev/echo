/**
 * The shared plugin barrel — ONE line per installed plugin, written by
 * `pnpm plugin add|remove`, never by hand:
 *
 *     import { approvalsShared } from './approvals'
 *     export const SHARED_PLUGINS = [approvalsShared] as const satisfies readonly SharedPlugin[]
 *
 * `SHARED_PLUGINS` is an `as const` TUPLE because the composers derive types from it (the job
 * variant union, the agent-key enum, the subject union). `sharedPlugins` beside it is the same
 * list widened for iteration — an EMPTY tuple indexes to `never`, and `never.id` is a type error,
 * so every consumer that only wants to loop reads the widened one.
 */

import type { SharedPlugin } from '@rocketflare/kit-contracts/plugins/types'
import { desktopShared } from '@rocketflare/plugin-desktop/contracts'
import { globalSearchShared } from '@rocketflare/plugin-global-search/contracts'
import { googleShared } from '@rocketflare/plugin-google/contracts'
import { mobileShared } from '@rocketflare/plugin-mobile/contracts'
import { webKnowledgeShared } from '@rocketflare/plugin-web-knowledge/contracts'

export const SHARED_PLUGINS = [
  desktopShared,
  globalSearchShared,
  googleShared,
  mobileShared,
  webKnowledgeShared,
] as const satisfies readonly SharedPlugin[]

/** The barrel as a plain list. Iterate this; `SHARED_PLUGINS` is for type derivation. */
export const sharedPlugins: readonly SharedPlugin[] = SHARED_PLUGINS

export type {
  AgentKeyOf,
  DeclaredBy,
  EventNameOf,
  EventPayloadOf,
  EventsOf,
  FeatureKeyOf,
  JobTypeOf,
  JobVariant,
  PromptKeyOf,
  SharedDomain,
  SharedPlugin,
  SubjectOf,
  UnitKind,
} from '@rocketflare/kit-contracts/plugins/types'
export {
  EVENT_NAME_RE,
  eventNameProblem,
  isPluginId,
  PLUGIN_ID_RE,
  pluginNamespace,
  RESERVED_UNIT_IDS,
} from '@rocketflare/kit-contracts/plugins/types'
