/**
 * Cloudflare Turnstile on a form that emails a sign-in link (`@rocketflare/shared/turnstile`). With no site key
 * nothing is drawn or loaded. The form sends `check.token`, waits for it (`check.ready`), words its button with
 * `check.label`, and calls `check.spent` after every try, since a token works once.
 */

import { useThemes } from '@rocketflare/kit-ui/kit-ui'
import { TURNSTILE_ACTION, TURNSTILE_ORIGIN } from '@rocketflare/shared/turnstile/index'
import { useCallback, useEffect, useRef, useState } from 'react'

interface TurnstileApi {
  render: (element: HTMLElement, options: Record<string, unknown>) => string
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const SCRIPT = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`

let loading: Promise<TurnstileApi> | null = null

/** One script however many forms ask; a failed load is forgotten, so the next try loads it again. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    const fail = () => {
      script.remove()
      reject(new Error('Turnstile did not load'))
    }
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail())
    script.onerror = fail
    document.head.appendChild(script)
  }).finally(() => {
    loading = null
  })
  return loading
}

/** Whether the theme on screen is a dark one, following every change of it. */
function useDarkTheme(): boolean {
  const themes = useThemes()
  const [name, setName] = useState(() => document.documentElement.getAttribute('data-theme'))
  useEffect(() => {
    const read = () => setName(document.documentElement.getAttribute('data-theme'))
    read()
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])
  return Boolean(themes.find(theme => theme.name === name)?.dark)
}

export interface TurnstileCheck {
  siteKey: string | undefined
  token: string | null
  /** The form may be sent: there is a token, or none is asked for. */
  ready: boolean
  /** What the form's button says: `label`, or that it is waiting for the check. */
  label: (label: string) => string
  /** The check could not run; the widget says so. */
  setFailed: (failed: boolean) => void
  failed: boolean
  /** How many tokens have been used up. */
  tries: number
  setToken: (token: string | null) => void
  spent: () => void
}

export function useTurnstile(siteKey: string | undefined): TurnstileCheck {
  const [token, setToken] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const [failed, setFailed] = useState(false)
  const spent = useCallback(() => {
    setToken(null)
    setTries(n => n + 1)
  }, [])
  const ready = !siteKey || token !== null
  const label = (words: string) => (ready || failed ? words : "Checking you're a person…")
  return { siteKey, token, ready, label, failed, setFailed, tries, setToken, spent }
}

export function Turnstile({ check }: { check: TurnstileCheck }) {
  if (!check.siteKey) return null
  return <Widget siteKey={check.siteKey} check={check} />
}

function Widget({ siteKey, check }: { siteKey: string; check: TurnstileCheck }) {
  const { setToken, setFailed, failed, tries } = check
  const dark = useDarkTheme()
  const box = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is Try again
  useEffect(() => {
    let gone = false
    let api: TurnstileApi | null = null
    setFailed(false)
    loadTurnstile().then(
      loaded => {
        if (gone || !box.current) return
        api = loaded
        const fresh = () => {
          setToken(null)
          if (widget.current) loaded.reset(widget.current)
        }
        widget.current = loaded.render(box.current, {
          sitekey: siteKey,
          action: TURNSTILE_ACTION,
          theme: dark ? 'dark' : 'light',
          size: 'flexible',
          'refresh-expired': 'manual',
          callback: (token: string) => {
            setFailed(false)
            setToken(token)
          },
          'expired-callback': fresh,
          'timeout-callback': fresh,
          'error-callback': () => {
            setToken(null)
            setFailed(true)
            return true
          },
        })
      },
      () => {
        if (!gone) setFailed(true)
      }
    )
    return () => {
      gone = true
      if (api && widget.current) api.remove(widget.current)
      widget.current = null
      setToken(null)
      setFailed(false)
    }
  }, [siteKey, dark, attempt, setToken, setFailed])

  useEffect(() => {
    if (tries > 0 && widget.current) window.turnstile?.reset(widget.current)
  }, [tries])

  // The height is held, so nothing below jumps as the widget arrives, passes or fails.
  return (
    <div className="min-h-[65px]" data-testid="turnstile">
      <div ref={box} className={failed ? 'hidden' : undefined} />
      {failed && (
        <div
          className="surface-inset flex min-h-[65px] flex-wrap items-center gap-x-2 rounded-lg px-3 py-2 text-sm"
          role="alert"
        >
          <span>The check that you're a person didn't load.</span>
          <button
            type="button"
            className="link pointer-coarse:min-h-11"
            onClick={() => setAttempt(n => n + 1)}
          >
            Try again
          </button>
        </div>
      )}
    </div>
  )
}
