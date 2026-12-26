/** One question an agent is waiting on, answered here. A kind this build does not know opens the web page. */
import type {
  AgentInterruptSpec,
  AgentRunInterrupt,
  FormField,
} from '@rocketflare/kit-contracts/ai/interrupts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { useState } from 'react'
import { Platform, Pressable, ScrollView, Switch, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  type AskDraft,
  buildAnswer,
  declineAnswer,
  describeInput,
  emptyDraft,
  readAsk,
} from './asks'
import { ApiError, messageOf } from './errors'
import { INBOX_KEY } from './inbox'
import { openWeb } from './navigation'
import { useMobile } from './session'
import {
  Button,
  ErrorText,
  Field,
  Input,
  Loading,
  Message,
  OfflineNote,
  TextButton,
  useColors,
} from './ui'
import { useCovered } from './use-covered'
import { WebScreen } from './WebScreen'

/** With a minus sign and a decimal point on both. */
const NUMBER_KEYS = Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric'

const runPage = (runId: string) => `/agents/runs/${encodeURIComponent(runId)}`

export function ApprovalScreen({ runId, interruptId }: { runId: string; interruptId: string }) {
  const { api, offline } = useMobile()
  const run = useQuery({
    queryKey: ['mobile', 'run', runId],
    queryFn: () => api.request(`/api/agents/runs/${encodeURIComponent(runId)}`),
  })
  if (run.isPending) return <Loading />
  if (run.isError && !run.data) {
    return (
      <Message
        title={offline ? 'You are offline' : 'This request did not load'}
        body={
          offline
            ? 'Requests are not saved on the phone. Connect to read and answer this one.'
            : messageOf(run.error)
        }
      >
        <Button label="Try again" onPress={() => run.refetch()} />
      </Message>
    )
  }
  const found = readAsk(run.data, interruptId)
  if (found.state === 'unknown') return <WebScreen path={runPage(runId)} />
  if (found.state === 'gone') return <Message title="This request is no longer here" />
  return <Ask key={found.ask.id} ask={found.ask} />
}

const LABELS = {
  approval: { yes: 'Approve', no: 'Reject' },
  choice: { yes: 'Send', no: 'Skip' },
  input: { yes: 'Send', no: 'Skip' },
  form: { yes: 'Send', no: 'Skip' },
}

const ENDED = {
  resolved: 'This was answered.',
  cancelled: 'This was declined.',
  expired: 'This expired before anyone answered.',
}

function Ask({ ask }: { ask: AgentRunInterrupt }) {
  const { api, offline } = useMobile()
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { frame, covered } = useCovered()
  const queries = useQueryClient()
  const [draft, setDraft] = useState(() => emptyDraft(ask.spec))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const { spec } = ask
  const change = (part: Partial<AskDraft>) => setDraft(now => ({ ...now, ...part }))

  const answer = useMutation({
    mutationFn: async (yes: boolean) => {
      const built = yes
        ? buildAnswer(spec, draft)
        : ({ ok: true, body: declineAnswer(draft) } as const)
      setErrors(built.ok ? {} : built.errors)
      if (!built.ok) return false
      await api.request(`/api/agents/runs/${ask.runId}/interrupts/${encodeURIComponent(ask.id)}`, {
        method: 'POST',
        body: built.body,
      })
      return true
    },
    onSuccess: (sent, yes) => {
      if (!sent) return
      const { Success, Warning } = Haptics.NotificationFeedbackType
      Haptics.notificationAsync(yes ? Success : Warning)
      queries.invalidateQueries({ queryKey: INBOX_KEY })
      queries.removeQueries({ queryKey: ['mobile', 'run', ask.runId] })
      if (router.canGoBack()) router.back()
      else router.replace('/')
    },
    onError: error => {
      // Somebody else answered first: read what became of it.
      if (error instanceof ApiError && error.status === 409) {
        queries.invalidateQueries({ queryKey: ['mobile', 'run', ask.runId] })
      }
    },
  })

  const pending = ask.status === 'pending'
  const tool = spec.kind === 'approval' ? spec.tool : undefined
  const custom = spec.kind === 'approval' ? spec : undefined
  return (
    <View ref={frame} style={{ flex: 1, paddingBottom: covered, backgroundColor: c.background }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 20, gap: 20 }}
      >
        {spec.title ? (
          <Text
            accessibilityRole="header"
            style={{ fontSize: 24, lineHeight: 31, fontWeight: '600', color: c.text }}
          >
            {spec.title}
          </Text>
        ) : null}
        {/* As written, like the web page: a formatted link could hide where it goes. */}
        <Text selectable style={{ fontSize: 16, lineHeight: 24, color: c.text }}>
          {spec.message}
        </Text>
        {tool ? (
          <View style={{ gap: 14, padding: 16, borderRadius: 16, backgroundColor: c.surface }}>
            {[{ label: 'Action', value: tool.name }, ...describeInput(tool.input)].map(
              ({ label, value }) => (
                <View key={label} style={{ gap: 2 }}>
                  <Text style={{ fontSize: 14, color: c.muted }}>{label}</Text>
                  <Text selectable style={{ fontSize: 16, lineHeight: 23, color: c.text }}>
                    {value}
                  </Text>
                </View>
              )
            )}
          </View>
        ) : null}
        {pending ? (
          <>
            <Question spec={spec} draft={draft} change={change} errors={errors} />
            <Field label="Note (optional)" error={errors.note}>
              <Input
                accessibilityLabel="Note"
                multiline
                value={draft.note}
                onChangeText={note => change({ note })}
              />
            </Field>
            {ask.expiresAt ? (
              <Text style={{ fontSize: 14, color: c.muted }}>
                Expires {ask.expiresAt.toLocaleString()}
              </Text>
            ) : null}
          </>
        ) : (
          <Text style={{ fontSize: 16, color: c.muted }}>
            {ENDED[ask.status as keyof typeof ENDED]}
          </Text>
        )}
        <View style={{ alignItems: 'flex-start' }}>
          <TextButton
            label={pending && tool?.allowEdits ? 'Change it before approving' : 'See the whole run'}
            onPress={() => openWeb(runPage(ask.runId))}
          />
        </View>
      </ScrollView>
      {pending ? (
        <View
          style={{
            gap: 12,
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: covered ? 12 : insets.bottom + 12,
            borderTopWidth: 1,
            borderColor: c.line,
          }}
        >
          {offline ? (
            <OfflineNote cannot="You can answer when you are connected." />
          ) : answer.isError ? (
            <ErrorText>{messageOf(answer.error)}</ErrorText>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Button
              quiet
              style={{ flex: 1 }}
              disabled={offline}
              busy={answer.isPending}
              label={custom?.rejectLabel ?? LABELS[spec.kind].no}
              onPress={() => answer.mutate(false)}
            />
            <Button
              style={{ flex: 1 }}
              disabled={offline}
              busy={answer.isPending}
              label={custom?.confirmLabel ?? LABELS[spec.kind].yes}
              onPress={() => answer.mutate(true)}
            />
          </View>
        </View>
      ) : null}
    </View>
  )
}

interface QuestionProps {
  spec: AgentInterruptSpec
  draft: AskDraft
  change: (part: Partial<AskDraft>) => void
  errors: Record<string, string>
}

function Question({ spec, draft, change, errors }: QuestionProps) {
  switch (spec.kind) {
    case 'approval':
      return null
    case 'choice': {
      const writing = spec.allowOther && draft.choice === null
      return (
        <View style={{ gap: 12 }}>
          <Options
            options={spec.options}
            value={draft.choice}
            onChange={choice => change({ choice })}
          />
          {spec.allowOther ? (
            <Field label="Something else">
              <Input
                accessibilityLabel="Something else"
                value={writing ? draft.other : ''}
                onChangeText={other => change({ other, choice: null })}
              />
            </Field>
          ) : null}
          {errors.value ? <ErrorText>{errors.value}</ErrorText> : null}
        </View>
      )
    }
    case 'input':
      return (
        <Field label="Your answer" error={errors.text}>
          <Input
            accessibilityLabel="Your answer"
            multiline={spec.multiline}
            maxLength={spec.maxLength}
            placeholder={spec.placeholder}
            value={draft.text}
            onChangeText={text => change({ text })}
          />
        </Field>
      )
    case 'form':
      return (
        <View style={{ gap: 20 }}>
          {spec.fields.map(field => (
            <FormRow
              key={field.name}
              field={field}
              value={draft.values[field.name]}
              error={errors[field.name]}
              onChange={value => change({ values: { ...draft.values, [field.name]: value } })}
            />
          ))}
        </View>
      )
  }
}

function FormRow({
  field,
  value,
  error,
  onChange,
}: {
  field: FormField
  value: string | boolean | undefined
  error?: string
  onChange: (value: string | boolean) => void
}) {
  const c = useColors()
  const label =
    field.required || field.type === 'boolean' ? field.label : `${field.label} (optional)`
  if (field.type === 'boolean') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View style={{ flex: 1 }}>
          <Field label={label} hint={field.description} error={error}>
            {null}
          </Field>
        </View>
        <Switch
          accessibilityLabel={field.label}
          value={value === true}
          onValueChange={onChange}
          trackColor={{ true: c.brand, false: c.line }}
          thumbColor={c.surface}
        />
      </View>
    )
  }
  const text = typeof value === 'string' ? value : ''
  return (
    <Field label={label} hint={field.description} error={error}>
      {field.type === 'select' ? (
        <Options
          options={field.options ?? []}
          value={text || null}
          // A second tap takes an optional choice back.
          onChange={next => onChange(next === text && !field.required ? '' : next)}
        />
      ) : (
        <Input
          accessibilityLabel={field.label}
          multiline={field.type === 'textarea'}
          keyboardType={field.type === 'number' ? NUMBER_KEYS : 'default'}
          maxLength={field.maxLength}
          placeholder={field.placeholder}
          value={text}
          onChangeText={onChange}
        />
      )}
    </Field>
  )
}

function Options({
  options,
  value,
  onChange,
}: {
  options: readonly { value: string; label: string; description?: string }[]
  value: string | null
  onChange: (value: string) => void
}) {
  const c = useColors()
  return (
    <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
      {options.map(option => {
        const chosen = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: chosen }}
            onPress={() => onChange(option.value)}
            android_ripple={{ color: '#00000014' }}
            style={{
              flexDirection: 'row',
              gap: 12,
              minHeight: 48,
              padding: 14,
              borderWidth: 1,
              borderRadius: 14,
              overflow: 'hidden',
              borderColor: chosen ? c.brand : c.line,
              backgroundColor: c.surface,
            }}
          >
            <View
              style={{
                width: 20,
                height: 20,
                marginTop: 1,
                borderRadius: 10,
                borderWidth: chosen ? 6 : 2,
                borderColor: chosen ? c.brand : c.muted,
              }}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 16, lineHeight: 22, color: c.text }}>{option.label}</Text>
              {option.description ? (
                <Text style={{ fontSize: 14, lineHeight: 20, color: c.muted }}>
                  {option.description}
                </Text>
              ) : null}
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}
