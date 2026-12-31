/**
 * Ready-made apps (docs/app/apps.md): a service whose own webhooks Echo reads, and draws as cards of our making. One card
 * for each pull request or issue, changed in place as it moves. An app is made for a service and stays so.
 */
import { z } from 'zod'

export const appServiceSchema = z.enum(['github', 'linear', 'fling'])
export type AppService = z.infer<typeof appServiceSchema>

export interface AppServiceEvent {
  id: string
  /** As a person reads it beside its tick box. */
  label: string
  /** In a list of apps, beside others. */
  short: string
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
      { id: 'pull_requests', label: 'Pull requests', short: 'Pull requests', first: true },
      { id: 'issues', label: 'Issues', short: 'Issues', first: true },
      { id: 'releases', label: 'Releases', short: 'Releases', first: true },
      { id: 'deployments', label: 'Deployments', short: 'Deploys', first: false },
      {
        id: 'failed_checks',
        label: 'Failed workflow runs and their fixes',
        short: 'Failed runs',
        first: false,
      },
      // Each run a card of its own, in place of the above.
      { id: 'all_checks', label: 'All workflow runs', short: 'All runs', first: false },
    ],
  },
  linear: {
    name: 'Linear',
    events: [
      { id: 'issues', label: 'Issues', short: 'Issues', first: true },
      { id: 'project_updates', label: 'Project updates', short: 'Project updates', first: true },
    ],
  },
  // Added from the fling itself (`../fling`), by one of its owners.
  fling: {
    name: 'Fling',
    events: [
      { id: 'publishes', label: 'New versions and rollbacks', short: 'Versions', first: true },
      { id: 'comments', label: 'Comments', short: 'Comments', first: true },
      { id: 'suggestions', label: 'Suggested edits', short: 'Suggestions', first: false },
      // An answer may be personal.
      { id: 'responses', label: 'Answers to forms', short: 'Answers', first: false },
    ],
  },
}

/** What is posted when nobody has chosen. */
export const firstEvents = (service: AppService) =>
  APP_SERVICES[service].events.filter(event => event.first).map(event => event.id)

export const areEventsOf = (service: AppService, events: readonly string[]) =>
  events.every(id => APP_SERVICES[service].events.some(event => event.id === id))
