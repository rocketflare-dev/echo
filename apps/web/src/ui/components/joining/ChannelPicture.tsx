/** A community channel's picture, large and square. With none, or one that will not load, a fine `#`. */
import { useState } from 'react'

export function ChannelPicture({ url }: { url: string | null }) {
  const [broken, setBroken] = useState<string>()
  if (url && url !== broken)
    return (
      <img
        src={url}
        alt=""
        width={96}
        height={96}
        className="h-24 w-24 rounded-2xl object-cover"
        onError={() => setBroken(url)}
      />
    )
  return (
    <span
      aria-hidden="true"
      data-testid="channel-mark"
      className="flex h-24 w-24 items-center justify-center rounded-2xl bg-[color:var(--surface-inset)]"
    >
      {/* Drawn finer than the icon set's `#`, which is heavy at this size. */}
      <svg
        viewBox="0 0 24 24"
        className="h-12 w-12 text-secondary"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
      >
        <path d="M5 8.5h15M4 15.5h15M10.5 3.5 8 20.5M16 3.5l-2.5 17" />
      </svg>
    </span>
  )
}
