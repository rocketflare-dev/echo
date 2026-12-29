/** The reader's two switches, on the account page (extension `account.sections`). Guests have none. */
import { ConfirmModal, SettingToggle } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { HOME_READING_NOTICE } from '@rocketflare/shared/signals-reading/index'
import { useState } from 'react'
import { MESSAGING_GUARD } from '..'
import { useIsGuest } from '../guests/useIsGuest'
import { NoticingPanel } from './NoticingPanel'
import { useSetOwnNoticing } from './useNoticing'

export function OwnNoticing() {
  const canAccess = useNavGuard()
  const guest = useIsGuest()
  if (guest || !canAccess(MESSAGING_GUARD)) return null
  return <Switches />
}

function Switches() {
  const set = useSetOwnNoticing()
  const [confirming, setConfirming] = useState(false)
  return (
    <NoticingPanel title="What Echo reads for you">
      {({ mine, workspace }) => (
        <div className="space-y-3">
          <SettingToggle
            id="noticing-home"
            label="Read my conversations for Home"
            description={
              workspace.home
                ? `${HOME_READING_NOTICE} Turning this off deletes what was found for you.`
                : 'Your workspace has turned this off, so Echo reads nothing for Home.'
            }
            checked={workspace.home && mine.home}
            disabled={set.isPending || !workspace.home}
            onChange={() => (mine.home ? setConfirming(true) : set.mutate({ home: true }))}
          />
          <SettingToggle
            id="noticing-earlier-answers"
            label="Answer me from earlier answers"
            description={
              workspace.earlierAnswers
                ? 'When you ask something in a public channel that was answered before, Echo replies with that answer. Everyone in the channel can read it.'
                : 'Your workspace has earlier answers turned off.'
            }
            checked={workspace.earlierAnswers && mine.earlierAnswers}
            disabled={set.isPending || !workspace.earlierAnswers}
            onChange={() => set.mutate({ earlierAnswers: !mine.earlierAnswers })}
          />
          {set.isError && (
            <p role="alert" className="text-error text-sm">
              {set.error.message}
            </p>
          )}
          <ConfirmModal
            isOpen={confirming}
            title="Stop reading for Home?"
            message="What Echo found for you is deleted. Home still shows mentions and unread direct messages."
            confirmText="Turn off and delete"
            confirmButtonClass="btn-error"
            isLoading={set.isPending}
            onCancel={() => setConfirming(false)}
            onConfirm={() => set.mutate({ home: false }, { onSettled: () => setConfirming(false) })}
          />
        </div>
      )}
    </NoticingPanel>
  )
}
