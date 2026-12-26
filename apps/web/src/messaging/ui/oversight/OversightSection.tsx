/** Settings → Ask Echo, for owners: whether they may read what is asked there, and what has been. */
import {
  ConfirmModal,
  formatDate,
  SectionPanel,
  SettingToggle,
  SkeletonRows,
} from '@rocketflare/kit-sdk/ui-kit'
import type { EchoOversight } from '@rocketflare/shared/echo-oversight/index'
import { useState } from 'react'
import { RecordPeople } from './RecordPeople'
import { useOversight, useSetOversight } from './useOversight'

const WORDS = {
  on: {
    title: 'Let owners read Ask Echo?',
    message:
      'Every member gets an email saying so, and Ask Echo shows a line that says it, which you can hide. You will see what is asked from now on, and nothing from before.',
    confirmText: 'Turn on',
    confirmButtonClass: 'btn-primary',
  },
  off: {
    title: 'Stop owners reading Ask Echo?',
    message:
      'Everything recorded so far is deleted, for every owner, and cannot be brought back. People keep their own conversations.',
    confirmText: 'Turn off and delete',
    confirmButtonClass: 'btn-error',
  },
} as const

function Setting({ on, since, by, notice }: EchoOversight) {
  const set = useSetOversight()
  const [confirming, setConfirming] = useState(false)
  return (
    <SectionPanel title="Reading Ask Echo">
      {/* In a box of their own, so the last row draws no line under itself. */}
      <div>
        <SettingToggle
          id="echo-oversight"
          label="Owners can read what people ask in Ask Echo"
          description={
            on && since
              ? `On since ${formatDate(since)}${by ? `, turned on by ${by}` : ''}.`
              : 'Questions and Echo’s answers, from when you turn it on. Members are told. Other direct messages stay private.'
          }
          checked={on}
          disabled={set.isPending}
          onChange={() => setConfirming(true)}
        />
        {on && (
          <SettingToggle
            id="echo-oversight-notice"
            label="Say so in Ask Echo"
            description="A line over the message box. With it hidden, people who join later are not told: the email went to those here when this was turned on."
            checked={notice}
            disabled={set.isPending}
            onChange={shown => set.mutate({ on: true, notice: shown })}
          />
        )}
      </div>
      <ConfirmModal
        isOpen={confirming}
        {...WORDS[on ? 'off' : 'on']}
        isLoading={set.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() => set.mutate({ on: !on }, { onSettled: () => setConfirming(false) })}
      />
    </SectionPanel>
  )
}

export default function OversightSection() {
  const { data, error } = useOversight()
  if (error)
    return (
      <p role="alert" className="text-sm">
        {error.message}
      </p>
    )
  if (!data) return <SkeletonRows rows={2} />
  return (
    <div className="space-y-6">
      <Setting {...data} />
      {data.on && <RecordPeople />}
    </div>
  )
}
