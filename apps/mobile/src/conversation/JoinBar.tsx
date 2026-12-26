import {
  Button,
  ErrorText,
  messageOf,
  useColors,
  useMobile,
  useMutation,
  useQueryClient,
} from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { channelKeys } from '@rocketflare/shared/messaging/query-keys'
import { Text, View } from 'react-native'
import { channelReader } from '../server/read'
import { routes } from '../server/routes'
import type { HeldChannel } from './feed'

/** In the message box's place for someone who reads a channel and is not in it. */
export function JoinBar({ channel }: { channel: Channel }) {
  const c = useColors()
  const { api } = useMobile()
  const queries = useQueryClient()
  const { id } = channel
  const join = useMutation({
    mutationFn: async () => channelReader.parse(await api.ask(routes.join, { params: { id } })),
    onSuccess: joined => {
      queries.setQueryData<HeldChannel>(channelKeys.detail(id), { channel: joined, savedAt: null })
      return queries.invalidateQueries({ queryKey: channelKeys.all })
    },
  })
  const open = channel.kind === 'public'
  const problem = join.isError ? `Not joined. ${messageOf(join.error)}` : ''
  return (
    <View
      style={{
        paddingHorizontal: 14,
        paddingVertical: 10,
        gap: 8,
        borderTopWidth: 1,
        borderColor: c.line,
      }}
    >
      <Text style={{ fontSize: 15, color: c.muted }}>
        {open ? 'Join this channel to post in it.' : 'You cannot write here.'}
      </Text>
      {problem ? <ErrorText>{problem}</ErrorText> : null}
      {open ? (
        <Button label="Join channel" busy={join.isPending} onPress={() => join.mutate()} />
      ) : null}
    </View>
  )
}
