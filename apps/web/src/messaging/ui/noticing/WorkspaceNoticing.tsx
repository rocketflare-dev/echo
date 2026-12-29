/** Settings → Ask Echo, for owners and admins: what Echo reads and does by itself. */
import { ConfirmModal, SettingToggle } from '@rocketflare/kit-sdk/ui-kit'
import {
  ANSWERS_A_DAY,
  type AnswerSureness,
  answerSurenessSchema,
} from '@rocketflare/shared/signals-reading/index'
import { useState } from 'react'
import { NoticingPanel } from './NoticingPanel'
import { useSetWorkspaceNoticing } from './useNoticing'

const SURENESS: Record<AnswerSureness, { label: string; description: string }> = {
  careful: { label: 'Careful', description: 'Answers less often, and is wrong least often.' },
  balanced: { label: 'Balanced', description: 'Answers when it is fairly sure.' },
  eager: { label: 'Eager', description: 'Answers more often, and is wrong more often.' },
}

export default function WorkspaceNoticing() {
  const set = useSetWorkspaceNoticing()
  const [confirming, setConfirming] = useState(false)
  return (
    <NoticingPanel title="Home, decisions and earlier answers">
      {({ workspace }) => (
        <>
          {/* In a box of their own, so the last draws no line under itself. */}
          <div>
            <SettingToggle
              id="noticing-home-workspace"
              label="Read conversations for each person's Home"
              description="Echo reads the conversations people are in, private channels and direct messages too, to list what is waiting for them. Each person sees only their own, and you see none of it. They can turn it off for themselves."
              checked={workspace.home}
              disabled={set.isPending || !workspace.mayChange}
              onChange={() => (workspace.home ? setConfirming(true) : set.mutate({ home: true }))}
            />
            <SettingToggle
              id="noticing-decisions"
              label="Suggest decisions in public channels"
              description="A person confirms each one before it joins the channel's list."
              checked={workspace.decisions}
              disabled={set.isPending || !workspace.mayChange}
              onChange={() => set.mutate({ decisions: !workspace.decisions })}
            />
            <SettingToggle
              id="noticing-answers"
              label="Answer from earlier answers"
              description="When a question in a public channel was answered before, or a kept fact answers it, Echo replies in its thread."
              checked={workspace.earlierAnswers}
              disabled={set.isPending || !workspace.mayChange}
              onChange={() => set.mutate({ earlierAnswers: !workspace.earlierAnswers })}
            />
          </div>
          {workspace.earlierAnswers && (
            <fieldset disabled={set.isPending || !workspace.mayChange}>
              <legend className="font-medium text-sm">How sure Echo must be</legend>
              <p className="text-base-content/70 text-sm">
                Everyone in the channel sees the reply. The person who asked can remove it with Not
                helpful.
              </p>
              <div className="mt-2 flex flex-col gap-2">
                {answerSurenessSchema.options.map(level => (
                  <label key={level} className="flex cursor-pointer items-start gap-3">
                    <input
                      type="radio"
                      name="answer-sureness"
                      className="radio radio-sm mt-0.5"
                      aria-describedby={`answer-sureness-${level}`}
                      checked={workspace.answerSureness === level}
                      onChange={() => set.mutate({ answerSureness: level })}
                    />
                    <span className="min-w-0 text-sm">
                      <span className="block">{SURENESS[level].label}</span>
                      <span id={`answer-sureness-${level}`} className="block text-base-content/70">
                        {SURENESS[level].description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <label className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                <span className="font-medium">Most answers for one person a day</span>
                <select
                  className="select select-sm w-auto"
                  value={workspace.answersADay}
                  onChange={event => set.mutate({ answersADay: Number(event.target.value) })}
                >
                  {ANSWERS_A_DAY.map(most => (
                    <option key={most} value={most}>
                      {most}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-base-content/70 text-sm">After that, Echo stays quiet for them.</p>
            </fieldset>
          )}
          <ConfirmModal
            isOpen={confirming}
            title="Stop reading for Home?"
            message="What Echo found is deleted for everyone in this workspace. Home still shows mentions and unread direct messages."
            confirmText="Turn off and delete"
            confirmButtonClass="btn-error"
            isLoading={set.isPending}
            onCancel={() => setConfirming(false)}
            onConfirm={() => set.mutate({ home: false }, { onSettled: () => setConfirming(false) })}
          />
          {set.isError && (
            <p role="alert" className="text-error text-sm">
              {set.error.message}
            </p>
          )}
        </>
      )}
    </NoticingPanel>
  )
}
