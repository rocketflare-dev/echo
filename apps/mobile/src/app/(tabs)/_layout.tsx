import { useColors } from '@rocketflare/plugin-mobile/native'
import { isUnread } from '@rocketflare/shared/channels/unread'
import { NativeTabs } from 'expo-router/native-tabs'
import { useChannels, useLiveChannels } from '../../conversations/channels'
import { useTabIcons } from '../../tab-icons'

/** In order. `name` is the file beside this one; the icons are Android's (`md`, see `tab-icons`) and iOS's (`sf`). */
const TABS = [
  { name: 'index', label: 'Home', md: 'home', sf: 'house' },
  { name: 'dms', label: 'DMs', md: 'forum', sf: 'bubble.left.and.bubble.right' },
  { name: 'mentions', label: 'Mentions', md: 'alternate_email', sf: 'at' },
  { name: 'search', label: 'Search', md: 'search', sf: 'magnifyingglass' },
  { name: 'more', label: 'More', md: 'menu', sf: 'line.3.horizontal' },
] as const

const badge = (count: number) => (count > 99 ? '99+' : `${count}`)

export default function TabsLayout() {
  const { surface, text, muted, brand, line } = useColors()
  const { items } = useChannels()
  useLiveChannels()
  const icons = useTabIcons(TABS.map(tab => tab.md))
  const badges: Partial<Record<(typeof TABS)[number]['name'], number>> = {
    dms: items.filter(channel => channel.kind === 'dm' && isUnread(channel)).length,
    mentions: items.reduce((sum, channel) => sum + channel.unreadMentions, 0),
  }
  return (
    <NativeTabs
      backgroundColor={surface}
      indicatorColor={line}
      iconColor={{ default: muted, selected: brand }}
      labelStyle={{ default: { color: muted }, selected: { color: text } }}
      badgeBackgroundColor={brand}
      labelVisibilityMode="labeled"
    >
      {TABS.map(({ name, label, md, sf }) => (
        <NativeTabs.Trigger key={name} name={name}>
          <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon src={icons[md]} sf={sf} />
          {badges[name] ? (
            <NativeTabs.Trigger.Badge>{badge(badges[name])}</NativeTabs.Trigger.Badge>
          ) : null}
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  )
}
