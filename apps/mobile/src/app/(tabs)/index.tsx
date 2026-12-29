/** Home: the web app's navigation panel, on a phone. A conversation opens as a screen of its own. */
import {
  Button,
  ErrorText,
  Loading,
  Message,
  messageOf,
  OfflineNote,
  openWeb,
  useColors,
  useMobile,
  useSession,
} from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { inSections, isUnread } from '@rocketflare/shared/channels/unread'
import { router, useIsFocused } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useState } from 'react'
import {
  LayoutAnimation,
  Pressable,
  RefreshControl,
  SectionList,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ConversationRow, Count, ListRow } from '../../conversations/ConversationRow'
import { useChannels, useListRefresh } from '../../conversations/channels'
import { OrganisationSheet } from '../../conversations/OrganisationSheet'
import { useAsksEcho } from '../../conversations/useAsksEcho'
import { useFolded } from '../../conversations/useFolded'
import { PushInvite } from '../../notifications/PushInvite'
import { type AndroidSymbol, type SFSymbol, SymbolView } from '../../symbol'
import { BAR } from '../../theme'

interface Section {
  id: string
  title: string
  empty: string
  add?: { label: string; path: string }
  all: Channel[]
  data: Channel[]
}

export default function Home() {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const focused = useIsFocused()
  const { offline } = useMobile()
  const list = useChannels()
  const asks = useAsksEcho()
  const refresh = useListRefresh(list.refetch)
  const { folded, toggle } = useFolded()
  const { channels: all, directs } = inSections(list.items)
  const channels = all.filter(channel => !channel.community)
  const community = all.filter(channel => channel.community)
  const section = (
    id: string,
    all: Channel[],
    words: Pick<Section, 'title' | 'empty' | 'add'>
  ) => ({
    id,
    ...words,
    all,
    data: folded.includes(id) ? [] : all,
  })
  const sections: Section[] = [
    section('channels', channels, {
      title: 'Channels',
      empty: 'No channels yet.',
      add: { label: 'Create channel', path: '/channels?view=new' },
    }),
    // Apart from the workspace's own, as people from outside read them.
    ...(community.length > 0
      ? [section('community', community, { title: 'Community', empty: '' })]
      : []),
    section('directs', directs, {
      title: 'Direct messages',
      empty: 'No direct messages yet.',
      add: { label: 'New direct message', path: '/channels?view=dm' },
    }),
  ]
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      {focused ? <StatusBar style="light" /> : null}
      <Bar />
      <PushInvite />
      {list.isPending ? (
        <Loading />
      ) : !list.data ? (
        <Message title="Your channels did not load" body={messageOf(list.error)}>
          <Button label="Try again" onPress={() => list.refetch()} />
        </Message>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={channel => channel.id}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{
            paddingTop: 8,
            paddingLeft: insets.left,
            paddingRight: insets.right,
            paddingBottom: 32,
          }}
          refreshControl={<RefreshControl {...refresh} colors={[c.brand]} />}
          ListHeaderComponent={
            <>
              {offline ? (
                <OfflineNote
                  savedAt={list.savedAt}
                  cannot="The conversations you opened lately can be read."
                />
              ) : list.isError ? (
                <View style={{ paddingHorizontal: 20 }}>
                  <ErrorText>{messageOf(list.error)}</ErrorText>
                </View>
              ) : null}
              {asks ? (
                <ListRow
                  label="Ask Echo"
                  strong
                  onPress={() => router.push('/conversation/echo')}
                  icon={
                    <SymbolView
                      name={{ android: 'smart_toy', ios: 'sparkles' }}
                      size={22}
                      tintColor={c.brand}
                    />
                  }
                />
              ) : null}
            </>
          }
          renderSectionHeader={({ section: s }) => (
            <SectionTitle
              section={s}
              folded={folded.includes(s.id)}
              onToggle={() => toggle(s.id)}
            />
          )}
          renderItem={({ item }) => <ConversationRow channel={item} />}
          renderSectionFooter={({ section: s }) =>
            folded.includes(s.id) ? null : (
              <>
                {s.all.length === 0 ? (
                  <Text style={{ padding: 20, paddingTop: 8, fontSize: 16, color: c.muted }}>
                    {s.empty}
                  </Text>
                ) : null}
                {s.id === 'channels' ? (
                  <ListRow
                    label="Browse channels"
                    onPress={() => openWeb('/channels?view=browse')}
                    icon={
                      <SymbolView
                        name={{ android: 'manage_search', ios: 'magnifyingglass' }}
                        size={20}
                        tintColor={c.muted}
                      />
                    }
                  />
                ) : null}
              </>
            )
          }
        />
      )}
    </View>
  )
}

/**
 * The workspace, which opens the choice of another for someone in several, and search: one row, so that
 * the conversations have the room. The field comes under it when asked for, and the Search tab answers.
 */
function Bar() {
  const insets = useSafeAreaInsets()
  const { tenant, tenants } = useSession()
  const [choosing, setChoosing] = useState(false)
  const [searching, setSearching] = useState(false)
  const name = tenant?.name ?? 'Echo'
  const several = tenants.length > 1
  const show = (on: boolean) => {
    LayoutAnimation.configureNext(LayoutAnimation.create(150, 'easeInEaseOut', 'opacity'))
    setSearching(on)
  }
  return (
    <View
      style={{
        paddingTop: insets.top + 6,
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 6,
        paddingBottom: 6,
        backgroundColor: BAR.surface,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Pressable
          accessible={several}
          accessibilityRole="button"
          accessibilityLabel={several ? `${name}. Switch organisation` : undefined}
          disabled={!several}
          onPress={() => setChoosing(true)}
          style={{ flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 9,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: BAR.tile,
            }}
          >
            <Text
              allowFontScaling={false}
              style={{ fontSize: 18, fontWeight: '700', color: BAR.tileText }}
            >
              {name.charAt(0).toUpperCase()}
            </Text>
          </View>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={{ flexShrink: 1, fontSize: 21, fontWeight: '700', color: BAR.text }}
          >
            {name}
          </Text>
          {several ? (
            <Glyph android="keyboard_arrow_down" ios="chevron.down" color={BAR.muted} />
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={searching ? 'Close search' : 'Search'}
          accessibilityState={{ expanded: searching }}
          onPress={() => show(!searching)}
          android_ripple={{ color: '#ffffff22', borderless: true }}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <Glyph
            android={searching ? 'close' : 'search'}
            ios={searching ? 'xmark' : 'magnifyingglass'}
            color={BAR.text}
          />
        </Pressable>
      </View>
      {searching ? (
        <TextInput
          autoFocus
          accessibilityLabel="Search messages, channels and people"
          placeholder={`Search ${name}`}
          placeholderTextColor={BAR.muted}
          selectionColor={BAR.text}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={({ nativeEvent }) => {
            const q = nativeEvent.text.trim()
            setSearching(false)
            // The time, so that the same words asked again are asked again.
            if (q)
              router.navigate({ pathname: '/(tabs)/search', params: { q, at: `${Date.now()}` } })
          }}
          style={{
            minHeight: 44,
            marginTop: 4,
            marginRight: 10,
            marginBottom: 8,
            paddingHorizontal: 14,
            borderRadius: 12,
            fontSize: 16,
            color: BAR.text,
            backgroundColor: BAR.field,
          }}
        />
      ) : null}
      {choosing ? <OrganisationSheet onClose={() => setChoosing(false)} /> : null}
    </View>
  )
}

function SectionTitle({
  section: { title, all, add },
  folded,
  onToggle,
}: {
  section: Section
  folded: boolean
  onToggle: () => void
}) {
  const c = useColors()
  const unread = all.filter(isUnread).length
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 10,
        paddingRight: 8,
        borderTopWidth: 1,
        borderColor: c.line,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !folded }}
        accessibilityLabel={folded && unread > 0 ? `${title}, ${unread} unread` : title}
        onPress={onToggle}
        style={{
          flex: 1,
          minHeight: 50,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingLeft: 20,
        }}
      >
        <View style={{ width: 24, alignItems: 'center' }}>
          <Glyph
            android={folded ? 'chevron_right' : 'keyboard_arrow_down'}
            ios={folded ? 'chevron.right' : 'chevron.down'}
            color={c.muted}
          />
        </View>
        <Text style={{ fontSize: 16, fontWeight: '600', color: c.text }}>{title}</Text>
        {folded && unread > 0 ? <Count>{unread}</Count> : null}
      </Pressable>
      {add ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={add.label}
          onPress={() => openWeb(add.path)}
          android_ripple={{ color: '#00000014', borderless: true }}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <Glyph android="add" ios="plus" color={c.muted} />
        </Pressable>
      ) : null}
    </View>
  )
}

const Glyph = ({
  android,
  ios,
  color,
}: {
  android: AndroidSymbol
  ios: SFSymbol
  color: string
}) => <SymbolView name={{ android, ios }} size={22} tintColor={color} />
