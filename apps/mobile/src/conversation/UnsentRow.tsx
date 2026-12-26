/** A message still on its way, or one that did not get there and waits for a tap. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import { plainText } from '@rocketflare/shared/messages/format'
import { memo } from 'react'
import { Text, View } from 'react-native'
import { Progress, UnsentFiles } from '../files/UnsentFiles'
import { SymbolView } from '../symbol'
import { AboutLine } from './AboutLine'
import { copy } from './clipboard'
import { MessageText } from './MessageText'
import { useGone } from './OutboxProvider'
import { canRetry, type Unsent } from './outbox'
import { RowFrame } from './RowFrame'
import { SmallButton } from './SmallButton'
import { say } from './say'

export interface UnsentActs {
  onRetry: (clientId: string) => void
  /** Stops its files on their way. */
  onStop: (clientId: string) => void
  onForget: (clientIds: ReadonlySet<string>) => void
}

export const UnsentRow = memo(function UnsentRow({
  unsent,
  author,
  grouped,
  isMember,
  onRetry,
  onStop,
  onForget,
}: UnsentActs & {
  unsent: Unsent
  author: { id: string; name: string | null; avatarUrl: string | null }
  grouped: boolean
  isMember: boolean
}) {
  const c = useColors()
  const { body, mentions, about, files, failed, reason, createdAt, clientId } = unsent
  const text = plainText(body, mentions)
  const what = text || files.map(file => file.name).join(', ')
  const said = `${what.slice(0, 200)} (${failed ? 'not sent' : 'sending'})`
  const gone = useGone(clientId)
  const askFirst = () =>
    say('Delete this message?', 'It was not sent, and is only on this phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => onForget(new Set([clientId])) },
    ])
  return (
    <RowFrame author={author} at={createdAt} grouped={grouped}>
      {about ? <AboutLine about={about} /> : null}
      {body ? (
        <MessageText
          body={body}
          mentions={mentions}
          color={failed ? c.text : c.muted}
          said={said}
          before={failed ? 'Not sent: ' : 'Sending: '}
        />
      ) : (
        <Text accessibilityLabel={said} style={{ height: 1, opacity: 0 }} />
      )}
      {files.length > 0 ? <UnsentFiles files={files} failed={failed} /> : null}
      {gone !== undefined && !failed ? (
        <View style={{ maxWidth: 360, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Progress gone={gone} />
          <SmallButton
            quiet
            label="Cancel"
            said="Cancel sending the files"
            onPress={() => onStop(clientId)}
          />
        </View>
      ) : null}
      {failed ? (
        <View style={{ gap: 4, paddingVertical: 4 }}>
          <View
            accessible
            accessibilityLiveRegion="polite"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <SymbolView
              name={{ android: 'error', ios: 'exclamationmark.circle' }}
              size={18}
              tintColor={c.danger}
            />
            <Text style={{ flex: 1, fontSize: 15, color: c.danger }}>
              {reason ? `Not sent. ${reason}` : 'Not sent'}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {canRetry(unsent, isMember) ? (
              <SmallButton
                label="Try again"
                said={`Try again to send: ${what.slice(0, 60)}`}
                onPress={() => onRetry(clientId)}
              />
            ) : !text ? null : (
              <SmallButton label="Copy text" onPress={() => copy(text)} />
            )}
            <SmallButton
              quiet
              label="Delete"
              said={`Delete, not sent: ${what.slice(0, 60)}`}
              onPress={askFirst}
            />
          </View>
        </View>
      ) : null}
    </RowFrame>
  )
})
