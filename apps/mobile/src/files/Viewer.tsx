/** One picture on the whole screen: pinch, drag, or tap twice. The picture itself is loaded only now. */
import { useLock, useMobile } from '@rocketflare/plugin-mobile/native'
import { fileUrl, type MessageFile, shownUrl } from '@rocketflare/shared/files/index'
import { useState } from 'react'
import {
  ActivityIndicator,
  Image,
  Modal,
  PixelRatio,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFiles } from './FilesProvider'
import { safeName } from './shown'
import { useHandOver } from './useHandOver'
import { useShown } from './useShown'
import { ViewerTool } from './ViewerTool'
import { saysMissing } from './words'
import { fineness, fitted, held, type Size, tappedTwice, WHOLE, zoomed } from './zoom'

export function Viewer({ file, onClose }: { file: MessageFile; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const { covered } = useLock()
  const { offline } = useMobile()
  const { shown } = useFiles()
  const { uri, failure, retry, onBroken } = useShown(fileUrl(file.id), safeName(file.name))
  const { doing, problem, saved, hand } = useHandOver(file)
  // It would draw over the lock.
  if (covered) return null
  const small = shown.peek(shownUrl(file))
  const bar = {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: '#000000b3',
  } as const
  const text = { fontSize: 16, color: '#ffffff' } as const
  const said = failure
    ? saysMissing(file, failure, offline)
    : (problem ?? (saved ? 'Saved to Downloads' : undefined))
  return (
    <Modal
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <GestureHandlerRootView
        accessibilityViewIsModal
        style={{ flex: 1, backgroundColor: '#000000' }}
      >
        {uri || (small && failure !== 'gone') ? (
          <Zoomed file={file} uri={uri} small={small} onError={onBroken} />
        ) : null}
        <View style={{ ...bar, top: 0, paddingTop: insets.top }}>
          <ViewerTool label="Close" icon={{ android: 'close', ios: 'xmark' }} onPress={onClose} />
          <Text numberOfLines={1} ellipsizeMode="middle" style={{ ...text, flex: 1 }}>
            {file.name}
          </Text>
          {uri || failure ? null : (
            <ActivityIndicator accessibilityLabel="Loading the picture" color="#ffffff" />
          )}
          {failure === 'gone' ? null : (
            <ViewerTool
              label="Save to this phone"
              icon={{ android: 'download', ios: 'arrow.down.to.line' }}
              disabled={doing !== undefined}
              onPress={() => void hand('save')}
            />
          )}
        </View>
        {said ? (
          <View
            accessibilityLiveRegion="polite"
            style={{ ...bar, bottom: 0, minHeight: 48, paddingBottom: insets.bottom }}
          >
            <Text
              accessibilityRole={failure === 'lost' ? 'button' : undefined}
              onPress={failure === 'lost' ? retry : undefined}
              style={{ ...text, flex: 1, paddingHorizontal: 8, paddingVertical: 12 }}
            >
              {said}
            </Text>
          </View>
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  )
}

function Zoomed({
  file,
  uri,
  small,
  onError,
}: {
  file: MessageFile
  uri?: string
  small?: string
  onError: () => void
}) {
  const { width, height } = useWindowDimensions()
  const screen = { width, height }
  // The server may not know its size: then the picture says it.
  const [found, setFound] = useState<Size | null>(
    file.width && file.height ? { width: file.width, height: file.height } : null
  )
  const [drawn, setDrawn] = useState(false)
  const picture = found ?? screen
  const fit = fitted(picture, screen)
  const fine = fineness(picture, fit, PixelRatio.get())

  const place = useSharedValue(WHOLE)
  const start = useSharedValue({ ...WHOLE, focus: { x: 0, y: 0 } })
  /** From the middle of the screen, which the gestures count from the corner of. */
  const middle = (x: number, y: number) => {
    'worklet'
    return { x: x - width / 2, y: y - height / 2 }
  }
  const pinch = usePinchGesture({
    onActivate: event => {
      'worklet'
      start.value = { ...place.value, focus: middle(event.focalX, event.focalY) }
    },
    onUpdate: event => {
      'worklet'
      const { focus } = start.value
      const next = zoomed(start.value, event.scale, focus)
      const now = middle(event.focalX, event.focalY)
      // The two fingers drag it as well.
      const [x, y] = [next.x + now.x - focus.x, next.y + now.y - focus.y]
      place.value = held({ scale: next.scale, x, y }, fit, screen)
    },
  })
  const pan = usePanGesture({
    maxPointers: 1,
    onUpdate: event => {
      'worklet'
      const { scale, x, y } = place.value
      place.value = held({ scale, x: x + event.changeX, y: y + event.changeY }, fit, screen)
    },
  })
  const twice = useTapGesture({
    numberOfTaps: 2,
    onActivate: event => {
      'worklet'
      place.value = withTiming(
        held(tappedTwice(place.value, middle(event.x, event.y)), fit, screen),
        { duration: 180 }
      )
    },
  })
  const gesture = useSimultaneousGestures(pinch, pan, twice)
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: place.value.x },
      { translateY: place.value.y },
      { scale: place.value.scale / fine },
    ],
  }))
  // Laid out larger than the screen and drawn smaller, so that there is more of it to zoom in on.
  const size = { width: fit.width * fine, height: fit.height * fine }
  const over = { position: 'absolute', width: '100%', height: '100%' } as const
  return (
    <GestureDetector gesture={gesture}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={file.name}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}
      >
        <Animated.View style={[{ ...size, flexShrink: 0 }, style]}>
          {small && !(drawn && uri) ? (
            <Image source={{ uri: small }} resizeMode="contain" fadeDuration={0} style={over} />
          ) : null}
          {uri ? (
            <Image
              source={{ uri }}
              resizeMode="contain"
              resizeMethod="resize"
              fadeDuration={0}
              onLoad={({ nativeEvent: { source } }) => {
                setDrawn(true)
                if (!found && source.width && source.height)
                  setFound({ width: source.width, height: source.height })
              }}
              onError={onError}
              style={over}
            />
          ) : null}
        </Animated.View>
      </View>
    </GestureDetector>
  )
}
