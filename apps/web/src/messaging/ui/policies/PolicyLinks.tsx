/** The privacy policy and the terms, on the sign-in page and the account page. Blank addresses show nothing. */
import { SectionPanel } from '@rocketflare/kit-sdk/ui-kit'
import type { Policies } from '@rocketflare/shared/policies/index'
import { usePolicies, useWorkspacePolicies } from './usePolicies'

const linksOf = (policies: Policies | undefined) =>
  [
    { label: 'Privacy policy', href: policies?.privacyUrl },
    { label: 'Terms', href: policies?.termsUrl },
  ].filter((link): link is { label: string; href: string } => Boolean(link.href))

function Links({ links }: { links: ReturnType<typeof linksOf> }) {
  return links.map(({ label, href }) => (
    <a
      key={label}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="link inline-flex items-center pointer-coarse:min-h-11"
    >
      {label}
    </a>
  ))
}

/** Under the sign-in options. Its line is kept while nothing is known, so nothing moves when it is. */
export function SignInPolicyLinks() {
  const links = linksOf(usePolicies().data)
  return (
    <div className="mt-6 flex min-h-5 flex-wrap justify-center gap-x-4 text-xs text-muted pointer-coarse:min-h-11">
      <Links links={links} />
    </div>
  )
}

/** On the account page (extension `account.sections`): the workspace's own links, else the server's. */
export function PoliciesSection() {
  const links = linksOf(useWorkspacePolicies())
  if (links.length === 0) return null
  return (
    <SectionPanel title="Policies">
      <div className="flex flex-wrap gap-x-4 text-sm">
        <Links links={links} />
      </div>
    </SectionPanel>
  )
}
