/**
 * The core `/settings?tab=` tabs as data: id, label, icon and the guard each needs on top of the
 * page's own guard. `SettingsLayout` renders them (pairing each id with its component), and the
 * assembly (`ui/kit.ts`, `settings`) hands them to `useNavigationEntries`, which lists them as
 * destinations, so a tab can never be offered to someone the page would not show it to. Order is
 * the order on screen; `group` is the heading each sits under in the settings nav.
 */
import {
  BookOpenIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  CpuChipIcon,
  DocumentTextIcon,
  KeyIcon,
  LinkIcon,
  MagnifyingGlassIcon,
  PuzzlePieceIcon,
  RectangleGroupIcon,
  SparklesIcon,
  UserGroupIcon,
} from '@heroicons/react/24/outline'
import { orgWords } from '@rocketflare/kit-ui/display/words'
import type { SettingsTabInfo } from '@rocketflare/kit-ui/kit-ui'
import {
  AGENTS_GUARD,
  KNOWLEDGE_GUARD,
  SETTINGS_GUARD,
} from '@rocketflare/kit-ui/navigation/kit-nav'
import { BRAND } from '@/brand'

export type { SettingsTabInfo } from '@rocketflare/kit-ui/kit-ui'
export { settingsTabPath } from '@rocketflare/kit-ui/navigation/settings-path'

/** Sections that are pages with addresses of their own, shown inside the settings frame. */
export type PageSettingsTabId = 'agents' | 'knowledge' | 'document-search'

export type CoreSettingsTabId =
  | 'general'
  | 'people'
  | 'groups'
  | 'domains'
  | 'api-keys'
  | 'ai'
  | 'prompts'
  | 'agent-models'
  | 'usage'
  | 'mcp'
  | PageSettingsTabId

/** Who may open the page at all: the route's own guard (`App.tsx`), and the nav item's. */
export const SETTINGS_PAGE_GUARD = SETTINGS_GUARD

/** Agents' pages: the settings page's guard and the kit's own. The routes and the tab share it. */
export const AGENTS_PAGE_GUARD = [SETTINGS_GUARD, AGENTS_GUARD] as const
/** The knowledge base, a document and document search, likewise. */
export const KNOWLEDGE_PAGE_GUARD = [SETTINGS_GUARD, KNOWLEDGE_GUARD] as const

/** Where each page section lives. Its address stays, so notifications and citations still work. */
export const PAGE_TAB_PATHS: Record<PageSettingsTabId, string> = {
  agents: '/agents',
  knowledge: '/documents',
  'document-search': '/search',
}

export const CORE_SETTINGS_TABS: readonly SettingsTabInfo<CoreSettingsTabId>[] = [
  {
    id: 'general',
    group: 'Workspace',
    label: 'General',
    icon: Cog6ToothIcon,
    keywords: [...new Set(['organisation', orgWords(BRAND.words).organisation]), 'name'],
  },
  {
    id: 'people',
    group: 'Workspace',
    label: 'People',
    icon: UserGroupIcon,
    keywords: ['members', 'invite', 'invitations', 'roles'],
  },
  {
    id: 'groups',
    group: 'Workspace',
    label: 'Groups',
    icon: RectangleGroupIcon,
    guard: { action: 'manage', subject: 'Group' },
    keywords: ['teams'],
  },
  {
    id: 'domains',
    group: 'Workspace',
    label: 'Domains',
    icon: PuzzlePieceIcon,
    guard: { action: 'manage', subject: 'Group' },
    keywords: ['domain access', 'grants', 'departments', 'plugins', 'roles'],
  },
  {
    id: 'api-keys',
    group: 'Workspace',
    label: 'API keys',
    icon: KeyIcon,
    keywords: ['tokens', 'cli'],
  },
  {
    id: 'ai',
    group: 'AI',
    label: 'AI',
    icon: SparklesIcon,
    keywords: ['providers', 'models', 'keys'],
  },
  {
    id: 'agents',
    group: 'AI',
    label: 'Agents',
    icon: CpuChipIcon,
    guard: AGENTS_PAGE_GUARD,
    keywords: ['runs'],
  },
  {
    id: 'prompts',
    group: 'AI',
    label: 'Prompts',
    icon: DocumentTextIcon,
    keywords: ['system prompt'],
  },
  {
    id: 'agent-models',
    group: 'AI',
    label: 'Agent models',
    icon: CpuChipIcon,
    guard: { action: 'manage', subject: 'AiConfig' },
  },
  {
    id: 'usage',
    group: 'AI',
    label: 'Usage',
    icon: ChartBarIcon,
    guard: { action: 'manage', subject: 'AiConfig' },
    keywords: ['cost', 'tokens', 'spend'],
  },
  {
    id: 'mcp',
    // AI clients (Claude, ChatGPT) connecting to this app: it opens the Integrations group, after
    // AI tool connections, which is the other way round (`SettingsLayout`).
    group: 'Integrations',
    label: 'MCP server',
    icon: LinkIcon,
    // The deployment ships it (the flag), and the reader may change it (owners and admins).
    guard: [{ feature: 'mcp' }, { action: 'manage', subject: 'McpSettings' }],
    keywords: ['claude', 'chatgpt', 'connectors', 'model context protocol', 'clients'],
  },
  {
    id: 'knowledge',
    group: 'Knowledge',
    label: 'Knowledge base',
    icon: BookOpenIcon,
    guard: KNOWLEDGE_PAGE_GUARD,
    keywords: ['documents', 'files', 'upload'],
  },
  {
    id: 'document-search',
    group: 'Knowledge',
    label: 'Document search',
    icon: MagnifyingGlassIcon,
    guard: KNOWLEDGE_PAGE_GUARD,
    keywords: ['search documents'],
  },
]
