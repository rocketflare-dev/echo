/** The few pieces the native screens share. */
import { createContext, type ReactNode, useContext } from 'react'
import {
  ActivityIndicator,
  Image,
  type ImageSourcePropType,
  Pressable,
  type StyleProp,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native'
import type { MobileColors } from './config'

const Colors = createContext<MobileColors | null>(null)

/** `MobileRoot` gives the app's. Only a screen outside it needs one of its own. */
export const ColorsProvider = Colors.Provider

export function useColors(): MobileColors {
  const colors = useContext(Colors)
  if (!colors) throw new Error('This belongs inside <MobileRoot>')
  return colors
}

export function Button({
  label,
  onPress,
  quiet,
  busy,
  disabled,
  style,
}: {
  label: string
  onPress: () => void
  quiet?: boolean
  busy?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const c = useColors()
  const off = busy || disabled
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      android_ripple={{ color: '#00000022' }}
      style={[
        {
          minHeight: 52,
          paddingHorizontal: 20,
          borderRadius: 26,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: quiet ? c.surface : c.brand,
          opacity: off ? 0.5 : 1,
        },
        style,
      ]}
    >
      <Text style={{ fontSize: 16, fontWeight: '600', color: quiet ? c.text : c.onBrand }}>
        {label}
      </Text>
    </Pressable>
  )
}

export function TextButton({
  label,
  onPress,
  disabled,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={12}
      onPress={onPress}
      style={{ minHeight: 32, justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}
    >
      <Text style={{ fontSize: 16, fontWeight: '600', color: c.brand }}>{label}</Text>
    </Pressable>
  )
}

export function Loading({ style }: { style?: StyleProp<ViewStyle> }) {
  const c = useColors()
  return (
    <ActivityIndicator
      accessibilityLabel="Loading"
      color={c.brand}
      style={[{ flex: 1, backgroundColor: c.background }, style]}
    />
  )
}

/** A whole screen, or a whole list, with something to say instead of its content. */
export function Message({
  logo,
  title,
  body,
  style,
  children,
}: {
  logo?: ImageSourcePropType
  title: string
  body?: string
  style?: StyleProp<ViewStyle>
  children?: ReactNode
}) {
  const c = useColors()
  return (
    <View
      style={[
        {
          flex: 1,
          justifyContent: 'center',
          padding: 32,
          gap: 12,
          backgroundColor: c.background,
        },
        style,
      ]}
    >
      {logo ? (
        <Image
          source={logo}
          accessible={false}
          style={{ width: 88, height: 88, borderRadius: 20, alignSelf: 'center', marginBottom: 8 }}
        />
      ) : null}
      <Text
        accessibilityRole="header"
        style={{ fontSize: 22, fontWeight: '600', textAlign: 'center', color: c.text }}
      >
        {title}
      </Text>
      {body ? (
        <Text style={{ fontSize: 16, lineHeight: 24, textAlign: 'center', color: c.muted }}>
          {body}
        </Text>
      ) : null}
      {children ? <View style={{ gap: 12, paddingTop: 12 }}>{children}</View> : null}
    </View>
  )
}

export function ScreenHeader({ title, children }: { title: string; children?: ReactNode }) {
  const c = useColors()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 14,
        backgroundColor: c.background,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ flex: 1, fontSize: 24, fontWeight: '600', color: c.text }}
      >
        {title}
      </Text>
      {children}
    </View>
  )
}

/** Why nothing can be sent, and how old what is shown is. */
export function OfflineNote({ savedAt, cannot }: { savedAt?: Date | null; cannot: string }) {
  const c = useColors()
  const when = savedAt?.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ marginHorizontal: 20, padding: 14, borderRadius: 14, backgroundColor: c.surface }}
    >
      <Text style={{ fontSize: 15, lineHeight: 21, color: c.text }}>
        {when ? `You are offline. Saved ${when}.` : 'You are offline.'} {cannot}
      </Text>
    </View>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  const c = useColors()
  return (
    <Text accessibilityLiveRegion="polite" style={{ fontSize: 15, color: c.danger }}>
      {children}
    </Text>
  )
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  const c = useColors()
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 15, fontWeight: '600', color: c.text }}>{label}</Text>
      {hint ? <Text style={{ fontSize: 14, color: c.muted }}>{hint}</Text> : null}
      {children}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  )
}

export function Input({ style, multiline, ...props }: TextInputProps) {
  const c = useColors()
  return (
    <TextInput
      multiline={multiline}
      placeholderTextColor={c.muted}
      cursorColor={c.brand}
      selectionHandleColor={c.brand}
      textAlignVertical={multiline ? 'top' : 'center'}
      {...props}
      style={[
        {
          minHeight: multiline ? 96 : 48,
          paddingHorizontal: 14,
          paddingVertical: 12,
          borderWidth: 1,
          borderColor: c.line,
          borderRadius: 14,
          backgroundColor: c.surface,
          fontSize: 16,
          color: c.text,
        },
        style,
      ]}
    />
  )
}
