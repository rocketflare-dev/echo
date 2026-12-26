/** In place of what this app does not know, or under what it knows only a part of. */
import { useColors, useMobile } from '@rocketflare/plugin-mobile/native'
import { Linking, Text, View } from 'react-native'
import { UPDATE } from '../server/read'
import { SmallButton } from './SmallButton'

export function NewerNote({ said = UPDATE }: { said?: string }) {
  const c = useColors()
  const { updateUrl } = useMobile().config
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 }}>
      <Text
        accessibilityLabel={said}
        style={{ minHeight: 23, fontSize: 16, lineHeight: 23, fontStyle: 'italic', color: c.muted }}
      >
        {UPDATE}
      </Text>
      {updateUrl ? (
        <SmallButton
          label="Update"
          said="Update Echo"
          onPress={() => void Linking.openURL(updateUrl).catch(() => {})}
        />
      ) : null}
    </View>
  )
}
