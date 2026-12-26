/** Stops an app and a server that no longer understand each other, and mentions a newer version. */
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { AppState, Linking, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  appVerdict,
  CLIENT_API_HEADER,
  CLIENT_API_VERSION,
  type CompatVerdict,
  compatResponseSchema,
} from '../contracts/client-api'
import { compatRoute } from '../contracts/index'
import { useMobile } from './session'
import { Button, Message, TextButton } from './ui'

/** Null when the server cannot say (offline, or it has no such route): that never stops anyone. */
async function askServer(origin: string, ownApi?: string): Promise<CompatVerdict | null> {
  try {
    const res = await fetch(origin + compatRoute.path, {
      headers: {
        Accept: 'application/json',
        [CLIENT_API_HEADER]: CLIENT_API_VERSION,
        // The phone would keep the last answer for a minute, and "Check again" would do nothing.
        'Cache-Control': 'no-cache',
      },
    })
    if (!res.ok) return null
    return appVerdict(compatResponseSchema.parse(await res.json()), ownApi)
  } catch {
    return null
  }
}

export interface VersionWords {
  required: { title: string; body: string }
  serverBehind: { title: string; body: string }
  recommended: string
}

const ownWords = (name: string, canGet: boolean): VersionWords => ({
  required: {
    title: `Update ${name}`,
    body: canGet
      ? 'This version no longer works with the server.'
      : 'This version no longer works with the server. Install the newest one to carry on.',
  },
  serverBehind: {
    title: 'The server needs an update',
    body: `This version of ${name} is newer than the server it talks to. It will work once the server is updated.`,
  },
  recommended: `A new version of ${name} is available.`,
})

export function UpdateGate({ words, children }: { words?: VersionWords; children: ReactNode }) {
  const { config } = useMobile()
  const { origin, name, updateUrl, api } = config
  const insets = useSafeAreaInsets()
  const [verdict, setVerdict] = useState<CompatVerdict | null>(null)
  const [dismissed, setDismissed] = useState(false)

  const check = useCallback(async () => {
    const answer = await askServer(origin, api)
    // Silence keeps the last answer: going offline does not lift a stop.
    if (answer) setVerdict(answer)
  }, [origin, api])

  useEffect(() => {
    check()
    const sub = AppState.addEventListener('change', now => {
      if (now === 'active') check()
    })
    return () => sub.remove()
  }, [check])

  const update = updateUrl ? () => void Linking.openURL(updateUrl).catch(() => {}) : null
  const say = words ?? ownWords(name, update !== null)

  if (verdict === 'required') {
    return (
      <Message {...say.required}>
        {update ? <Button label="Get the update" onPress={update} /> : null}
        <Button quiet label="Check again" onPress={check} />
      </Message>
    )
  }
  if (verdict === 'server-behind') {
    return (
      <Message {...say.serverBehind}>
        <Button label="Check again" onPress={check} />
      </Message>
    )
  }
  return (
    <>
      {children}
      {verdict === 'recommended' && !dismissed ? (
        <View
          accessibilityLiveRegion="polite"
          style={{
            position: 'absolute',
            left: 12,
            right: 12,
            bottom: insets.bottom + 92,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 20,
            paddingVertical: 12,
            paddingHorizontal: 18,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: config.colors.line,
            backgroundColor: config.colors.surface,
          }}
        >
          <Text style={{ flex: 1, fontSize: 15, color: config.colors.text }}>
            {say.recommended}
          </Text>
          {update ? <TextButton label="Update" onPress={update} /> : null}
          <TextButton label="Later" onPress={() => setDismissed(true)} />
        </View>
      ) : null}
    </>
  )
}
