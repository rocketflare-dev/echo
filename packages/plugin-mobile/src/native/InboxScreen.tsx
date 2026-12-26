import type { Notification } from '@rocketflare/kit-contracts/notifications'
import {
  listNotificationsRoute,
  markNotificationsReadRoute,
  unreadCountRoute,
} from '@rocketflare/kit-contracts/routes/notifications'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useFocusEffect } from 'expo-router'
import { useCallback } from 'react'
import { FlatList, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { messageOf } from './errors'
import { ago, INBOX_KEY, notificationTarget } from './inbox'
import { openDecision, openWeb } from './navigation'
import { INBOX_NAME, inboxOf } from './saved/keep'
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

/** How many notifications are unread, for the tab's badge. */
export function useUnreadCount(): number {
  const { api } = useMobile()
  const count = useQuery({
    queryKey: [...INBOX_KEY, 'unread'],
    queryFn: () => api.call(unreadCountRoute),
    refetchInterval: 60_000,
  })
  return count.data?.count ?? 0
}

export function InboxScreen() {
  const { api, config, offline, saved, confirm } = useMobile()
  const insets = useSafeAreaInsets()
  const c = useColors()
  const queries = useQueryClient()
  const unread = useUnreadCount()
  const list = useInfiniteQuery({
    queryKey: [...INBOX_KEY, 'list'],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const ask = () => api.call(listNotificationsRoute, { query: { page: pageParam } })
      if (pageParam > 1) return { data: await ask(), savedAt: null }
      const schema = listNotificationsRoute.response
      return loadSaved({ saved, confirm, name: INBOX_NAME, schema, ask, keep: inboxOf })
    },
    getNextPageParam: ({ data: { pagination: p }, savedAt }) =>
      !savedAt && p.page < p.totalPages ? p.page + 1 : undefined,
  })
  const read = useMutation({
    mutationFn: (body: { ids: string[] } | { all: true }) =>
      api.request(markNotificationsReadRoute.path, {
        method: markNotificationsReadRoute.method,
        body,
      }),
    onSettled: () => queries.invalidateQueries({ queryKey: INBOX_KEY }),
  })

  const { refetch } = list
  useFocusEffect(
    useCallback(() => {
      refetch()
      queries.invalidateQueries({ queryKey: [...INBOX_KEY, 'unread'] })
    }, [refetch, queries])
  )

  const open = (item: Notification) => {
    if (!item.readAt && !offline) read.mutate({ ids: [item.id] })
    const target = notificationTarget(item, config.notificationLinks)
    if (target?.to === 'decision') openDecision(target.runId, target.interruptId)
    if (target?.to === 'web') openWeb(target.path)
  }

  // A page may shift by one while it is read, so the same row can come twice.
  const items = [
    ...new Map(list.data?.pages.flatMap(p => p.data.items).map(n => [n.id, n] as const)).values(),
  ]
  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: c.background }}>
      <ScreenHeader title="Inbox">
        {unread > 0 ? (
          <TextButton
            label="Mark all read"
            disabled={offline}
            onPress={() => read.mutate({ all: true })}
          />
        ) : null}
      </ScreenHeader>
      {offline ? (
        <OfflineNote
          savedAt={list.data?.pages[0]?.savedAt}
          cannot="You can read these, but not answer or mark them read until you are connected."
        />
      ) : null}
      {list.isPending ? (
        <Loading />
      ) : list.isError && items.length === 0 ? (
        <Message title="Your inbox did not load" body={messageOf(list.error)}>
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
            !offline && (list.isError || read.isError) ? (
              <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
                <ErrorText>{messageOf(list.error ?? read.error)}</ErrorText>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <Message title="Nothing needs you" body="Requests and updates for you appear here." />
          }
          renderItem={({ item }) => <Row item={item} onPress={() => open(item)} />}
        />
      )}
    </View>
  )
}

function Row({ item, onPress }: { item: Notification; onPress: () => void }) {
  const c = useColors()
  const unread = !item.readAt
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[unread ? 'Unread' : '', item.title, item.body]
        .filter(Boolean)
        .join('. ')}
      onPress={onPress}
      android_ripple={{ color: '#00000014' }}
      style={{
        flexDirection: 'row',
        gap: 12,
        paddingHorizontal: 20,
        paddingVertical: 14,
        borderBottomWidth: 1,
        borderColor: c.line,
      }}
    >
      <View
        style={{
          width: 8,
          height: 8,
          marginTop: 8,
          borderRadius: 4,
          backgroundColor: unread ? c.brand : 'transparent',
        }}
      />
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          style={{
            fontSize: 16,
            lineHeight: 23,
            fontWeight: unread ? '600' : '400',
            color: c.text,
          }}
        >
          {item.title}
        </Text>
        {item.body ? (
          <Text numberOfLines={3} style={{ fontSize: 15, lineHeight: 21, color: c.muted }}>
            {item.body}
          </Text>
        ) : null}
      </View>
      <Text style={{ fontSize: 13, lineHeight: 23, color: c.muted }}>{ago(item.createdAt)}</Text>
    </Pressable>
  )
}
