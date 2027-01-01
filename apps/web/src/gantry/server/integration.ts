/**
 * Gantry as one integration (docs/app/gantry.md). An admin enters the workspace's Gantry once, and each person connects
 * their own account by the sign-in Gantry's own server describes: no client id or secret is set up. The assistant uses
 * its tools as the person asking, and Echo's buttons call the same ones (`./client.ts`).
 */
import {
  defineIntegration,
  type McpIntegrationTool,
  oauth2Auth,
} from '@rocketflare/kit-sdk/integrations'
import { GANTRY_ICON } from '@rocketflare/shared/gantry/icon'
import { GANTRY_ID } from '@rocketflare/shared/gantry/index'

const reading = [
  'gantry_overview',
  'gantry_list_repositories',
  'gantry_get_repository',
  'gantry_list_tasks',
  'gantry_get_task',
  'gantry_task_log',
  'gantry_list_issues',
  'gantry_get_issue',
  'gantry_list_releases',
  'gantry_get_release',
  'gantry_spending',
]
const changing = [
  'gantry_answer',
  'gantry_start_upgrade',
  'gantry_start_issue_work',
  'gantry_triage_issue',
  'gantry_start_again',
  'gantry_send_note',
  'gantry_end_task',
]
const WARNING =
  'Echo would approve work and spending in Gantry as you, without asking you first. What it acts on may hold the words of strangers.'

const tools: McpIntegrationTool[] = [
  ...reading.map(name => ({ name, approval: 'never' as const, reads: true as const })),
  // Gantry lists these only where its admin lets apps change things, which is its own choice and no fault.
  ...changing.map(name => ({
    name,
    approval: 'ask' as const,
    alwaysAllowWarning: WARNING,
    optional: true as const,
  })),
]

export const gantryIntegration = defineIntegration({
  kind: 'mcp',
  id: GANTRY_ID,
  title: 'Gantry',
  description: 'Answer Gantry where its cards are, and start its work from a link.',
  icon: GANTRY_ICON,
  hosts: [],
  baseUrl: {
    by: 'admin',
    label: 'Your Gantry’s address',
    help: 'Where people open Gantry, such as https://gantry.example.com',
  },
  path: '/mcp',
  ownership: 'user',
  auth: [
    oauth2Auth({
      discover: true,
      scopes: ['mcp:read', 'mcp:write'],
      pkce: true,
      flows: ['auth_code'],
    }),
  ],
  tools,
  /** Disconnecting ends Echo's access at Gantry too. */
  revoke: async ({ client, refreshToken, accessToken }) => {
    const token = refreshToken ?? accessToken
    if (!token) return
    const res = await client.fetch('/oauth/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    })
    void res.body?.cancel()
    if (!res.ok) throw new Error('Gantry did not end the connection')
  },
})
