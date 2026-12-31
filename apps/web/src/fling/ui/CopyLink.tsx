import { CheckIcon, LinkIcon } from '@heroicons/react/24/outline'
import { useState } from 'react'

export function CopyLink({ url, label }: { url: string; label?: string }) {
  // The address that was copied, so the word goes when the link changes.
  const [copied, setCopied] = useState<{ url: string; ok: boolean } | null>(null)
  const said = copied?.url === url ? (copied.ok ? 'Copied' : 'Not copied') : null
  const Icon = said === 'Copied' ? CheckIcon : LinkIcon
  return (
    <>
      <button
        type="button"
        className="btn btn-sm btn-ghost gap-1 pointer-coarse:min-h-11"
        aria-label={label}
        onClick={() =>
          navigator.clipboard.writeText(url).then(
            () => setCopied({ url, ok: true }),
            () => setCopied({ url, ok: false })
          )
        }
      >
        <Icon aria-hidden="true" className="h-4 w-4" />
        {said ?? 'Copy link'}
      </button>
      <span role="status" className="sr-only">
        {said}
      </span>
    </>
  )
}
