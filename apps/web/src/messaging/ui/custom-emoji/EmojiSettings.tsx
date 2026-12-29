/** Settings → Emoji, for every member. */
import { SectionPanel } from '@rocketflare/kit-sdk/ui-kit'
import { WorkspaceEmoji } from './WorkspaceEmoji'

export default function EmojiSettings() {
  return (
    <SectionPanel
      title="Emoji"
      description="Everyone here can use these in messages and reactions, and any member can add more."
    >
      <WorkspaceEmoji parts={['here', 'upload', 'slack']} />
    </SectionPanel>
  )
}
