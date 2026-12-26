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
import { Pressable, RefreshControl, SectionList, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ConversationRow, Count, ListRow } from '../../conversations/ConversationRow'
import { useChannels, useListRefresh } from '../../conversations/channels'
import { useAsksEcho } from '../../conversations/useAsksEcho'
import { useFolded } from '../../conversations/useFolded'
import { type AndroidSymbol, type SFSymbol, SymbolView } from '../../symbol'
import { BAR } from '../../theme'

interface Section {
  id: string
  title: string
  empty: string
  add: { label: string; path: string }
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
  const { channels, directs } = inSections(list.items)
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

/** The workspace, and the way into search. */
function Bar() {
  const insets = useSafeAreaInsets()
  const { tenant } = useSession()
  const name = tenant?.name ?? 'Echo'
  return (
    <View
      style={{
        paddingTop: insets.top + 8,
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 16,
        paddingBottom: 14,
        gap: 12,
        backgroundColor: BAR.surface,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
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
          style={{ flex: 1, fontSize: 21, fontWeight: '700', color: BAR.text }}
        >
          {name}
        </Text>
      </View>
      <Pressable
        accessibilityRole="search"
        accessibilityLabel="Search messages, channels and people"
        onPress={() => router.navigate('/(tabs)/search')}
        style={{
          minHeight: 44,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 14,
          borderRadius: 12,
          backgroundColor: BAR.field,
        }}
      >
        <Glyph android="search" ios="magnifyingglass" color={BAR.text} />
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, color: BAR.text }}>
          Search {name}
        </Text>
      </Pressable>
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={add.label}
        onPress={() => openWeb(add.path)}
        android_ripple={{ color: '#00000014', borderless: true }}
        style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
      >
        <Glyph android="add" ios="plus" color={c.muted} />
      </Pressable>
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
