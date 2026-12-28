/** What members are told in a public channel: Echo keeps facts from it. */
import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { CHAT_FACTS_NOTICE } from '@rocketflare/shared/pause-reading/index'
import { useState } from 'react'
import { recall, remember } from '../remember'
import { useChatFacts } from './useChatFacts'

function useTold(kind: Channel['kind']) {
  const { data } = useChatFacts(kind === 'public')
  return kind === 'public' && data?.available === true && data.on
}

/** In the channel's settings, for as long as it is so. */
export function FactsLine({ kind }: { kind: Channel['kind'] }) {
  return useTold(kind) ? <p className="text-muted text-sm">{CHAT_FACTS_NOTICE}</p> : null
}

/** Over the message box, until this person has read it. */
export function FactsNotice({ kind }: { kind: Channel['kind'] }) {
  const told = useTold(kind)
  const { tenant, user } = useAuth()
  const key = `echo.facts-notice.${tenant?.id}.${user?.id}`
  const [read, setRead] = useState(() => recall(key) !== null)
  if (!told || read) return null
  return (
    <div className="flex items-start gap-3 px-4 pb-1 text-muted text-xs">
      <p className="min-w-0 flex-1">{CHAT_FACTS_NOTICE}</p>
      <button
        type="button"
        className="text-link shrink-0 pointer-coarse:min-h-11"
        onClick={() => {
          remember(key, 'read')
          setRead(true)
        }}
      >
        Got it
      </button>
    </div>
  )
}
