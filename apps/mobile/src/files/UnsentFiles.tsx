/** The pictures and files of a message on its way, from the phone's own copies of them. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import { useMemo } from 'react'
import { Text, View } from 'react-native'
import { Arranged } from './Arranged'
import { Card } from './Card'
import { useFiles } from './FilesProvider'
import { asShown, type SendingFile } from './sending'
import { Tile } from './Tile'

export function UnsentFiles({ files, failed }: { files: SendingFile[]; failed: boolean }) {
  const { phone } = useFiles()
  const shown = useMemo(() => files.map(asShown), [files])
  return (
    <Arranged
      files={shown}
      picture={(file, box) => (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={file.name}
          style={{ alignSelf: 'flex-start' }}
        >
          <Tile uri={phone.uriOf({ key: file.id })} box={box} faded={!failed} />
        </View>
      )}
      other={file => <Card file={file} />}
    />
  )
}

/** How much of them has gone, 0 to 1. */
export function Progress({ gone }: { gone: number }) {
  const c = useColors()
  const percent = Math.round(gone * 100)
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Sending files"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={{ flex: 1, gap: 4 }}
    >
      <Text style={{ fontSize: 14, color: c.muted }}>Sending {percent}%</Text>
      <View style={{ height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: c.line }}>
        <View style={{ width: `${percent}%`, height: 4, backgroundColor: c.brand }} />
      </View>
    </View>
  )
}
