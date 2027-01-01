/**
 * Under a message, for the pages of Gantry it links to, or for the page of a card Gantry posted: what is there, and
 * what this reader may do about it (docs/app/gantry.md). For anybody else the message stays as it is.
 */
import { XMarkIcon } from '@heroicons/react/24/outline'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import type { Card } from '@rocketflare/shared/cards/index'
import { GANTRY_ID, gantryLink } from '@rocketflare/shared/gantry/index'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { GANTRY_GUARD } from '../guard'
import { useConnect } from '../useConnect'
import { useGantry } from '../useGantry'
import { useOfferAway } from './away'

const Things = lazy(() => import('./Things'))

/** Under one message. */
const MOST = 3

export function GantryCards({ links, card }: { links: readonly string[]; card?: Card }) {
  const may = useNavGuard()([{ domain: GANTRY_ID }, GANTRY_GUARD])
  const { data: gantry } = useGantry(may)
  if (!may || !gantry || gantry.state === 'off') return null
  const found = links.flatMap(link => gantryLink(link, gantry.address) ?? [])
  const urls = [...new Set(found)].slice(0, MOST)
  if (!urls.length) return null
  if (gantry.state === 'connected')
    return (
      <Suspense>
        <Things urls={urls} card={card} />
      </Suspense>
    )
  // A card that is settled asks nothing of anybody.
  return card && !card.waiting ? null : <ConnectLine again={gantry.state === 'reconnect'} />
}

/** Whether the sign-in came back with an error; what it said is then taken out of the address. */
function useSignInFailed(): boolean {
  const [params, setParams] = useSearchParams()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!params.has('integration_error')) return
    setFailed(true)
    const next = new URLSearchParams(params)
    next.delete('integration_error')
    setParams(next, { replace: true })
  }, [params, setParams])
  return failed
}

/** For someone whose workspace has Gantry and who has not connected theirs, until they put it away. */
function ConnectLine({ again }: { again: boolean }) {
  const [away, putAway] = useOfferAway()
  const failed = useSignInFailed()
  const connect = useConnect()
  if (away) return null
  const problem = connect.error?.message ?? (failed && 'Gantry did not finish connecting.')
  return (
    <div className="pl-9 text-muted text-xs">
      <p className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          className="text-link hover:underline pointer-coarse:min-h-11"
          disabled={connect.isPending}
          onClick={() => connect.mutate()}
        >
          {again ? 'Reconnect Gantry' : 'Connect Gantry'}
        </button>
        to answer here
        <button
          type="button"
          className="btn btn-ghost btn-xs btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label="Do not offer this again"
          title="Do not offer this again"
          onClick={putAway}
        >
          <XMarkIcon className="size-3.5" />
        </button>
      </p>
      {problem && (
        <p role="alert" className="text-error">
          {problem}
        </p>
      )}
    </div>
  )
}
