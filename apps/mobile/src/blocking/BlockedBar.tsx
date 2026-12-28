/** In the message box's place, in a direct message with someone the reader has blocked. */
import { Button, useColors, useMutation } from '@rocketflare/plugin-mobile/native'
import type { Person } from '@rocketflare/shared/channels/index'
import { Text, View } from 'react-native'
import { nameOf } from './blocked'
import { useBlocking } from './useBlocks'

export function BlockedBar({ person }: { person: Person }) {
  const c = useColors()
  const { unblock } = useBlocking()
  const undo = useMutation({ mutationFn: () => unblock(person) })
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
      <Text style={{ fontSize: 15, color: c.muted }}>You blocked {nameOf(person)}.</Text>
      <Button quiet label="Unblock" busy={undo.isPending} onPress={() => undo.mutate()} />
    </View>
  )
}
