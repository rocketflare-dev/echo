import { type ComponentRef, useEffect, useRef, useState } from 'react'
import { Keyboard, type View } from 'react-native'

/** How much of a view the keyboard covers. Android 16 no longer shrinks the window for it. */
export function useCovered() {
  const frame = useRef<ComponentRef<typeof View>>(null)
  const [covered, setCovered] = useState(0)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => {
      frame.current?.measureInWindow((_x, y, _width, height) => {
        setCovered(Math.max(0, y + height - e.endCoordinates.screenY) || 0)
      })
    })
    const hide = Keyboard.addListener('keyboardDidHide', () => setCovered(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return { frame, covered }
}
