/** A file that was sent: a tap opens it in another app, and the button saves it to the phone. */
import { ErrorText } from '@rocketflare/plugin-mobile/native'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { View } from 'react-native'
import { RoundTool } from '../conversation/RoundTool'
import { Card } from './Card'
import { useHandOver } from './useHandOver'

export function FileCard({ file, onLongPress }: { file: MessageFile; onLongPress?: () => void }) {
  const { doing, gone, problem, saved, hand, cancel } = useHandOver(file)
  const about = doing
    ? gone === undefined
      ? 'Loading…'
      : `Loading ${Math.round(gone * 100)}%`
    : saved
      ? 'Saved to Downloads'
      : undefined
  return (
    <View style={{ gap: 2 }}>
      <Card
        file={file}
        about={about}
        said="Open"
        onPress={() => void hand('open')}
        onLongPress={onLongPress}
      >
        {doing ? (
          <RoundTool
            label={`Cancel loading ${file.name}`}
            icon={{ android: 'close', ios: 'xmark' }}
            onPress={cancel}
          />
        ) : (
          <RoundTool
            label={`Save ${file.name} to this phone`}
            icon={{ android: 'download', ios: 'arrow.down.to.line' }}
            onPress={() => void hand('save')}
          />
        )}
      </Card>
      {problem ? <ErrorText>{problem}</ErrorText> : null}
    </View>
  )
}
