/** Everyone the reader has blocked here, each with Unblock. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import { ScrollView, Text, View } from 'react-native'
import { Picture } from '../conversation/Picture'
import { Sheet, SheetTitle } from '../conversation/Sheet'
import { SmallButton } from '../conversation/SmallButton'
import { nameOf } from './blocked'
import { useBlocking, useBlocks } from './useBlocks'

export function BlockedPeople({ onClose }: { onClose: () => void }) {
  const c = useColors()
  const { people } = useBlocks()
  const { unblock } = useBlocking()
  return (
    <Sheet onClose={onClose}>
      <SheetTitle title="People I have blocked" />
      <ScrollView style={{ flexGrow: 0, maxHeight: 420, marginTop: 8 }}>
        {people.length === 0 ? (
          <Text style={{ padding: 20, fontSize: 16, color: c.muted }}>Nobody now.</Text>
        ) : null}
        {people.map(person => (
          <View
            key={person.id}
            style={{
              minHeight: 56,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 20,
            }}
          >
            <Picture author={person} size={30} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, color: c.text }}>
              {nameOf(person)}
            </Text>
            <SmallButton
              label="Unblock"
              said={`Unblock ${nameOf(person)}`}
              onPress={() => void unblock(person)}
            />
          </View>
        ))}
      </ScrollView>
    </Sheet>
  )
}
