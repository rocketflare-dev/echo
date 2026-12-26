import { MobileRoot } from '@rocketflare/plugin-mobile/native'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { type ComponentProps, useEffect } from 'react'
import { mobile } from '../../mobile.config'
import { OutboxProvider } from '../conversation/OutboxProvider'
import { ReactionsProvider } from '../conversation/ReactionsProvider'
import { clearPicked } from '../files/device'
import { FilesProvider } from '../files/FilesProvider'
import { withFreshTop } from '../fresh-on-top'

const { background, text } = mobile.colors

type StackRouter = NonNullable<ComponentProps<typeof Stack>['UNSTABLE_router']>
const freshOnTop: StackRouter = original => ({
  getStateForAction(state, action, options) {
    const result = original.getStateForAction(state, action, options)
    return typeof result === 'object' && result ? withFreshTop(state, result) : result
  },
})

/** A link that starts the app opens its page over the tabs, so Back has somewhere to go. */
export const unstable_settings = { anchor: '(tabs)' }

export default function RootLayout() {
  // The app was closed with one of the phone's pickers open.
  useEffect(clearPicked, [])
  return (
    <>
      <StatusBar style="dark" />
      <MobileRoot config={mobile} logo={require('../../assets/icon.png')}>
        <FilesProvider>
          <OutboxProvider>
            <ReactionsProvider>
              <Stack
                UNSTABLE_router={freshOnTop}
                screenOptions={{
                  headerStyle: { backgroundColor: background },
                  headerShadowVisible: false,
                  headerTintColor: text,
                  // Without it an iPhone names the page behind, which is the tabs' folder.
                  headerBackButtonDisplayMode: 'minimal',
                  contentStyle: { backgroundColor: background },
                }}
              >
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                {/* One screen for each conversation: a link to one already open goes back to it. */}
                <Stack.Screen
                  name="conversation/[id]"
                  dangerouslySingular
                  options={{ title: ' ' }}
                />
                <Stack.Screen
                  name="conversation/[id]/thread/[thread]"
                  dangerouslySingular
                  options={{ title: 'Thread' }}
                />
                <Stack.Screen name="approval/[run]" options={{ title: 'Request' }} />
                <Stack.Screen name="web" options={{ title: '' }} />
              </Stack>
            </ReactionsProvider>
          </OutboxProvider>
        </FilesProvider>
      </MobileRoot>
    </>
  )
}
