/** `/notification-settings`: where notifications and the phone link. The account page has the same panels. */
import { PageHeader } from '@rocketflare/kit-sdk/ui-kit'
import NotificationSettings from './NotificationSettings'

export default function NotificationSettingsPage() {
  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader
        title="Notifications"
        description="What reaches you when Echo is not on screen. For one channel, use the bell at its top."
      />
      <NotificationSettings />
    </div>
  )
}
