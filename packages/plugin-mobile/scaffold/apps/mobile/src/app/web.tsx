import { WebScreen } from '@rocketflare/plugin-mobile/native'
import { useLocalSearchParams } from 'expo-router'

/** Any web page, opened over the tabs: `openWeb('/documents')`. */
export default function Web() {
  const { path } = useLocalSearchParams<{ path: string }>()
  return <WebScreen path={path} />
}
