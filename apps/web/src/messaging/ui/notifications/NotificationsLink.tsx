/** The way to the notification settings from the account page (extension `account.sections`). */
import { SectionPanel } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { Link } from 'react-router'
import { MESSAGING_GUARD } from '..'

export function NotificationsLink() {
  const canAccess = useNavGuard()
  if (!canAccess(MESSAGING_GUARD)) return null
  return (
    <SectionPanel title="Notifications" description="Browser notifications and quiet hours.">
      <Link to="/notification-settings" className="btn btn-outline btn-sm pointer-coarse:min-h-11">
        Notification settings
      </Link>
    </SectionPanel>
  )
}
