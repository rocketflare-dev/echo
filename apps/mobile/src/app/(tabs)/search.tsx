/** Search as the web app's search box does it: messages, channels and people this person may read. */

import {
  Input,
  Loading,
  Message,
  messageOf,
  openLink,
  ScreenHeader,
  useColors,
  useMobile,
  useQuery,
} from '@rocketflare/plugin-mobile/native'
import { useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { FlatList, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { searchReader } from '../../server/read'
import { routes } from '../../server/routes'

/** Long enough that a word being typed is one search. */
const PAUSE_MS = 300

function usePaused(text: string) {
  const [paused, setPaused] = useState(text)
  useEffect(() => {
    const timer = setTimeout(() => setPaused(text), PAUSE_MS)
    return () => clearTimeout(timer)
  }, [text])
  return paused
}

export default function Search() {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { api, config } = useMobile()
  // Words typed on Home. `at` is when, so that the same ones again count as new.
  const { q: asked, at } = useLocalSearchParams<{ q?: string; at?: string }>()
  const [text, setText] = useState('')
  // biome-ignore lint/correctness/useExhaustiveDependencies: `at` is the asking
  useEffect(() => {
    if (typeof asked === 'string') setText(asked)
  }, [asked, at])
  const q = usePaused(text.trim())
  const found = useQuery({
    queryKey: ['search', q],
    enabled: q !== '',
    queryFn: async () =>
      searchReader.parse(await api.ask(routes.search, { query: { limit: 30, q } })).items,
  })
  return (
    <View
      style={{
        flex: 1,
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
        backgroundColor: c.background,
      }}
    >
      <ScreenHeader title="Search" />
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Input
          accessibilityLabel="Search messages, channels and people"
          placeholder="Messages, channels and people"
          value={text}
          onChangeText={setText}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
      </View>
      {q === '' ? (
        <Message
          title="Find a message"
          body="Or a channel, or a person. You see only what you may read."
        />
      ) : found.isPending ? (
        <Loading />
      ) : found.isError ? (
        <Message title="The search did not work" body={messageOf(found.error)} />
      ) : (
        <FlatList
          data={found.data}
          keyExtractor={hit => `${hit.kind}:${hit.ref}`}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 32 }}
          ListEmptyComponent={<Message title="Nothing found" body={`Nothing matches “${q}”.`} />}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => openLink(item.href, config)}
              android_ripple={{ color: '#00000014' }}
              style={{
                gap: 2,
                paddingHorizontal: 20,
                paddingVertical: 12,
                borderBottomWidth: 1,
                borderColor: c.line,
              }}
            >
              <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: '600', color: c.text }}>
                {item.title}
              </Text>
              {item.snippet ? (
                <Text numberOfLines={2} style={{ fontSize: 15, lineHeight: 21, color: c.muted }}>
                  {item.snippet}
                </Text>
              ) : null}
            </Pressable>
          )}
        />
      )}
    </View>
  )
}
