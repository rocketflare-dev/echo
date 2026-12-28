/** Under the Sign in button. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import { View } from 'react-native'
import { LinkText } from './LinkText'
import { usePolicyLinks } from './usePolicyLinks'

export function SignInPolicies() {
  const c = useColors()
  const links = usePolicyLinks()
  if (links.length === 0) return null
  return (
    <View
      style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 24 }}
    >
      {links.map(link => (
        <LinkText key={link.label} {...link} colour={c.muted} />
      ))}
    </View>
  )
}
