import { ArrowUpRightIcon } from '@heroicons/react/16/solid'
import type { ReactNode } from 'react'

/** An option may be a few words long: on a phone it takes a second line. */
export const BUTTON =
  'btn btn-sm h-auto min-h-7 whitespace-normal py-1 text-left pointer-coarse:min-h-11'
export const ROW = 'flex flex-wrap items-center gap-1.5 pt-1.5'

export function OpenIn({ url, children }: { url: string; children: ReactNode }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-0.5 font-medium text-link text-xs hover:underline pointer-coarse:min-h-11"
    >
      {children}
      <ArrowUpRightIcon aria-hidden="true" className="size-3 shrink-0" />
    </a>
  )
}
