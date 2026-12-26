import { MobileRoot } from '@rocketflare/plugin-mobile/native'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { mobile } from '../../mobile.config'

const { background, text } = mobile.colors

/** A link that starts the app opens its page over the tabs, so Back has somewhere to go. */
export const unstable_settings = { anchor: '(tabs)' }

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <MobileRoot config={mobile} logo={require('../../assets/icon.png')}>
        <Stack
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
          <Stack.Screen name="approval/[run]" options={{ title: 'Request' }} />
          <Stack.Screen name="conversation/[id]" options={{ title: '' }} />
          <Stack.Screen name="web" options={{ title: '' }} />
        </Stack>
      </MobileRoot>
    </>
  )
}
