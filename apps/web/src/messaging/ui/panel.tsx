/** What messaging puts in the navigation panel (`ui/shell/EchoPanel.tsx`), under `shell.panel`. */
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { ChannelList } from './channels/ChannelList'
import { EdgeResizer } from './EdgeResizer'
import { useOpenEchoPath } from './echo/useEcho'
import { NotificationsInvite } from './notifications/NotificationsInvite'
import { Me } from './presence/Me'

/** The panel's right edge. The page keeps 700px, so a thread still fits beside its messages. */
function PanelEdge() {
  return (
    <EdgeResizer
      label="Resize the navigation"
      storageKey="echo.panelWidth"
      property="--panel-width"
      edge="right"
      initial={264}
      min={220}
      max={480}
      leaves={700}
      area={() => document.documentElement}
    />
  )
}

export const messagingPanel = {
  /** An extension is not gated by the kit, so the unit's own switch is asked here. */
  unit: MESSAGING_ID,
  Conversations: ChannelList,
  /** The nav row to mark while a page that is not its own path is open. */
  useCurrentRow: useOpenEchoPath,
  Invite: NotificationsInvite,
  Me,
  Edge: PanelEdge,
}
