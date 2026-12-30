/** The ready-made apps as the screens say them (`@rocketflare/shared/apps/services`). */
import { APP_SERVICES, type AppService } from '@rocketflare/shared/apps/services'

/** `null` is any other app. */
export const SERVICE_CHOICES: { service: AppService | null; label: string; posts: string }[] = [
  {
    service: 'github',
    label: APP_SERVICES.github.name,
    posts: 'One card for each pull request or issue, kept up to date.',
  },
  {
    service: 'linear',
    label: APP_SERVICES.linear.name,
    posts: 'One card for each issue, kept up to date, and project updates.',
  },
  {
    service: null,
    label: 'Something else',
    posts: 'Whatever it sends, with a key of its own.',
  },
]

/** The chosen events' short names, in the order they are offered. */
export const eventLabels = (service: AppService, events: readonly string[]) =>
  APP_SERVICES[service].events.filter(event => events.includes(event.id)).map(event => event.short)

/** What GitHub calls each event under "Let me select individual events". */
const GITHUB_BOXES: Record<string, string> = {
  pull_requests: 'Pull requests',
  issues: 'Issues',
  releases: 'Releases',
  // Not "Deployments", which is there too and never says how one ended.
  deployments: 'Deployment statuses',
  failed_checks: 'Workflow runs',
  all_checks: 'Workflow runs',
}

/** What to tick in the service's own webhook for these events, by the names it has there. */
export const boxesFor = (service: AppService, events: readonly string[]) =>
  service === 'github'
    ? [...new Set(events.flatMap(id => GITHUB_BOXES[id] ?? []))].join(', ')
    : eventLabels(service, events).join(', ')

/** Our own letter mark for a service, served as a file of the app's. */
export const servicePictureUrl = (service: AppService) => `/app-pictures/${service}.png`

/** It as base64, to send as an app's picture. Nothing when it cannot be read: the app is made without one. */
export async function servicePicture(service: AppService): Promise<string | undefined> {
  try {
    const answer = await fetch(servicePictureUrl(service))
    if (!answer.ok) return undefined
    const bytes = new Uint8Array(await answer.arrayBuffer())
    return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))
  } catch {
    return undefined
  }
}
