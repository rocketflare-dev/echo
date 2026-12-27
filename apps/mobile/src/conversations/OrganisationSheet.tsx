/** Which organisation to be in, for someone in several. Choosing one starts the screens afresh in it. */
import {
  ErrorText,
  messageOf,
  OfflineNote,
  useColors,
  useMutation,
  useSession,
} from '@rocketflare/plugin-mobile/native'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { Sheet, SheetTitle } from '../conversation/Sheet'
import { SymbolView } from '../symbol'

export function OrganisationSheet({ onClose }: { onClose: () => void }) {
  const c = useColors()
  const { height } = useWindowDimensions()
  const { tenant, tenants, offline, selectTenant } = useSession()
  const change = useMutation({ mutationFn: selectTenant, onSuccess: onClose })
  return (
    <Sheet onClose={onClose}>
      <SheetTitle title="Switch organisation" />
      {offline ? (
        <View style={{ paddingHorizontal: 20 }}>
          <OfflineNote cannot="You can switch when you are connected." />
        </View>
      ) : null}
      {change.error ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
          <ErrorText>{messageOf(change.error)}</ErrorText>
        </View>
      ) : null}
      <ScrollView style={{ marginTop: 8, maxHeight: height * 0.6 }}>
        {tenants.map(t => {
          const here = t.id === tenant?.id
          const disabled = change.isPending || (offline && !here)
          return (
            <Pressable
              key={t.id}
              accessibilityRole="button"
              accessibilityState={{ selected: here, disabled }}
              disabled={disabled}
              onPress={() => (here ? onClose() : change.mutate(t.id))}
              android_ripple={{ color: '#00000014' }}
              style={{
                minHeight: 56,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 20,
                opacity: offline && !here ? 0.4 : 1,
              }}
            >
              <Text
                numberOfLines={2}
                style={{ flex: 1, fontSize: 17, fontWeight: here ? '700' : '400', color: c.text }}
              >
                {t.name}
              </Text>
              {here ? (
                <SymbolView
                  name={{ android: 'check', ios: 'checkmark' }}
                  size={22}
                  tintColor={c.brand}
                />
              ) : change.isPending && change.variables === t.id ? (
                <ActivityIndicator color={c.brand} />
              ) : null}
            </Pressable>
          )
        })}
      </ScrollView>
    </Sheet>
  )
}
