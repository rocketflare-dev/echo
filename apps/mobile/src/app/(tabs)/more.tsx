/** The rest of the app: the pages `mobile.config.ts` names, then the person's own settings. */
import {
  Button,
  ErrorText,
  LockSetting,
  messageOf,
  OfflineNote,
  openWeb,
  ScreenHeader,
  useColors,
  useMobile,
  useMutation,
  useSession,
} from '@rocketflare/plugin-mobile/native'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BlockedPeople } from '../../blocking/BlockedPeople'
import { useBlocks } from '../../blocking/useBlocks'
import { PushSetting } from '../../notifications/PushSetting'
import { openPolicy, usePolicyLinks } from '../../policies/usePolicyLinks'

export default function More() {
  const insets = useSafeAreaInsets()
  const c = useColors()
  const { pages = [] } = useMobile().config
  const { user, tenant, tenants, offline, signOut, selectTenant } = useSession()
  const leave = useMutation({ mutationFn: signOut })
  const change = useMutation({ mutationFn: selectTenant })
  const others = tenants.filter(t => t.id !== tenant?.id)
  const error = leave.error ?? change.error
  const policies = usePolicyLinks()
  const { people: blocked } = useBlocks()
  const [showsBlocked, setShowsBlocked] = useState(false)
  return (
    <ScrollView
      style={{ backgroundColor: c.background }}
      contentContainerStyle={{
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
        paddingBottom: 32,
      }}
    >
      <ScreenHeader title="More" />
      {pages.map(page => (
        <Row key={page.path} label={page.label} onPress={() => openWeb(page.path)} />
      ))}
      {others.length > 0 ? <Heading title="Switch organisation" /> : null}
      {offline && others.length > 0 ? (
        <OfflineNote cannot="You can switch when you are connected." />
      ) : null}
      {others.map(t => (
        <Row key={t.id} label={t.name} disabled={offline} onPress={() => change.mutate(t.id)} />
      ))}
      <PushSetting heading={<Heading title="Notifications" />} />
      <Heading title="Security" />
      <View style={{ paddingHorizontal: 20 }}>
        <LockSetting />
      </View>
      {blocked.length > 0 ? (
        <Row label="People I have blocked" onPress={() => setShowsBlocked(true)} />
      ) : null}
      {policies.length > 0 ? <Heading title="Policies" /> : null}
      {policies.map(({ label, url }) => (
        <Row key={label} link label={label} onPress={() => openPolicy(url)} />
      ))}
      <Heading title="Account" />
      <View style={{ paddingHorizontal: 20, gap: 16 }}>
        <Text style={{ fontSize: 16, lineHeight: 23, color: c.text }}>
          {user.email}
          {tenant ? `, in ${tenant.name}` : ''}
        </Text>
        {error ? <ErrorText>{messageOf(error)}</ErrorText> : null}
        <Button quiet label="Sign out" busy={leave.isPending} onPress={() => leave.mutate()} />
      </View>
      <View style={{ height: 16 }} />
      <Row label="Delete my account" onPress={() => router.push('/delete-account')} />
      {showsBlocked ? <BlockedPeople onClose={() => setShowsBlocked(false)} /> : null}
    </ScrollView>
  )
}

function Heading({ title }: { title: string }) {
  const c = useColors()
  return (
    <Text
      accessibilityRole="header"
      style={{
        paddingHorizontal: 20,
        paddingTop: 28,
        paddingBottom: 8,
        fontSize: 15,
        fontWeight: '600',
        color: c.muted,
      }}
    >
      {title}
    </Text>
  )
}

function Row({
  label,
  disabled,
  link,
  onPress,
}: {
  label: string
  disabled?: boolean
  /** It opens the phone's browser. */
  link?: boolean
  onPress: () => void
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole={link ? 'link' : 'button'}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: '#00000014' }}
      style={{
        minHeight: 56,
        justifyContent: 'center',
        paddingHorizontal: 20,
        borderBottomWidth: 1,
        borderColor: c.line,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Text style={{ fontSize: 17, color: c.text }}>{label}</Text>
    </Pressable>
  )
}
