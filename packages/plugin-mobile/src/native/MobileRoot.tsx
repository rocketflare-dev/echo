/** Wraps the app's navigation: the update gate, then sign-in, then the app itself. */
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Fragment, type ReactNode, useEffect } from 'react'
import { AppState, type ImageSourcePropType, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { MobileConfig } from './config'
import { ApiError } from './errors'
import { LiveProvider } from './live/live'
import { LockGate, LockProvider } from './lock/lock'
import { SessionProvider, useMobile } from './session'
import { identityOf } from './session-keeper'
import { signInProblem } from './sign-in-words'
import { Button, ColorsProvider, ErrorText, Loading, Message, TextButton } from './ui'
import { UpdateGate, type VersionWords } from './update-gate'
import { WebScreen } from './WebScreen'

const queries = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // An answer from the server, even a refusal, is not worth asking for again.
      retry: (failures, error) => !(error instanceof ApiError) && failures < 2,
    },
  },
})

export function MobileRoot({
  config,
  logo,
  versionWords,
  underSignIn,
  children,
}: {
  config: MobileConfig
  /** Shown on the sign-in screen: `require('…/icon.png')`. */
  logo?: ImageSourcePropType
  /** For an app that is not the project's own: what it says when the versions do not match. */
  versionWords?: VersionWords
  /** Under the Sign in button, before anyone is in: links to the app's policies. */
  underSignIn?: ReactNode
  children: ReactNode
}) {
  useEffect(() => {
    const sub = AppState.addEventListener('change', now =>
      focusManager.setFocused(now === 'active')
    )
    return () => sub.remove()
  }, [])
  return (
    <QueryClientProvider client={queries}>
      <ColorsProvider value={config.colors}>
        <SessionProvider config={config}>
          <LockProvider>
            <UpdateGate words={versionWords}>
              <SignedIn logo={logo} underSignIn={underSignIn}>
                {children}
              </SignedIn>
            </UpdateGate>
          </LockProvider>
        </SessionProvider>
      </ColorsProvider>
    </QueryClientProvider>
  )
}

interface SignInParts {
  logo?: ImageSourcePropType
  underSignIn?: ReactNode
}

function SignedIn({ logo, underSignIn, children }: SignInParts & { children: ReactNode }) {
  const { config, state, refresh, signOut } = useMobile()
  const insets = useSafeAreaInsets()
  switch (state.status) {
    case 'loading':
      return <Loading />
    case 'unreachable':
      return (
        <Message title={`Could not reach ${config.name}`} body={state.message}>
          <Button label="Try again" onPress={refresh} />
        </Message>
      )
    case 'signed-out':
      return <SignIn logo={logo} underSignIn={underSignIn} />
    case 'signed-in':
      // Waiting for approval, choosing an organisation, a suspended one: the web app has those pages.
      // Another person or organisation gets screens of their own, with nothing left in them.
      return (
        <LockGate>
          <Fragment key={identityOf(state.session)}>
            {state.session.tenant ? (
              <LiveProvider>{children}</LiveProvider>
            ) : (
              <>
                <WebScreen tab path="/" />
                <View
                  style={{
                    alignItems: 'center',
                    backgroundColor: config.colors.background,
                    paddingBottom: insets.bottom,
                  }}
                >
                  <TextButton label="Sign out" onPress={() => signOut().catch(() => {})} />
                </View>
              </>
            )}
          </Fragment>
        </LockGate>
      )
  }
}

function SignIn({ logo, underSignIn }: SignInParts) {
  const { config, signIn, signingIn } = useMobile()
  const { busy, problem } = signingIn
  return (
    <Message
      logo={logo}
      title={config.name}
      body="Your browser opens so you can sign in, then brings you back."
    >
      <Button label="Sign in" busy={busy} onPress={signIn} />
      {problem ? <ErrorText>{signInProblem(problem)}</ErrorText> : null}
      {underSignIn}
    </Message>
  )
}
