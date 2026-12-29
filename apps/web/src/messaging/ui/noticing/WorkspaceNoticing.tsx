/** Settings → Ask Echo, for owners and admins: what Echo does in public channels. */
import { SettingToggle } from '@rocketflare/kit-sdk/ui-kit'
import { NoticingPanel } from './NoticingPanel'
import { useSetWorkspaceNoticing } from './useNoticing'

export default function WorkspaceNoticing() {
  const set = useSetWorkspaceNoticing()
  return (
    <NoticingPanel title="Decisions and earlier answers">
      {({ workspace }) => (
        <>
          {/* In a box of their own, so the last draws no line under itself. */}
          <div>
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
              label="Show people earlier answers"
              description="Someone asking what was answered before is shown that answer, and nobody else sees it."
              checked={workspace.earlierAnswers}
              disabled={set.isPending || !workspace.mayChange}
              onChange={() => set.mutate({ earlierAnswers: !workspace.earlierAnswers })}
            />
          </div>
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
