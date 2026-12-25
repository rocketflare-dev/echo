/**
 * Ask Echo, at `/chat` and `/chat/:conversationId`: the kit's chat page in Echo's words. A rail of MY
 * questions (new, delete, paginated; on a phone it sits under the welcome, and an open thread fills the
 * screen) and the thread. With no thread open, example questions; a picked one starts a thread and is
 * handed over to it (`useHandOverMessage`). A link in an answer to a message (`/channels/…`) opens in
 * the app (`Markdown`). The day's limit (429 `ai_budget_exceeded`) and a missing model stay on the page,
 * and a question the server refused stays in the box. Lazy in App.tsx: the markdown renderer is here.
 */
import {
  ArrowLeftIcon,
  ClockIcon,
  PaperAirplaneIcon,
  PlusIcon,
  SparklesIcon,
  StopIcon,
  TrashIcon,
} from '@heroicons/react/24/outline'
import type { KitNoticeCode } from '@rocketflare/kit-contracts/ai/agui'
import { type Conversation, unitChatCardsFromToolCalls } from '@rocketflare/kit-contracts/ai/chat'
import { documentCardsFromToolCalls } from '@rocketflare/kit-contracts/ai/embeddings'
import { entityCardsFromToolCalls } from '@rocketflare/kit-contracts/ai/knowledge-facts'
import { ApiError } from '@rocketflare/kit-ui/api/api-client'
import { ChatBubble } from '@rocketflare/kit-ui/components/chat/ChatBubble'
import { FeedbackThumbs } from '@rocketflare/kit-ui/components/chat/FeedbackThumbs'
import {
  ConfirmModal,
  EmptyState,
  PaginationControls,
  SkeletonRows,
  useToastStore,
} from '@rocketflare/kit-ui/components/shared'
import { timeAgo } from '@rocketflare/kit-ui/display/format'
import { useChatReadiness } from '@rocketflare/kit-ui/hooks/useAiConfig'
import {
  useConversation,
  useConversations,
  useCreateConversation,
  useDeleteConversation,
  useSendMessage,
} from '@rocketflare/kit-ui/hooks/useChat'
import { useMyFeedback } from '@rocketflare/kit-ui/hooks/useFeedback'
import { useFollowLog } from '@rocketflare/kit-ui/hooks/useFollowLog'
import { chatHandOverState, useHandOverMessage } from '@rocketflare/kit-ui/hooks/useHandOver'
import { useNavGuard } from '@rocketflare/kit-ui/hooks/useNavGuard'
import { usePermissions } from '@rocketflare/kit-ui/hooks/usePermissions'
import { KNOWLEDGE_FACTS_GUARD } from '@rocketflare/kit-ui/navigation/feature-guards'
import { isAiNotConfigured } from '@rocketflare/kit-ui/streams/aguiStream'
import { type FormEvent, type KeyboardEvent, useCallback, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import NotFound from '@/ui/pages/NotFound'
import { type Limit, limitOf } from './limit'

const EXAMPLE_QUESTIONS = [
  'What did we decide about the release date?',
  'Who is looking after the new starters this month?',
  'What has been said about the website this week?',
] as const

/** One quiet sentence per `kit.notice` code — not an error, but worth knowing. */
const NOTICE_TEXT: Record<KitNoticeCode, string> = {
  workers_ai_no_token_streaming:
    'This provider cannot stream token by token while tools are in use, so the reply arrives in bursts.',
  history_summarised:
    'This conversation is long, so the earlier part is included as a summary rather than in full.',
  history_truncated:
    'This conversation is long, so the earlier part was left out of this reply; it is being summarised for the next one.',
}

export default function ChatPage() {
  const { conversationId } = useParams<{ conversationId: string }>()
  const navigate = useNavigate()
  const { can } = usePermissions()
  const canConfigure = can('manage', 'AiConfig')

  const [page, setPage] = useState(1)
  const list = useConversations({ page })
  const readiness = useChatReadiness()
  const create = useCreateConversation()
  const remove = useDeleteConversation()
  const thread = useConversation(conversationId)
  const {
    sendAsync,
    continueAfter,
    stop,
    turn,
    isStreaming,
    error: sendError,
  } = useSendMessage(conversationId)
  const [deleting, setDeleting] = useState<Conversation | null>(null)
  const notConfigured =
    readiness.data?.ready === false ||
    isAiNotConfigured(create.error) ||
    isAiNotConfigured(sendError)

  const startConversation = (question?: string) =>
    create.mutate(
      {},
      {
        onSuccess: created =>
          navigate(`/chat/${created.id}`, {
            state: question ? chatHandOverState(question) : undefined,
          }),
      }
    )

  // The words in the box belong to one thread. A refused question is put back there.
  const [draft, setDraft] = useState({ id: conversationId, text: '' })
  const text = draft.id === conversationId ? draft.text : ''
  const ask = useCallback(
    (question: string) => {
      setDraft({ id: conversationId, text: '' })
      sendAsync(question).catch((error: unknown) => {
        setDraft({ id: conversationId, text: question })
        // The page says why and keeps saying it, so the kit's toast of the same refusal goes.
        if (!limitOf(error)) return
        const { toasts, removeToast } = useToastStore.getState()
        for (const toast of toasts)
          if (toast.message === (error as Error).message) removeToast(toast.id)
      })
    },
    [conversationId, sendAsync]
  )
  // An example picked before the thread existed is sent once it has loaded.
  useHandOverMessage(
    conversationId,
    Boolean(thread.data) && !isStreaming && readiness.data?.ready !== false,
    ask
  )

  // Kept until the next question is accepted: `sendError` outlives a change of thread.
  const limit = limitOf(sendError) ?? limitOf(turn.error)

  const conversations = list.data?.items ?? []

  // Turned off while this page was open: the route guard only knows the session it was given.
  if (list.error instanceof ApiError && list.error.code === 'domain_unavailable') {
    return <NotFound />
  }

  return (
    // Fills what the shell leaves: the dynamic viewport (a phone's toolbars come and go) less the
    // 3.5rem header and `main`'s own padding, 1rem a side below `md` and 2rem from it.
    <div className="flex flex-col md:flex-row gap-4 h-[calc(100dvh-5.5rem)] md:h-[calc(100dvh-7.5rem)] min-h-[480px]">
      <aside
        aria-label="Your questions"
        // On a phone, under the welcome; an open thread has the screen to itself.
        className={`surface-panel p-0 shrink-0 flex-col overflow-hidden md:order-first md:flex md:w-64 md:max-h-none ${
          conversationId || conversations.length === 0 ? 'hidden' : 'order-last flex max-h-[35%]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-[color:var(--border-subtle)]">
          <h2 className="text-sm font-semibold">Your questions</h2>
          <button
            type="button"
            className="btn btn-primary btn-xs gap-1 pointer-coarse:min-h-11"
            onClick={() => startConversation()}
            disabled={create.isPending || notConfigured}
          >
            <PlusIcon className="w-3.5 h-3.5" />
            New
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto p-2" aria-label="Past questions">
          {list.isLoading ? (
            <SkeletonRows rows={4} className="p-2" />
          ) : conversations.length === 0 ? (
            <p className="text-xs text-muted p-2">Nothing asked yet.</p>
          ) : (
            <ul className="space-y-0.5">
              {conversations.map(conversation => {
                const active = conversation.id === conversationId
                return (
                  <li key={conversation.id} className="group relative">
                    <Link
                      to={`/chat/${conversation.id}`}
                      data-active={active}
                      aria-current={active ? 'page' : undefined}
                      className="nav-item block px-2.5 py-1.5 pr-10 pointer-coarse:min-h-11"
                    >
                      <span className="block text-sm truncate">{conversation.title}</span>
                      <span className="block text-xs text-muted">
                        {timeAgo(conversation.lastMessageAt ?? conversation.createdAt)}
                      </span>
                    </Link>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs btn-square absolute right-1 top-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100 pointer-coarse:size-11 pointer-coarse:top-0"
                      aria-label={`Delete "${conversation.title}"`}
                      onClick={() => setDeleting(conversation)}
                    >
                      <TrashIcon className="w-3.5 h-3.5" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </nav>
        {list.data && (
          <div className="px-3 pb-2">
            <PaginationControls
              pagination={list.data.pagination}
              onPageChange={setPage}
              isLoading={list.isFetching}
            />
          </div>
        )}
      </aside>

      <section
        aria-label="Ask Echo"
        className="surface-panel p-0 flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
      >
        {!conversationId ? (
          <div className="flex-1 overflow-y-auto flex flex-col p-6">
            <div className="m-auto w-full max-w-md space-y-4">
              <div className="text-center">
                <SparklesIcon className="mx-auto h-8 w-8 text-muted" aria-hidden="true" />
                <h1 className="mt-2 text-lg font-semibold">Ask Echo</h1>
                <p className="mt-1 text-sm text-secondary">
                  Ask about anything said in the channels and direct messages you can read. Answers
                  link to the messages they came from.
                </p>
              </div>
              {limit && <LimitReached limit={limit} />}
              {notConfigured ? (
                <NotConfigured canConfigure={canConfigure} />
              ) : (
                <Examples onPick={startConversation} disabled={create.isPending} />
              )}
            </div>
          </div>
        ) : (
          <>
            <header className="flex items-center gap-2 px-4 py-2.5 border-b border-[color:var(--border-subtle)]">
              <Link
                to="/chat"
                className="btn btn-ghost btn-sm btn-square shrink-0 md:hidden pointer-coarse:size-11"
                aria-label="Back to Ask Echo"
              >
                <ArrowLeftIcon className="h-4 w-4" />
              </Link>
              <h1 className="text-sm font-semibold truncate min-w-0">
                {thread.data?.title ?? 'Ask Echo'}
              </h1>
            </header>
            <Transcript
              conversationId={conversationId}
              loading={thread.isLoading}
              messages={thread.data?.messages}
              turn={turn}
              // An answered approval card: the assistant goes on from the outcome by itself.
              continueAfterApproval={continueAfter}
              onPick={notConfigured ? undefined : ask}
            />
            {limit && (
              <div className="px-4 pt-2">
                <LimitReached limit={limit} />
              </div>
            )}
            {notConfigured ? (
              // The thread stays readable; only the composer gives way to the call to action.
              <div className="border-t border-[color:var(--border-subtle)] px-4 py-3">
                <NotConfigured canConfigure={canConfigure} inline />
              </div>
            ) : (
              <Composer
                key={conversationId}
                disabled={!thread.data || thread.isError}
                streaming={isStreaming}
                draft={text}
                onDraft={value => setDraft({ id: conversationId, text: value })}
                onSend={ask}
                onStop={stop}
              />
            )}
          </>
        )}
      </section>

      <ConfirmModal
        isOpen={deleting !== null}
        title="Delete question"
        message={`Delete "${deleting?.title ?? ''}"? It and its answers are removed for good.`}
        confirmText="Delete"
        confirmButtonClass="btn-error"
        isLoading={remove.isPending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return
          const id = deleting.id
          remove.mutate(id, {
            onSuccess: () => {
              setDeleting(null)
              if (id === conversationId) navigate('/chat')
            },
          })
        }}
      />
    </div>
  )
}

type Turn = ReturnType<typeof useSendMessage>['turn']

function Transcript({
  conversationId,
  loading,
  messages,
  turn,
  continueAfterApproval,
  onPick,
}: {
  conversationId: string
  continueAfterApproval: (approvalId: string) => void
  loading: boolean
  /** Absent while nothing can answer. */
  onPick: ((question: string) => void) | undefined
  messages: NonNullable<ReturnType<typeof useConversation>['data']>['messages'] | undefined
  turn: Turn
}) {
  const count = messages?.length ?? 0
  // One query for the page's answers, not one per bubble.
  const answerIds = (messages ?? []).filter(m => m.role === 'assistant').map(m => m.id)
  const { data: myVotes } = useMyFeedback('message', answerIds)

  // Follow the reply, and anything that grows after it (a card), while the reader is at the end.
  const { logRef, bottomRef } = useFollowLog([
    count,
    turn.text,
    turn.status,
    turn.cards?.length,
    conversationId,
  ])

  // Entity cards link to a page behind the flag: shown only while the reader has it.
  const facts = useNavGuard()(KNOWLEDGE_FACTS_GUARD)
  const showTurn = turn.status !== 'idle'
  return (
    <div
      ref={logRef}
      className="flex-1 overflow-y-auto px-4 py-3 space-y-1"
      role="log"
      aria-live="polite"
      aria-label="Messages"
    >
      {loading ? (
        <SkeletonRows rows={3} />
      ) : count === 0 && !showTurn ? (
        <div className="mx-auto max-w-md space-y-3 py-8">
          <p className="text-sm text-muted text-center">
            Ask about anything said in the channels and direct messages you can read.
          </p>
          {onPick && <Examples onPick={onPick} />}
        </div>
      ) : (
        messages
          ?.filter(m => m.role === 'user' || m.role === 'assistant')
          .map((message, index, shown) => (
            <ChatBubble
              key={message.id}
              speaker={message.role as 'user' | 'assistant'}
              content={message.content}
              time={message.createdAt}
              // Derived, never stored: the same mapper the stream used, over the row's tool calls.
              documents={documentCardsFromToolCalls(message.toolCalls)}
              entities={facts ? entityCardsFromToolCalls(message.toolCalls) : undefined}
              cards={unitChatCardsFromToolCalls(message.toolCalls)}
              // A card that acts (a proposal) is live only on the latest turn: read-only once the
              // person has written again, or while the row is still the optimistic one.
              cardContext={{
                conversationId,
                continueAfterApproval,
                current:
                  !shown.slice(index + 1).some(m => m.role === 'user') &&
                  !message.id.startsWith('optimistic-'),
              }}
              actions={
                message.role === 'assistant' ? (
                  <FeedbackThumbs
                    target="message"
                    targetId={message.id}
                    rating={myVotes?.get(message.id)}
                  />
                ) : undefined
              }
            />
          ))
      )}
      {showTurn && (
        <ChatBubble
          speaker="assistant"
          content={turn.text}
          streaming={turn.status === 'streaming'}
          toolSteps={turn.toolSteps}
          notice={turn.notice ? NOTICE_TEXT[turn.notice] : undefined}
          documents={turn.documents}
          entities={facts ? turn.entities : undefined}
          cards={turn.cards}
          cardContext={{ conversationId, current: true, continueAfterApproval }}
          // The limit has its own notice, in plain words.
          error={limitOf(turn.error) ? undefined : turn.error?.message}
        />
      )}
      <div ref={bottomRef} />
    </div>
  )
}

function Examples({
  onPick,
  disabled,
}: {
  onPick: (question: string) => void
  disabled?: boolean
}) {
  return (
    <ul className="space-y-2" aria-label="Example questions">
      {EXAMPLE_QUESTIONS.map(question => (
        <li key={question}>
          <button
            type="button"
            className="btn btn-outline btn-sm h-auto min-h-9 w-full justify-start py-2 text-left font-normal pointer-coarse:min-h-11"
            disabled={disabled}
            onClick={() => onPick(question)}
          >
            {question}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The day's limit: it stays on the page, unlike a toast. The server's day is UTC. */
function LimitReached({ limit }: { limit: Limit }) {
  return (
    <div
      role="status"
      aria-label="Daily limit"
      className="alert alert-warning items-start text-left"
    >
      <ClockIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-sm font-medium">Ask Echo has reached today's limit</p>
        <p className="text-sm">
          {limit === 'person'
            ? 'You have used your share of the daily AI budget.'
            : 'This workspace has used its daily AI budget.'}{' '}
          Ask Echo can't answer until it starts again at midnight UTC.
        </p>
      </div>
    </div>
  )
}

/**
 * No model to answer with: "Set up AI" for `manage AiConfig` holders, "ask an admin" for everyone
 * else. `inline` is the strip that stands in for the composer under a readable thread.
 */
function NotConfigured({
  canConfigure,
  inline = false,
}: {
  canConfigure: boolean
  inline?: boolean
}) {
  const description = canConfigure
    ? 'Ask Echo has no model to answer with. Add one in Settings, AI.'
    : 'Ask Echo has no model to answer with. Ask an owner or admin to add one in Settings, AI.'
  const action = canConfigure ? (
    <Link to="/settings?tab=ai" className="btn btn-primary btn-sm">
      Set up AI
    </Link>
  ) : undefined
  if (!inline) {
    return (
      <EmptyState
        icon={SparklesIcon}
        message="Ask Echo isn't set up yet"
        description={description}
        action={action}
      />
    )
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <SparklesIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-medium">Ask Echo isn't set up yet</p>
          <p className="text-sm text-secondary">{description}</p>
        </div>
      </div>
      {action}
    </div>
  )
}

function Composer({
  disabled,
  streaming,
  draft,
  onDraft,
  onSend,
  onStop,
}: {
  disabled: boolean
  streaming: boolean
  draft: string
  onDraft: (value: string) => void
  onSend: (content: string) => void
  onStop: () => void
}) {
  const canSend = !disabled && !streaming && draft.trim().length > 0

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (!canSend) return
    onSend(draft.trim())
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  return (
    <form onSubmit={submit} className="px-4 pt-2 pb-3">
      {/* One rounded field: the message grows inside it, and Send or Stop sits at its end. */}
      <div className="flex items-end gap-2 rounded-2xl border border-[color:var(--border-subtle)] bg-[color:var(--surface-raised)] pl-4 pr-2 py-2 focus-within:border-[color:var(--border-strong)]">
        <label htmlFor="chat-composer" className="sr-only">
          Your question
        </label>
        <textarea
          id="chat-composer"
          className="w-full resize-none field-sizing-content min-h-7 max-h-60 bg-transparent py-1.5 text-base leading-7 outline-none placeholder:text-muted"
          rows={1}
          placeholder="Ask a question…"
          value={draft}
          disabled={disabled}
          onChange={e => onDraft(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {streaming ? (
          <button
            type="button"
            className="btn btn-sm btn-circle btn-outline shrink-0 touch-target"
            onClick={onStop}
            aria-label="Stop"
          >
            <StopIcon className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="submit"
            className="btn btn-sm btn-circle btn-primary shrink-0 touch-target"
            disabled={!canSend}
            aria-label="Send"
          >
            <PaperAirplaneIcon className="w-4 h-4" />
          </button>
        )}
      </div>
      <p className="mt-1.5 px-4 text-xs text-muted">
        Enter to send, Shift+Enter for a new line. AI can make mistakes: check what matters.
      </p>
    </form>
  )
}
