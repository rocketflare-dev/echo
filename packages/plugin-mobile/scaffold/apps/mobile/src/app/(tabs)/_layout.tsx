import { useColors, useUnreadCount } from '@rocketflare/plugin-mobile/native'
import { NativeTabs } from 'expo-router/native-tabs'
import { useTabIcons } from '../../tab-icons'

/** In order. `name` is the file beside this one; the icons are Android's (`md`, see `tab-icons`) and iOS's (`sf`). */
const TABS = [
  { name: 'index', label: 'Home', md: 'home', sf: 'house' },
  { name: 'chat', label: 'Chat', md: 'chat', sf: 'bubble' },
  { name: 'inbox', label: 'Inbox', md: 'inbox', sf: 'tray' },
  { name: 'more', label: 'More', md: 'menu', sf: 'line.3.horizontal' },
] as const

export default function TabsLayout() {
  const { surface, text, muted, brand, line } = useColors()
  const unread = useUnreadCount()
  const icons = useTabIcons(TABS.map(tab => tab.md))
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
          {name === 'inbox' && unread > 0 ? (
            <NativeTabs.Trigger.Badge>{unread > 99 ? '99+' : `${unread}`}</NativeTabs.Trigger.Badge>
          ) : null}
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  )
}
