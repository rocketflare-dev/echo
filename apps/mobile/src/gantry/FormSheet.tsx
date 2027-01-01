/** Answers in the reader's own words. What was written stays until Gantry has taken it. */
import {
  Button,
  ErrorText,
  Field,
  Input,
  useColors,
  useCovered,
} from '@rocketflare/plugin-mobile/native'
import { GANTRY_WORDS_MAX, type GantryQuestion } from '@rocketflare/shared/gantry/index'
import {
  answersOf,
  type GantryForm,
  type Given,
  inOwnWords,
  NO_ANSWER,
  NO_WORDS,
  NOT_GIVEN,
} from '@rocketflare/shared/gantry/offer'
import { plainWords } from '@rocketflare/shared/gantry/words'
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Sheet } from '../conversation/Sheet'
import { Tick } from '../Tick'
import type { Press } from './Thing'

export function FormSheet({
  form,
  busy,
  problem,
  press,
  onClose,
}: {
  form: GantryForm
  busy: boolean
  problem?: string
  press: Press
  onClose: () => void
}) {
  const { frame, covered } = useCovered()
  const [words, setWords] = useState('')
  const [given, setGiven] = useState<Record<string, Given>>({})
  const [checked, setChecked] = useState(false)
  const [sent, setSent] = useState(false)
  const answers = form.kind === 'answers' ? answersOf(form.questions, given) : []
  const ready = form.kind === 'answers' ? answers.every(one => one.text) : words.trim() !== ''

  const send = () => {
    setChecked(true)
    if (!ready) return
    setSent(true)
    press(form.kind === 'answers' ? form.act(answers) : form.act(words.trim()), form.done, onClose)
  }
  return (
    <Sheet tall onClose={onClose}>
      <View ref={frame} style={{ flex: 1 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 20, padding: 20, paddingBottom: covered + 20 }}
        >
          {form.kind === 'answers' ? (
            form.questions.map((question, i) => (
              <Question
                key={question.id}
                question={question}
                given={given[question.id] ?? NOT_GIVEN}
                missing={checked && !answers[i]?.text}
                onChange={next => setGiven(now => ({ ...now, [question.id]: next }))}
              />
            ))
          ) : (
            <Field label={form.label} error={checked && !ready ? NO_WORDS : undefined}>
              <Input
                multiline
                autoFocus
                accessibilityLabel={form.label}
                maxLength={GANTRY_WORDS_MAX}
                value={words}
                onChangeText={setWords}
              />
            </Field>
          )}
          {sent && problem ? <ErrorText>{problem}</ErrorText> : null}
          <Button label={form.send} busy={busy} onPress={send} />
          <Button quiet label="Cancel" onPress={onClose} />
        </ScrollView>
      </View>
    </Sheet>
  )
}

function Question({
  question: { text: asked, options, recommended, reason },
  given,
  missing,
  onChange,
}: {
  question: GantryQuestion
  given: Given
  missing: boolean
  onChange: (given: Given) => void
}) {
  const c = useColors()
  const text = plainWords(asked)
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 16, lineHeight: 23, fontWeight: '600', color: c.text }}>{text}</Text>
      {options.length ? (
        <View accessibilityRole="radiogroup">
          {options.map((option, place) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the options never move, and two may read the same
            <View key={place}>
              <Tick
                role="radio"
                label={`${option}${option === recommended ? ' (recommended)' : ''}`}
                checked={given.option === place}
                onPress={() => onChange({ ...given, option: place })}
              />
              {reason && option === recommended ? (
                <Text style={{ paddingLeft: 36, fontSize: 14, lineHeight: 20, color: c.muted }}>
                  {reason}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      <Input
        multiline
        accessibilityLabel={`Your own answer to: ${text}`}
        placeholder={options.length ? 'Or in your own words' : undefined}
        maxLength={GANTRY_WORDS_MAX}
        value={given.own}
        onChangeText={own => onChange(inOwnWords(own))}
      />
      {missing ? <ErrorText>{NO_ANSWER}</ErrorText> : null}
    </View>
  )
}
