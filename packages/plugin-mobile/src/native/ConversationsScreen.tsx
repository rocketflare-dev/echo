import type { Conversation } from '@rocketflare/kit-contracts/ai/chat'
import { listConversationsRoute } from '@rocketflare/kit-contracts/routes/chat'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useFocusEffect } from 'expo-router'
import { useCallback } from 'react'
import { FlatList, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { messageOf } from './errors'
import { ago } from './inbox'
import { openConversation } from './navigation'
import { CHATS_NAME } from './saved/keep'
import { loadSaved } from './saved/load'
import { useMobile } from './session'
import {
  Button,
  ErrorText,
  Loading,
  Message,
  OfflineNote,
  ScreenHeader,
  TextButton,
  useColors,
} from './ui'

export const CHATS_KEY = ['mobile', 'chats']

/** The person's conversations. Each opens as its own screen. */
export function ConversationsScreen() {
  const { api, offline, saved, confirm } = useMobile()
  const c = useColors()
  const insets = useSafeAreaInsets()
  const list = useInfiniteQuery({
    queryKey: [...CHATS_KEY, 'list'],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const ask = () => api.call(listConversationsRoute, { query: { page: pageParam } })
      if (pageParam > 1) return { data: await ask(), savedAt: null }
      const schema = listConversationsRoute.response
      return loadSaved({ saved, confirm, name: CHATS_NAME, schema, ask })
    },
    getNextPageParam: ({ data: { pagination: p }, savedAt }) =>
      !savedAt && p.page < p.totalPages ? p.page + 1 : undefined,
  })
  const { refetch } = list
  useFocusEffect(
    useCallback(() => {
      refetch()
    }, [refetch])
  )
  const items = [
    ...new Map(list.data?.pages.flatMap(p => p.data.items).map(i => [i.id, i] as const)).values(),
  ]
  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: c.background }}>
      <ScreenHeader title="Chat">
        <TextButton label="New chat" onPress={() => openConversation('new')} />
      </ScreenHeader>
      {offline ? (
        <OfflineNote
          savedAt={list.data?.pages[0]?.savedAt}
          cannot="You can read the chats you opened before, and write a message to send later."
        />
      ) : null}
      {list.isPending ? (
        <Loading />
      ) : list.isError && items.length === 0 ? (
        <Message title="Your chats did not load" body={messageOf(list.error)}>
          <Button label="Try again" onPress={() => refetch()} />
        </Message>
      ) : (
        <FlatList
          data={items}
          keyExtractor={item => item.id}
          refreshing={list.isRefetching && !list.isFetchingNextPage}
          onRefresh={refetch}
          onEndReached={() => {
            if (list.hasNextPage && !list.isFetching) list.fetchNextPage()
          }}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
          ListHeaderComponent={
            list.isError && !offline ? (
              <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
                <ErrorText>{messageOf(list.error)}</ErrorText>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <Message title="No chats yet" body="Ask a question about your work to start one.">
              <Button label="New chat" onPress={() => openConversation('new')} />
            </Message>
          }
          renderItem={({ item }) => <Row item={item} />}
        />
      )}
    </View>
  )
}

function Row({ item }: { item: Conversation }) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => openConversation(item.id)}
      android_ripple={{ color: '#00000014' }}
      style={{
        flexDirection: 'row',
        gap: 12,
        paddingHorizontal: 20,
        paddingVertical: 16,
        borderBottomWidth: 1,
        borderColor: c.line,
      }}
    >
      <Text numberOfLines={2} style={{ flex: 1, fontSize: 16, lineHeight: 23, color: c.text }}>
        {item.title}
      </Text>
      <Text style={{ fontSize: 13, lineHeight: 23, color: c.muted }}>
        {ago(item.lastMessageAt ?? item.createdAt)}
      </Text>
    </Pressable>
  )
}
