/** What "Create channel" asks for a community channel: its page's address and description. */
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline'
import { FieldError } from '@rocketflare/kit-sdk/ui-kit'
import { COMMUNITY_ABOUT_MAX } from '@rocketflare/shared/community/index'

/** The address a name suggests: `Deep Work & Café` gives `deep-work-cafe`. */
export const suggestedSlug = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 40)
    .replace(/-+$/, '')

export function CommunityFields({
  slug,
  about,
  slugError,
  aboutError,
  onSlug,
  onAbout,
}: {
  slug: string
  about: string
  slugError?: string
  aboutError?: string
  onSlug: (slug: string) => void
  onAbout: (about: string) => void
}) {
  const base = `${window.location.origin}/community/`
  return (
    <div className="space-y-4">
      <p className="surface-inset flex gap-2 rounded-md p-3 text-sm">
        <ExclamationTriangleIcon aria-hidden="true" className="h-5 w-5 shrink-0" />
        <span>
          Anyone on the internet can join from the channel's page. They will see everything said
          here, and members' names and pictures.
        </span>
      </p>
      <div>
        <label htmlFor="community-slug" className="block font-medium text-sm">
          Page address
        </label>
        <input
          id="community-slug"
          className="input input-bordered input-sm mt-1 block w-full pointer-coarse:min-h-11"
          value={slug}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={slugError ? true : undefined}
          aria-describedby={`community-slug-hint${slugError ? ' community-slug-error' : ''}`}
          onChange={e => onSlug(e.target.value.toLowerCase())}
        />
        <p id="community-slug-hint" className="mt-1 text-muted text-xs">
          <span className="break-all">
            {base}
            <span className="font-medium text-base-content">{slug || '…'}</span>
          </span>
          <span className="block">You cannot change this later.</span>
        </p>
        <FieldError id="community-slug-error" message={slugError} />
      </div>
      <div>
        <label htmlFor="community-new-about" className="block font-medium text-sm">
          Description on the page (optional)
        </label>
        <textarea
          id="community-new-about"
          className="textarea textarea-bordered mt-1 block w-full"
          rows={3}
          maxLength={COMMUNITY_ABOUT_MAX}
          value={about}
          aria-invalid={aboutError ? true : undefined}
          aria-describedby="community-new-about-count"
          onChange={e => onAbout(e.target.value)}
        />
        <p id="community-new-about-count" className="text-muted text-xs tabular-nums">
          {about.length} of {COMMUNITY_ABOUT_MAX} characters
        </p>
        <FieldError id="community-new-about-error" message={aboutError} />
      </div>
    </div>
  )
}
