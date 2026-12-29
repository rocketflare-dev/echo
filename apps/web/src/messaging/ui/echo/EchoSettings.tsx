/** Settings → Ask Echo: all that a workspace decides about Echo, each part for those who may change it. */
import ChatFactsSection from '../facts/ChatFactsSection'
import WorkspaceNoticing from '../noticing/WorkspaceNoticing'
import OversightSection from '../oversight/OversightSection'

export interface EchoSettingsProps {
  facts: boolean
  noticing: boolean
  /** Owners only. Last, as the people who have asked are listed under it. */
  oversight: boolean
}

export default function EchoSettings({ facts, noticing, oversight }: EchoSettingsProps) {
  return (
    <div className="space-y-6">
      {facts && <ChatFactsSection />}
      {noticing && <WorkspaceNoticing />}
      {oversight && <OversightSection />}
    </div>
  )
}
