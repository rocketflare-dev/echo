/** The policies of whoever runs this server, by name. None that has no address. Pure. */
import type { Policies } from '@rocketflare/shared/policies/index'

export interface PolicyLink {
  label: string
  url: string
}

export const linksOf = (policies: Policies | undefined): PolicyLink[] =>
  [
    { label: 'Privacy policy', url: policies?.privacyUrl },
    { label: 'Terms of service', url: policies?.termsUrl },
  ].filter((link): link is PolicyLink => Boolean(link.url))
