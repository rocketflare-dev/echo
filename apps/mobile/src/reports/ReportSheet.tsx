/** Reporting one message, or one answer of Echo's. It says who will see it. */
import {
  Button,
  ErrorText,
  Field,
  Input,
  messageOf,
  useColors,
  useCovered,
  useMobile,
  useMutation,
} from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import {
  type CreateReport,
  REPORT_NOTE_MAX,
  REPORT_REASON_LABELS,
  type ReportReason,
  reasonsFor,
} from '@rocketflare/shared/reports/index'
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Sheet, SheetTitle } from '../conversation/Sheet'
import { routes } from '../server/routes'
import { Tick } from '../Tick'
import { REPORTED, reportTitle, whoSees } from './words'

export function ReportSheet({ message, onClose }: { message: Message; onClose: () => void }) {
  const c = useColors()
  const { api } = useMobile()
  const { frame, covered } = useCovered()
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [note, setNote] = useState('')
  const { channelId, id: messageId } = message
  const send = useMutation({
    mutationFn: (reason: ReportReason) => {
      const body: CreateReport = {
        kind: 'message',
        channelId,
        messageId,
        reason,
        note: note.trim(),
      }
      return api.ask(routes.report, { body })
    },
  })
  const problem = send.error ? `Not reported. ${messageOf(send.error)}` : ''
  const text = { fontSize: 16, lineHeight: 23, color: c.text }
  if (send.isSuccess)
    return (
      <Sheet onClose={onClose}>
        <View style={{ gap: 16, paddingHorizontal: 20, paddingBottom: 8 }}>
          <Text accessibilityLiveRegion="polite" style={text}>
            {REPORTED}
          </Text>
          <Button label="Done" onPress={onClose} />
        </View>
      </Sheet>
    )
  return (
    <Sheet tall onClose={onClose}>
      <SheetTitle title={reportTitle(message)} />
      <View ref={frame} style={{ flex: 1 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 16, padding: 20, paddingBottom: covered + 20 }}
        >
          <View accessibilityRole="radiogroup">
            <Text style={{ fontSize: 15, fontWeight: '600', color: c.text }}>What is wrong?</Text>
            {reasonsFor(message.echo !== null).map(one => (
              <Tick
                key={one}
                role="radio"
                label={REPORT_REASON_LABELS[one]}
                checked={reason === one}
                onPress={() => setReason(one)}
              />
            ))}
          </View>
          <Field label="Anything to add? (optional)">
            <Input
              multiline
              accessibilityLabel="Anything to add? Optional"
              maxLength={REPORT_NOTE_MAX}
              value={note}
              onChangeText={setNote}
            />
          </Field>
          <Text style={{ ...text, color: c.muted }}>{whoSees(message)}</Text>
          {problem ? <ErrorText>{problem}</ErrorText> : null}
          <Button
            label="Report"
            busy={send.isPending}
            disabled={!reason}
            onPress={() => reason && send.mutate(reason)}
          />
          <Button quiet label="Cancel" onPress={onClose} />
        </ScrollView>
      </View>
    </Sheet>
  )
}
