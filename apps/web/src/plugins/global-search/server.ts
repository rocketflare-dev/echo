/**
 * `global-search` — the SERVER ASSEMBLY (`plugin.json` `scaffold.assembly.server`), written by
 * `pnpm plugin convert`: the engine's unit (the package's `./server`, which names no
 * routes) with the scaffold's routes attached by `withRoutes`. The server barrel
 * imports this file. It is scaffold: an app may change what it attaches here, and the engine
 * never imports it back.
 *
 * It replaces the mount the engine imported before:
 * `apps/web/src/plugins/global-search/api/mount.ts`.
 */
import { withRoutes } from '@rocketflare/kit-sdk/assembly'
import { globalSearchEngine } from '@rocketflare/plugin-global-search/server'
import { globalSearchRouter } from './api/router'

/**
 * Without the engine's own people list, which only admins get and which opens Settings: Echo's
 * (`messaging:people`) is for everyone and opens a direct message, and an admin saw both. Nor its
 * chats while the kit's Chat is off (`docs/app/chat.md`): every hit would link to `/chat`.
 *
 * Its documents and agents are for owners and admins, whose settings hold those pages: a member
 * would be offered a result they cannot open.
 */
const SETTINGS_PAGES = ['global-search:documents', 'global-search:agents']
const ADMINS = { action: 'manage', subject: 'TenantMember' }

const engine = {
  ...globalSearchEngine,
  extensions: {
    ...globalSearchEngine.extensions,
    'global-search.providers': globalSearchEngine.extensions['global-search.providers']
      .filter(provider => !['global-search:people', 'global-search:chats'].includes(provider.id))
      .map(provider =>
        SETTINGS_PAGES.includes(provider.id) ? { ...provider, guard: ADMINS } : provider
      ),
  },
}

export const globalSearchServer = withRoutes(engine, {
  mounts: [['/api/global-search', globalSearchRouter]],
})
