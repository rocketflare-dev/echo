/** The pictures and files of a message that was sent. */
import { useMobile } from '@rocketflare/plugin-mobile/native'
import { type MessageFile, shownUrl } from '@rocketflare/shared/files/index'
import { memo } from 'react'
import { Pressable } from 'react-native'
import { Arranged, type Box } from './Arranged'
import { FileCard } from './FileCard'
import { safeName } from './shown'
import { Tile } from './Tile'
import { useShown } from './useShown'
import { saysMissing } from './words'

export const MessageFiles = memo(function MessageFiles({
  files,
  onPicture,
  onLongPress,
}: {
  files: MessageFile[]
  onPicture: (file: MessageFile) => void
  onLongPress?: () => void
}) {
  return (
    <Arranged
      files={files}
      picture={(file, box) => (
        <PictureTile
          file={file}
          box={box}
          onOpen={() => onPicture(file)}
          onLongPress={onLongPress}
        />
      )}
      other={file => <FileCard file={file} onLongPress={onLongPress} />}
    />
  )
})

function PictureTile({
  file,
  box,
  onOpen,
  onLongPress,
}: {
  file: MessageFile
  box: Box
  onOpen: () => void
  onLongPress?: () => void
}) {
  const { offline } = useMobile()
  const { uri, failure, retry, onBroken } = useShown(shownUrl(file), safeName(file.name))
  const instead = failure && saysMissing(file, failure, offline)
  const final = failure === 'gone' || failure === 'broken'
  return (
    <Pressable
      accessibilityRole={failure ? 'button' : 'imagebutton'}
      accessibilityLabel={instead ?? `Open picture ${file.name}`}
      accessibilityState={{ disabled: final }}
      onPress={final ? undefined : failure ? retry : onOpen}
      onLongPress={onLongPress}
      // A very wide or tall picture is a thin one.
      style={{ alignSelf: 'flex-start', minWidth: 44, minHeight: 44, justifyContent: 'center' }}
    >
      <Tile uri={uri} box={box} instead={instead} onError={onBroken} />
    </Pressable>
  )
}
