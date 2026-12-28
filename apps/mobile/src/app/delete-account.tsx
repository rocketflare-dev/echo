/** Deleting one's own account: what goes with it is said first, and nothing happens until DELETE is typed. */
import {
  Button,
  ErrorText,
  Field,
  Input,
  Loading,
  Message,
  messageOf,
  openWeb,
  useColors,
  useCovered,
  useMobile,
  useMutation,
  useQuery,
  useSession,
} from '@rocketflare/plugin-mobile/native'
import { DELETE_ACCOUNT_WORD, type DeleteAccount } from '@rocketflare/shared/delete-account/index'
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { deleteThenLeave, isConfirmed, refusalWords } from '../account/deletion'
import { deletionReader, type ReadDeletion } from '../server/read'
import { routes } from '../server/routes'
import { Tick } from '../Tick'

export default function DeleteMyAccount() {
  const insets = useSafeAreaInsets()
  const c = useColors()
  const { api, refresh } = useMobile()
  const { tenant, signOut } = useSession()
  const { frame, covered } = useCovered()
  const [typed, setTyped] = useState('')
  const [deleteMessages, setDeleteMessages] = useState(false)
  const plan = useQuery({
    queryKey: ['account-deletion'],
    queryFn: async () => deletionReader.parse(await api.ask(routes.deletion)),
    // Who else is in a workspace changes.
    staleTime: 0,
    gcTime: 0,
  })
  const remove = useMutation({
    mutationFn: () => {
      const body: DeleteAccount = { confirm: DELETE_ACCOUNT_WORD, deleteMessages }
      return deleteThenLeave({
        remove: () => api.ask(routes.deleteAccount, { body }),
        signOut,
        refresh,
      })
    },
    // Refused since this was opened: what the server says now is shown.
    onError: error => {
      if ([403, 409].includes((error as { status?: number }).status ?? 0)) void plan.refetch()
    },
  })
  // Once accepted, this screen is on its way out.
  const busy = remove.isPending || remove.isSuccess

  if (plan.isPending) return <Loading />
  if (!plan.data)
    return (
      <Message title="Your account could not be checked" body={messageOf(plan.error)}>
        <Button label="Try again" onPress={() => void plan.refetch()} />
      </Message>
    )
  const refused = refusalWords(plan.data)
  const { handOver } = plan.data
  return (
    <View ref={frame} style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          gap: 16,
          paddingTop: 20,
          paddingLeft: insets.left + 20,
          paddingRight: insets.right + 20,
          paddingBottom: (covered || insets.bottom) + 24,
        }}
      >
        {refused ? (
          <>
            <Words text={refused} />
            <Names items={handOver} />
            {handOver.some(({ id }) => id === tenant?.id) ? (
              <Button
                label="Choose another owner"
                onPress={() => openWeb('/settings?tab=people')}
              />
            ) : null}
            <Button quiet label="Check again" onPress={() => void plan.refetch()} />
          </>
        ) : (
          <>
            <Consequences plan={plan.data} />
            <Tick
              label="Also delete my messages and files"
              checked={deleteMessages}
              disabled={busy}
              onPress={() => setDeleteMessages(!deleteMessages)}
            />
            <Field label={`Type ${DELETE_ACCOUNT_WORD} to confirm`}>
              <Input
                accessibilityLabel={`Type ${DELETE_ACCOUNT_WORD} to confirm`}
                value={typed}
                onChangeText={setTyped}
                editable={!busy}
                autoCapitalize="characters"
                autoCorrect={false}
                autoComplete="off"
              />
            </Field>
            {remove.error ? <ErrorText>{messageOf(remove.error)}</ErrorText> : null}
            <Button
              label="Delete my account"
              busy={busy}
              disabled={!isConfirmed(typed)}
              style={{ backgroundColor: c.danger }}
              onPress={() => remove.mutate()}
            />
          </>
        )}
      </ScrollView>
    </View>
  )
}

function Consequences({ plan: { alone, leaves } }: { plan: ReadDeletion }) {
  return (
    <>
      {alone.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Words
            strong
            text="These workspaces will be deleted entirely, with every message and file in them, because you are the only person in them:"
          />
          <Names items={alone} />
        </View>
      ) : null}
      {leaves.length > 0 ? (
        <View style={{ gap: 6 }}>
          <Words text="You will leave:" />
          <Names items={leaves} />
        </View>
      ) : null}
      <Words text="Your name, address, photo, settings, connections, devices and your own conversation with Echo are deleted. What you wrote to others stays, with no name, unless you tick the box below." />
      <Words strong text="This happens at once and cannot be undone." />
    </>
  )
}

function Words({ strong, text }: { strong?: boolean; text: string }) {
  const c = useColors()
  return (
    <Text
      style={{ fontSize: 16, lineHeight: 23, fontWeight: strong ? '600' : '400', color: c.text }}
    >
      {text}
    </Text>
  )
}

const Names = ({ items }: { items: ReadDeletion['leaves'] }) =>
  items.map(({ id, name }) => <Words key={id} text={`• ${name}`} />)
