/** Settings → Ask Echo, for owners and admins: whether Echo keeps facts from public channels. */
import {
  ConfirmModal,
  SectionPanel,
  SettingToggle,
  SkeletonRows,
} from '@rocketflare/kit-sdk/ui-kit'
import { CHAT_FACTS_OFF_WARNING, QUIET_MINUTES } from '@rocketflare/shared/pause-reading/index'
import { useState } from 'react'
import { useChatFacts, useSetChatFacts } from './useChatFacts'

export default function ChatFactsSection() {
  const { data, error } = useChatFacts()
  const set = useSetChatFacts()
  const [confirming, setConfirming] = useState(false)
  if (error)
    return (
      <p role="alert" className="text-sm">
        {error.message}
      </p>
    )
  if (!data) return <SkeletonRows rows={2} />
  return (
    <SectionPanel title="Facts from chat">
      {!data.available && (
        <p className="pb-3 text-secondary text-sm">
          This workspace does not keep facts yet, so this changes nothing until it does.
        </p>
      )}
      {/* In a box of its own, so it draws no line under itself. */}
      <div>
        <SettingToggle
          id="chat-facts"
          label="Echo keeps facts from public channels"
          description={`Such as who looks after a customer. A conversation is read once it has been quiet for ${QUIET_MINUTES} minutes, and every fact leads back to its message. Private channels and direct messages are never read for this.`}
          checked={data.on}
          disabled={set.isPending || !data.mayChange}
          onChange={() => (data.on ? setConfirming(true) : set.mutate({ on: true }))}
        />
      </div>
      {set.isError && (
        <p role="alert" className="text-error text-sm">
          {set.error.message}
        </p>
      )}
      <ConfirmModal
        isOpen={confirming}
        title="Stop keeping facts from chat?"
        message={CHAT_FACTS_OFF_WARNING}
        confirmText="Turn off and delete"
        confirmButtonClass="btn-error"
        isLoading={set.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => set.mutate({ on: false }, { onSettled: () => setConfirming(false) })}
      />
    </SectionPanel>
  )
}
