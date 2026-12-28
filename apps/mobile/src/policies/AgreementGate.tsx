/**
 * Covers the app until the person has agreed to the terms and, apart, to their words being sent to the AI
 * company. A request that fails covers nothing: `./agreement`.
 */
import {
  Button,
  ErrorText,
  messageOf,
  useColors,
  useMobile,
  useMutation,
  useQuery,
  useQueryClient,
  useSession,
} from '@rocketflare/plugin-mobile/native'
import type { Agree } from '@rocketflare/shared/policies/index'
import { type ReactNode, useEffect, useState } from 'react'
import { BackHandler, Keyboard, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { agreementReader, type ReadAgreement } from '../server/read'
import { routes } from '../server/routes'
import { Tick } from '../Tick'
import { LINK } from '../theme'
import { aiWords, askedOf, isAsked } from './agreement'
import { LinkText } from './LinkText'
import { linksOf } from './links'

const KEY = ['agreement'] as const

export function AgreementGate({ children }: { children: ReactNode }) {
  const { api, offline } = useMobile()
  const { data, refetch } = useQuery({
    queryKey: KEY,
    queryFn: async () => agreementReader.parse(await api.ask(routes.agreement)),
    retry: false,
  })
  const [passed, setPassed] = useState<string | null>(null)
  const asked = isAsked(data, { offline, passed })
  return (
    <>
      <View
        style={{ flex: 1 }}
        // Not only drawn over, for whatever reads the screen.
        importantForAccessibility={asked ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={asked}
      >
        {children}
      </View>
      {asked ? (
        <Asked
          agreement={data}
          again={async () => (await refetch()).data}
          onPass={() => setPassed(askedOf(data))}
        />
      ) : null}
    </>
  )
}

function Asked({
  agreement,
  again,
  onPass,
}: {
  agreement: ReadAgreement
  /** Asks the server once more what there is to agree to. */
  again: () => Promise<ReadAgreement | undefined>
  /** Lets them in for now. */
  onPass: () => void
}) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const queries = useQueryClient()
  const { api } = useMobile()
  const { signOut } = useSession()
  const [terms, setTerms] = useState(false)
  const [ai, setAi] = useState(false)
  const [changed, setChanged] = useState(false)
  const leave = useMutation({ mutationFn: signOut })
  const agree = useMutation({
    mutationFn: async () => {
      const { termsVersion, aiCompany } = agreement
      const body: Agree = { termsVersion, aiCompany, terms: true, ai: true }
      return agreementReader.parse(await api.ask(routes.agree, { body }))
    },
    onSuccess: next => {
      queries.setQueryData(KEY, next)
      // They have agreed, whatever it says.
      onPass()
    },
    onError: async error => {
      const isOther = (error as { code?: string }).code === 'agreement_changed'
      const next = isOther ? await again() : undefined
      // What they ticked could not be taken, and that is not theirs to wait for.
      if (!next || askedOf(next) === askedOf(agreement)) return onPass()
      setTerms(false)
      setAi(false)
      setChanged(true)
    },
  })

  useEffect(() => {
    Keyboard.dismiss()
    // Back would otherwise move the screens under this.
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp()
      return true
    })
    return () => back.remove()
  }, [])

  const text = { fontSize: 16, lineHeight: 23, color: c.text }
  return (
    <View
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, { backgroundColor: c.background }]}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          gap: 16,
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 24,
          paddingLeft: insets.left + 24,
          paddingRight: insets.right + 24,
        }}
      >
        <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '600', color: c.text }}>
          {agreement.agreedBefore ? 'Our terms have changed' : 'Before you start'}
        </Text>
        <Text style={{ ...text, color: c.muted }}>
          Tick both boxes to use Echo in this workspace.
        </Text>
        {changed ? (
          <Text accessibilityLiveRegion="polite" style={text}>
            What you are asked to agree to has changed. Read it and tick the boxes again.
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 24 }}>
          {linksOf(agreement.policies).map(link => (
            <LinkText key={link.label} {...link} colour={LINK} />
          ))}
        </View>
        <Tick
          label="I agree to the terms of service"
          checked={terms}
          onPress={() => setTerms(!terms)}
        />
        <Tick label={aiWords(agreement.aiCompany)} checked={ai} onPress={() => setAi(!ai)} />
        <Button
          label="Continue"
          busy={agree.isPending}
          disabled={!terms || !ai || leave.isPending}
          onPress={() => agree.mutate()}
        />
        <Button quiet label="Sign out" busy={leave.isPending} onPress={() => leave.mutate()} />
        {leave.error ? <ErrorText>{messageOf(leave.error)}</ErrorText> : null}
      </ScrollView>
    </View>
  )
}
