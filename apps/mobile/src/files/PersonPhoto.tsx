/** Somebody's photo. The app's own server's is loaded with the session, and is kept no longer than any other picture. */
import { useColors, useMobile } from '@rocketflare/plugin-mobile/native'
import { type ReactNode, useState } from 'react'
import { Image, type ImageStyle } from 'react-native'
import { useShown } from './useShown'
import { whereIs } from './where-is'

export function PersonPhoto({
  url,
  style,
  otherwise,
}: {
  url: string
  style: ImageStyle
  /** When there is no such picture. */
  otherwise: ReactNode
}) {
  const c = useColors()
  const at = whereIs(url, useMobile().api.origin)
  const { uri, failure } = useShown(at?.path ?? null)
  const [broken, setBroken] = useState(false)
  if (!at || broken || failure === 'gone') return otherwise
  const from = at.elsewhere ?? uri
  return (
    <Image
      accessible={false}
      source={from ? { uri: from } : undefined}
      fadeDuration={0}
      onError={() => setBroken(true)}
      style={{ ...style, backgroundColor: c.line }}
    />
  )
}
