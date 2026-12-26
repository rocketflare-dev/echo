/** Every direct message, the one with Echo included. */
import {
  Button,
  Loading,
  Message,
  messageOf,
  OfflineNote,
  openWeb,
  ScreenHeader,
  TextButton,
  useColors,
  useMobile,
} from '@rocketflare/plugin-mobile/native'
import { inSections } from '@rocketflare/shared/channels/unread'
import { FlatList, RefreshControl, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ConversationRow } from '../../conversations/ConversationRow'
import { useChannels, useListRefresh } from '../../conversations/channels'

export default function DirectMessages() {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { offline } = useMobile()
  const list = useChannels()
  const refresh = useListRefresh(list.refetch)
  const write = () => openWeb('/channels?view=dm')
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
      <ScreenHeader title="Direct messages">
        <TextButton label="New" onPress={write} />
      </ScreenHeader>
      {offline ? (
        <OfflineNote
          savedAt={list.savedAt}
          cannot="The conversations you opened lately can be read."
        />
      ) : null}
      {list.isPending ? (
        <Loading />
      ) : !list.data ? (
        <Message title="Your direct messages did not load" body={messageOf(list.error)}>
          <Button label="Try again" onPress={() => list.refetch()} />
        </Message>
      ) : (
        <FlatList
          data={inSections(list.items).directs}
          keyExtractor={channel => channel.id}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 32 }}
          refreshControl={<RefreshControl {...refresh} colors={[c.brand]} />}
          renderItem={({ item }) => <ConversationRow large channel={item} />}
          ListEmptyComponent={
            <Message title="No direct messages yet" body="Write to one person, or to a few.">
              <Button label="New direct message" onPress={write} />
            </Message>
          }
        />
      )}
    </View>
  )
}
