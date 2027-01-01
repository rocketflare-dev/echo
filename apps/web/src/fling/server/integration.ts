/**
 * Fling as one integration (docs/app/fling.md). An admin enters the workspace's Fling once, and each person
 * connects their own account by the sign-in Fling's own server describes: no client id or secret is set up.
 * The assistant uses Fling's tools; Echo's pages call its API with the same connection (`./client.ts`).
 */
import {
  defineIntegration,
  type McpIntegrationTool,
  oauth2Auth,
} from '@rocketflare/kit-sdk/integrations'
import { FLING_ICON } from '@rocketflare/shared/fling/icon'
import { FLING_ID } from '@rocketflare/shared/fling/index'

const reading = [
  'fling_whoami',
  'fling_list',
  'fling_info',
  'fling_files',
  'fling_read_files',
  'fling_check_name',
  'fling_comments_list',
  'fling_suggestions_list',
  'fling_forms',
  'fling_forms_template',
  'fling_forms_check',
  'fling_responses_list',
  'fling_paths',
  'fling_paths_template',
  'fling_paths_check',
  'fling_groups',
  'fling_group_show',
  'fling_stats',
  'fling_webhooks',
]

/** Fling's administration, its site servers' data and logs, and its uploads by hand are left out. */
const changing = [
  'fling_publish',
  'fling_rollback',
  'fling_share',
  'fling_set_access',
  'fling_set_audience',
  'fling_set_owners',
  'fling_set_publishers',
  'fling_set_suggestions',
  'fling_group_create',
  'fling_group_members',
  'fling_group_rename',
  'fling_group_delete',
  'fling_comment_add',
  'fling_comment_edit',
  'fling_comment_react',
  'fling_comment_resolve',
  'fling_comment_delete',
  'fling_suggestion_reject',
  'fling_response_submit',
  'fling_webhook_add',
  'fling_webhook_remove',
  'fling_webhook_test',
  'fling_archive',
  'fling_keep',
  'fling_delete',
]

/** What every Fling gives everyone. It lists the others by its own settings, and few of them to a guest of it. */
const always = new Set(['fling_whoami', 'fling_list'])
const optional = (name: string) => (always.has(name) ? {} : { optional: true as const })

const tools: McpIntegrationTool[] = [
  ...reading.map(name => ({
    name,
    approval: 'never' as const,
    reads: true as const,
    ...optional(name),
  })),
  ...changing.map(name => ({ name, approval: 'ask' as const, ...optional(name) })),
]

export const flingIntegration = defineIntegration({
  kind: 'mcp',
  id: FLING_ID,
  title: 'Fling',
  description: 'See, open and share the sites you publish on Fling.',
  icon: FLING_ICON,
  hosts: [],
  baseUrl: {
    by: 'admin',
    label: 'Your Fling’s address',
    help: 'Where people open Fling, such as https://fling.example.com',
  },
  path: '/mcp',
  ownership: 'user',
  auth: [oauth2Auth({ discover: true, scopes: [], pkce: true, flows: ['auth_code'] })],
  tools,
  /**
   * Disconnecting ends Echo's access at Fling too, and with it any frame signed in there. A Fling that uses another
   * sign-in server knows nothing of the token, and answers the same.
   */
  revoke: async ({ client, refreshToken, accessToken }) => {
    const token = refreshToken ?? accessToken
    if (!token) return
    const res = await client.fetch('/oauth/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    })
    void res.body?.cancel()
    if (!res.ok) throw new Error('Fling did not end the connection')
  },
})
