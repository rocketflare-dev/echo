/**
 * Ready-made apps (docs/app/apps.md): a service whose own webhooks Echo reads, and draws as cards of our making. One card
 * for each pull request or issue, changed in place as it moves. An app is made for a service and stays so.
 */
import { z } from 'zod'

export const appServiceSchema = z.enum(['github', 'linear'])
export type AppService = z.infer<typeof appServiceSchema>

export interface AppServiceEvent {
  id: string
  /** As a person reads it beside its tick box. */
  label: string
  /** Ticked at first. */
  first: boolean
}

export const APP_SERVICES: Record<
  AppService,
  { name: string; events: readonly AppServiceEvent[] }
> = {
  github: {
    name: 'GitHub',
    events: [
      { id: 'pull_requests', label: 'Pull requests', first: true },
      { id: 'issues', label: 'Issues', first: true },
      { id: 'releases', label: 'Releases', first: true },
      { id: 'deployments', label: 'Deployments', first: false },
      { id: 'failed_checks', label: 'Failed workflow runs and their fixes', first: false },
      // Each run a card of its own, in place of the above.
      { id: 'all_checks', label: 'All workflow runs', first: false },
    ],
  },
  linear: {
    name: 'Linear',
    events: [
      { id: 'issues', label: 'Issues', first: true },
      { id: 'project_updates', label: 'Project updates', first: true },
    ],
  },
}

/** What is posted when nobody has chosen. */
export const firstEvents = (service: AppService) =>
  APP_SERVICES[service].events.filter(event => event.first).map(event => event.id)

export const areEventsOf = (service: AppService, events: readonly string[]) =>
  events.every(id => APP_SERVICES[service].events.some(event => event.id === id))
