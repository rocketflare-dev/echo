/** What is in the message box besides its words, each with a button to take it out. */
import { ErrorText, useColors } from '@rocketflare/plugin-mobile/native'
import { isInlineImage } from '@rocketflare/shared/files/index'
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import { SymbolView } from '../symbol'
import type { InBox } from './chosen'
import { useFiles } from './FilesProvider'
import type { SendingFile } from './sending'
import { Tile } from './Tile'
import { saysSize } from './words'

const SIDE = 72

export function Previews({
  items,
  adding,
  refused,
  onRemove,
}: InBox & { onRemove: (key: string) => void }) {
  const c = useColors()
  return (
    <>
      {refused.length > 0 ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 4 }}>
          <ErrorText>{refused.join('\n')}</ErrorText>
        </View>
      ) : null}
      {items.length + adding > 0 ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="handled"
          accessibilityLabel="Files to send"
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingBottom: 8 }}
        >
          {items.map(file => (
            <Preview key={file.key} file={file} onRemove={() => onRemove(file.key)} />
          ))}
          {adding > 0 ? (
            <View
              accessible
              accessibilityLiveRegion="polite"
              accessibilityLabel={adding === 1 ? 'Adding a file' : `Adding ${adding} files`}
              style={{ width: SIDE, height: SIDE, justifyContent: 'center' }}
            >
              <ActivityIndicator color={c.muted} />
            </View>
          ) : null}
        </ScrollView>
      ) : null}
    </>
  )
}

function Preview({ file, onRemove }: { file: SendingFile; onRemove: () => void }) {
  const c = useColors()
  const { phone } = useFiles()
  const { name, contentType, sizeBytes } = file
  const picture = isInlineImage(contentType)
  return (
    <View style={{ flexDirection: 'row' }}>
      <View
        accessible
        accessibilityRole={picture ? 'image' : undefined}
        accessibilityLabel={`${name}, ${saysSize(sizeBytes)}`}
      >
        {picture ? (
          <Tile uri={phone.uriOf(file)} box={{ width: SIDE, height: SIDE }} />
        ) : (
          <View
            style={{
              width: 168,
              height: SIDE,
              paddingLeft: 10,
              paddingRight: 34,
              gap: 2,
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: c.line,
              borderRadius: 10,
            }}
          >
            <Text
              numberOfLines={2}
              ellipsizeMode="middle"
              style={{ fontSize: 14, fontWeight: '500', color: c.text }}
            >
              {name}
            </Text>
            <Text style={{ fontSize: 13, color: c.muted }}>{saysSize(sizeBytes)}</Text>
          </View>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove ${name}`}
        onPress={onRemove}
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          width: 44,
          height: 44,
          padding: 4,
          alignItems: 'flex-end',
        }}
      >
        <View style={{ padding: 3, borderRadius: 12, backgroundColor: '#000000b3' }}>
          <SymbolView name={{ android: 'close', ios: 'xmark' }} size={16} tintColor="#ffffff" />
        </View>
      </Pressable>
    </View>
  )
}
