/** What is said before an app is put in a channel. */

export const PRIVATE_NOTE = 'Owners and admins will see the app’s name, but not the channel’s.'
export const OUTSIDERS_NOTE =
  'People from outside the workspace read this channel, so they read what the app posts there.'

export function ChannelNotes({ privately, outsiders }: { privately: boolean; outsiders: boolean }) {
  if (!privately && !outsiders) return null
  return (
    <ul className="space-y-1 text-sm">
      {outsiders && <li>{OUTSIDERS_NOTE}</li>}
      {privately && <li>{PRIVATE_NOTE}</li>}
    </ul>
  )
}
