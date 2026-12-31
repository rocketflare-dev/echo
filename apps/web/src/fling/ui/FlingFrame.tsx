/**
 * The fling itself, inside Echo's own page. Fling says by message when the frame has no sign-in: it is
 * loaded once more, which signs in again, and a second time within a minute gives way to words.
 * Mount it again (another `key`) for another address.
 */

import { FLING_FRAME_MESSAGE } from '@rocketflare/shared/fling/index'
import { useEffect, useRef, useState } from 'react'
import { desktopPage } from '@/plugins/desktop/ui'

export function OpenInFling({ href, primary = false }: { href: string; primary?: boolean }) {
  return (
    <a
      className={`btn btn-sm pointer-coarse:min-h-11 ${primary ? 'btn-primary' : 'btn-ghost'}`}
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      Open in Fling
    </a>
  )
}

export function Instead({ words, href }: { words: string; href: string }) {
  return (
    <div className="m-auto flex max-w-prose flex-col items-center gap-3 p-6 text-center">
      <p className="text-sm">{words}</p>
      <OpenInFling href={href} primary />
    </div>
  )
}

export function FlingFrame({
  src,
  title,
  address,
  href,
}: {
  src: string
  title: string
  /** The workspace's Fling, the only sender listened to. */
  address: string | null
  href: string
}) {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [load, setLoad] = useState(0)
  const [stopped, setStopped] = useState(false)
  const reloadedAt = useRef<number | null>(null)

  // The desktop app keeps a frame's pages in its window only while it is told of one.
  useEffect(() => {
    let left = false
    let end: (() => void) | null = null
    const holding = desktopPage.load().then(({ holdFrame }) => holdFrame())
    holding.then(
      held => {
        if (left) return held?.()
        end = held
        setAllowed(held !== null)
      },
      () => !left && setAllowed(false)
    )
    return () => {
      left = true
      end?.()
    }
  }, [])

  useEffect(() => {
    if (!address) return
    const fling = new URL(address).origin
    const hear = (event: MessageEvent) => {
      if (event.origin !== fling) return
      if (event.data?.type !== FLING_FRAME_MESSAGE || event.data.state !== 'signed_out') return
      const now = Date.now()
      if (reloadedAt.current !== null && now - reloadedAt.current < 60_000) return setStopped(true)
      reloadedAt.current = now
      setLoad(n => n + 1)
    }
    window.addEventListener('message', hear)
    return () => window.removeEventListener('message', hear)
  }, [address])

  if (stopped || allowed === false) {
    return <Instead words="This fling cannot be shown here." href={href} />
  }
  if (!allowed) return <div className="skeleton min-h-0 flex-1 rounded-none" />
  return <iframe key={load} src={src} title={title} className="min-h-0 w-full flex-1 border-0" />
}
