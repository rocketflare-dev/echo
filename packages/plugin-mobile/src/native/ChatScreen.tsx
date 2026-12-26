import { CHAT_APPROVAL_CARD, MAX_MESSAGE_LENGTH } from '@rocketflare/kit-contracts/ai/chat'
import {
  createConversationRoute,
  getConversationRoute,
  sendMessageRoute,
} from '@rocketflare/kit-contracts/routes/chat'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as Haptics from 'expo-haptics'
import { Stack } from 'expo-router'
import { memo, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CHATS_KEY } from './ConversationsScreen'
import { applyEvent, type ChatTurn, NEW_TURN } from './chat-turn'
import { messageOf } from './errors'
import { Markdown } from './Markdown'
import { openWeb } from './navigation'
import { requestPath } from './request-path'
import { chatName, draftName, wordsOf } from './saved/keep'
import { loadSaved } from './saved/load'
import { useDraft } from './saved/use-draft'
import { useMobile } from './session'
import {
  Button,
  ErrorText,
  Input,
  Loading,
  Message,
  OfflineNote,
  TextButton,
  useColors,
} from './ui'
import { useCovered } from './use-covered'

/** How often a reply being written is drawn. */
const DRAW_MS = 60

interface Said {
  id: string
  mine: boolean
  text: string
  /** The assistant asked to run something: the web chat holds the card that answers. */
  asks?: boolean
}

export function ChatScreen({ conversationId }: { conversationId: string }) {
  const { api, offline, saved, confirm } = useMobile()
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { frame, covered } = useCovered()
  const queries = useQueryClient()
  const [id, setId] = useState(conversationId === 'new' ? null : conversationId)
  const [draft, setDraft] = useState('')
  const [sent, setSent] = useState<string | null>(null)
  const [turn, setTurn] = useState<ChatTurn | null>(null)
  // The server saves no stopped reply, so it stays here, until the next message or this screen closes.
  const [stopped, setStopped] = useState('')
  const [error, setError] = useState('')
  const running = useRef<AbortController | null>(null)
  const busy = turn !== null

  const thread = useQuery({
    queryKey: [...CHATS_KEY, 'one', id],
    enabled: id !== null,
    queryFn: () =>
      loadSaved({
        saved,
        confirm,
        name: chatName(id as string),
        schema: getConversationRoute.response,
        ask: () => api.call(getConversationRoute, { params: { id: id as string } }),
        keep: wordsOf,
      }),
  })

  useEffect(() => () => running.current?.abort(), [])

  // What was sent stays a draft until the server has it.
  useDraft(saved, draftName(id), draft || (turn?.accepted ? '' : (sent ?? '')), found =>
    setDraft(typed => typed || found)
  )

  const send = async () => {
    const content = draft.trim()
    if (!content || busy || offline) return
    const controller = new AbortController()
    running.current = controller
    let now = NEW_TURN
    let drawing: ReturnType<typeof setTimeout> | null = null
    Haptics.selectionAsync()
    setDraft('')
    setError('')
    setStopped('')
    setSent(content)
    setTurn(now)
    let into = id
    try {
      if (!into) {
        into = (await api.call(createConversationRoute, { body: {} })).id
        saved?.remove(draftName(null))
        setId(into)
      }
      await api.stream(requestPath(sendMessageRoute, { id: into }), {
        body: { content },
        signal: controller.signal,
        onData: data => {
          now = applyEvent(now, data)
          drawing ??= setTimeout(() => {
            drawing = null
            setTurn(now)
          }, DRAW_MS)
        },
      })
      if (now.error) setError(now.error)
      else if (!now.finished) setError('The reply was cut off. Ask again to carry on.')
    } catch (problem) {
      if (!controller.signal.aborted) {
        setError(messageOf(problem))
        // Never saved, so nothing is lost by offering it again.
        if (!now.accepted) setDraft(typed => typed || content)
      }
    } finally {
      if (drawing) clearTimeout(drawing)
      if (running.current === controller) running.current = null
      setTurn(finishing => finishing && { ...now, doing: null })
      // The saved thread takes over from what was streamed, in one step.
      await queries.invalidateQueries({ queryKey: CHATS_KEY })
      if (controller.signal.aborted) setStopped(now.text)
      setSent(null)
      setTurn(null)
    }
  }

  const said: Said[] = (thread.data?.data.messages ?? [])
    .filter(m => m.role === 'user' || m.role === 'assistant')
    .map(m => ({
      id: m.id,
      mine: m.role === 'user',
      text: m.content,
      asks: m.toolCalls?.some(t =>
        t.cards?.some(card => card.name.endsWith(`.${CHAT_APPROVAL_CARD}`))
      ),
    }))
  if (sent !== null) said.push({ id: 'sent', mine: true, text: sent })
  const unsaved = turn?.text || stopped
  if (unsaved) said.push({ id: 'reply', mine: false, text: unsaved })

  return (
    <View ref={frame} style={{ flex: 1, paddingBottom: covered, backgroundColor: c.background }}>
      <Stack.Screen options={{ title: thread.data?.data.title ?? 'New chat' }} />
      {id !== null && thread.isPending && !busy ? (
        <Loading />
      ) : thread.isError && !thread.data && !busy ? (
        <Message
          title={offline ? 'This chat is not saved' : 'This chat did not load'}
          body={
            offline
              ? 'Only chats you opened before are on the phone. Connect to read this one.'
              : messageOf(thread.error)
          }
        >
          <Button label="Try again" onPress={() => thread.refetch()} />
        </Message>
      ) : (
        <FlatList
          inverted={said.length > 0}
          keyboardShouldPersistTaps="handled"
          data={[...said].reverse()}
          keyExtractor={m => m.id}
          contentContainerStyle={{ flexGrow: 1, padding: 16, gap: 14 }}
          ListEmptyComponent={
            <Message title="What do you need?" body="Answers use the documents you can open." />
          }
          ListHeaderComponent={
            turn?.doing ? (
              <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 6 }}>
                <ActivityIndicator color={c.brand} />
                <Text accessibilityLiveRegion="polite" style={{ fontSize: 15, color: c.muted }}>
                  {turn.doing}
                </Text>
              </View>
            ) : undefined
          }
          renderItem={({ item }) => (
            <Bubble item={item} onAsk={() => id && openWeb(`/chat/${encodeURIComponent(id)}`)} />
          )}
        />
      )}
      <View
        style={{
          gap: 8,
          paddingHorizontal: 12,
          paddingTop: 8,
          paddingBottom: covered ? 8 : insets.bottom + 8,
        }}
      >
        {offline ? (
          <OfflineNote
            savedAt={thread.data?.savedAt}
            cannot="What you write is kept. Send it when you are connected."
          />
        ) : null}
        {error && !offline ? <ErrorText>{error}</ErrorText> : null}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <Input
            accessibilityLabel="Message"
            multiline
            value={draft}
            onChangeText={setDraft}
            maxLength={MAX_MESSAGE_LENGTH}
            placeholder="Ask anything"
            style={{ flex: 1, minHeight: 48, maxHeight: 140, borderRadius: 24 }}
          />
          <Round
            label={busy ? 'Stop' : 'Send'}
            glyph={busy ? '■' : '↑'}
            disabled={!busy && (offline || !draft.trim())}
            onPress={busy ? () => running.current?.abort() : send}
          />
        </View>
      </View>
    </View>
  )
}

const Bubble = memo(
  function Bubble({ item, onAsk }: { item: Said; onAsk: () => void }) {
    const c = useColors()
    if (!item.mine) {
      return (
        <View style={{ gap: 10 }}>
          {item.text ? <Markdown text={item.text} /> : null}
          {item.asks ? <TextButton label="Review what it wants to do" onPress={onAsk} /> : null}
        </View>
      )
    }
    return (
      <View
        style={{
          alignSelf: 'flex-end',
          maxWidth: '86%',
          paddingHorizontal: 16,
          paddingVertical: 10,
          borderRadius: 20,
          backgroundColor: c.brand,
        }}
      >
        <Text selectable style={{ fontSize: 16, lineHeight: 23, color: c.onBrand }}>
          {item.text}
        </Text>
      </View>
    )
  },
  (a, b) => a.item.id === b.item.id && a.item.text === b.item.text && a.item.asks === b.item.asks
)

function Round({
  label,
  glyph,
  disabled,
  onPress,
}: {
  label: string
  glyph: string
  disabled: boolean
  onPress: () => void
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: '#ffffff55' }}
      style={{
        width: 48,
        height: 48,
        borderRadius: 24,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: c.brand,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Text style={{ fontSize: 20, color: c.onBrand }}>{glyph}</Text>
    </Pressable>
  )
}
