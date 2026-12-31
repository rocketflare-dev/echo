import { CheckIcon, ExclamationTriangleIcon, LinkIcon } from '@heroicons/react/24/outline'
import { useState } from 'react'

const ICONS = { Copied: CheckIcon, 'Not copied': ExclamationTriangleIcon }

/** `label` names it where there are many, and leaves only the icon to see. */
export function CopyLink({ url, label }: { url: string; label?: string }) {
  // The address that was copied, so the word goes when the link changes.
  const [copied, setCopied] = useState<{ url: string; ok: boolean } | null>(null)
  const said = copied?.url === url ? (copied.ok ? 'Copied' : 'Not copied') : null
  const Icon = said ? ICONS[said] : LinkIcon
  return (
    <>
      <button
        type="button"
        className={`btn btn-sm btn-ghost pointer-coarse:min-h-11 ${label ? 'btn-square pointer-coarse:min-w-11' : 'gap-1'}`}
        aria-label={label}
        title={label && (said ?? 'Copy link')}
        onClick={() =>
          navigator.clipboard.writeText(url).then(
            () => setCopied({ url, ok: true }),
            () => setCopied({ url, ok: false })
          )
        }
      >
        <Icon aria-hidden="true" className="h-4 w-4" />
        {!label && (said ?? 'Copy link')}
      </button>
      <span role="status" className="sr-only">
        {said}
      </span>
    </>
  )
}
