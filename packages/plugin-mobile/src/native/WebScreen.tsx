/** One page of the web app. Each tab and each pushed page has its own, so each keeps its place. */

import { useQueryClient } from '@tanstack/react-query'
import { getRandomBytes } from 'expo-crypto'
import { useFocusEffect } from 'expo-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { AppState, BackHandler, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview'
import { BRIDGE_VERSION, SHELL_AGENT } from '../contracts/bridge'
import { createBridge } from './bridge'
import { bridgeActs } from './bridge-acts'
import { INBOX_KEY } from './inbox'
import { isOwnPage, safePath } from './links'
import { useLock } from './lock/lock'
import { openLink } from './navigation'
import { pageScript } from './page-script'
import { useMobile } from './session'
import { Button, Loading, Message } from './ui'
import { useCovered } from './use-covered'

type Shown = 'loading' | 'page' | 'unreachable' | 'server-error'

export function WebScreen({
  path,
  tab = false,
}: {
  path: string
  /** A tab has no header above it, so the page keeps clear of the status bar itself. */
  tab?: boolean
}) {
  const { config, state, refresh } = useMobile()
  const { name, origin, colors } = config
  const insets = useSafeAreaInsets()
  const { frame, covered } = useCovered()
  const web = useRef<WebView<object>>(null)
  const canGoBack = useRef(false)
  const [shown, setShown] = useState<Shown>('loading')
  const [attempt, setAttempt] = useState(0)
  const queries = useQueryClient()
  const { covered: hidden } = useLock()
  const focused = useRef(false)
  const uncovered = useRef(false)
  uncovered.current = !hidden
  const { script, receive } = useMemo(() => {
    const secret = Array.from(getRandomBytes(16), b => b.toString(16).padStart(2, '0')).join('')
    return {
      script: pageScript(config, secret),
      receive: createBridge({
        origin,
        secret,
        inFront: () => focused.current && uncovered.current && AppState.currentState === 'active',
        acts: bridgeActs(() => void queries.invalidateQueries({ queryKey: INBOX_KEY })),
        onLink: url => openLink(url, config),
        run: answer => web.current?.injectJavaScript(answer),
      }),
    }
  }, [config, origin, queries])
  const tenant = state.status === 'signed-in' ? state.session.tenant?.id : undefined

  const restart = () => {
    canGoBack.current = false
    setShown('loading')
    setAttempt(n => n + 1)
  }

  useFocusEffect(
    useCallback(() => {
      focused.current = true
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!canGoBack.current) return false
        web.current?.goBack()
        return true
      })
      return () => {
        focused.current = false
        sub.remove()
      }
    }, [])
  )

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    receive(nativeEvent.data, nativeEvent.url)
  }

  const onNavigation = ({ url, canGoBack: back }: WebViewNavigation) => {
    canGoBack.current = back
    if (isOwnPage(url, origin)) {
      const { pathname } = new URL(url)
      // The page lost its session, or somebody without an organisation may just have got one.
      if (pathname === '/login' || !tenant) refresh()
    } else if (/^https?:/.test(url)) {
      // Android lets a load through when the app is slow to answer `onShouldStartLoadWithRequest`.
      openLink(url, config)
      restart()
    }
  }

  return (
    <View
      ref={frame}
      style={{
        flex: 1,
        paddingTop: tab ? insets.top : 0,
        paddingBottom: covered,
        backgroundColor: colors.background,
      }}
    >
      <WebView<object>
        key={`${tenant}:${attempt}`}
        ref={web}
        style={{ backgroundColor: colors.background }}
        source={{ uri: origin + safePath(path) }}
        // Every link is decided below: the library's own list matches prefixes, and opens the rest itself.
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={request => {
          if (request.isTopFrame === false || request.url.startsWith('about:')) return true
          if (isOwnPage(request.url, origin)) return true
          openLink(request.url, config)
          return false
        }}
        // iOS keeps web cookies apart from the app's, where the session is.
        sharedCookiesEnabled
        setSupportMultipleWindows={false}
        applicationNameForUserAgent={`${SHELL_AGENT}/${BRIDGE_VERSION}`}
        allowsBackForwardNavigationGestures
        // An iPhone's tab bar floats over the page: this lets the end of the page scroll clear of it.
        contentInsetAdjustmentBehavior={tab ? 'always' : 'never'}
        // Android may run the first one in the page being left, so the second makes sure of it before
        // the page is shown.
        injectedJavaScriptBeforeContentLoaded={script}
        injectedJavaScript={script}
        onMessage={onMessage}
        onNavigationStateChange={onNavigation}
        onLoad={() => setShown(now => (now === 'loading' ? 'page' : now))}
        onError={event => {
          event.preventDefault()
          setShown('unreachable')
        }}
        onHttpError={({ nativeEvent }) => {
          if (nativeEvent.statusCode >= 500) setShown('server-error')
        }}
        onRenderProcessGone={restart}
        onContentProcessDidTerminate={restart}
        webviewDebuggingEnabled={__DEV__}
      />
      {shown === 'page' ? null : (
        <View style={StyleSheet.absoluteFill}>
          {shown === 'loading' ? (
            <Loading />
          ) : (
            <Message
              title={
                shown === 'unreachable' ? `Could not reach ${name}` : `${name} is not answering`
              }
              body={
                shown === 'unreachable'
                  ? 'Check your connection, then try again.'
                  : 'This is a problem on the server. Try again in a moment.'
              }
            >
              <Button label="Try again" onPress={restart} />
            </Message>
          )}
        </View>
      )}
    </View>
  )
}
