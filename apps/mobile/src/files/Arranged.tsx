/** Where a message's files go, sent or not: several pictures in one row that scrolls sideways, the rest below it. */
import type { MessageFile } from '@rocketflare/shared/files/index'
import { isShownImage } from '@rocketflare/shared/files/index'
import { arranged, imageBox, stripBox } from '@rocketflare/shared/files/show'
import { Fragment, type ReactNode } from 'react'
import { ScrollView, useWindowDimensions, View } from 'react-native'

export interface Box {
  width: number
  height: number
}
/** What a row has beside its words: the photo of who wrote it, and the edges. */
const BESIDE = 74

export function Arranged<T extends MessageFile>({
  files,
  picture,
  other,
}: {
  files: T[]
  picture: (file: T, box: Box) => ReactNode
  other: (file: T) => ReactNode
}) {
  const room = Math.min(360, useWindowDimensions().width - BESIDE)
  const { strip, listed } = arranged(files)
  return (
    <View style={{ gap: 6, paddingVertical: 4 }}>
      {strip.length > 0 ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="handled"
          accessibilityLabel={`${strip.length} pictures`}
          contentContainerStyle={{ gap: 6 }}
        >
          {strip.map(file => (
            <Fragment key={file.id}>{picture(file, stripBox(file))}</Fragment>
          ))}
        </ScrollView>
      ) : null}
      {listed.map(file => (
        <Fragment key={file.id}>
          {isShownImage(file)
            ? picture(file, imageBox(file, { width: room, height: 256 }))
            : other(file)}
        </Fragment>
      ))}
    </View>
  )
}
