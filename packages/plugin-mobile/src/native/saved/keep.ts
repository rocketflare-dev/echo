/** What is saved of a chat, and the names records go by. */
import type { ConversationWithMessages } from '@rocketflare/kit-contracts/ai/chat'
import type { RouteResponse } from '@rocketflare/kit-contracts/routes/contract'
import type { listNotificationsRoute } from '@rocketflare/kit-contracts/routes/notifications'
import { ASK_TYPE } from '../inbox'
import { DRAFT } from './store'

export const INBOX_NAME = 'inbox'
export const CHATS_NAME = 'chats'
export const chatName = (id: string) => `chat-${id}`
/** `new` until the conversation exists. */
export const draftName = (id: string | null) => `${DRAFT}-${id ?? 'new'}`

export type Inbox = RouteResponse<typeof listNotificationsRoute>

/** The inbox without what an agent asks: that somebody is needed is kept, not for what. */
export const inboxOf = (inbox: Inbox): Inbox => ({
  ...inbox,
  items: inbox.items.map(item => (item.type === ASK_TYPE ? { ...item, body: null } : item)),
})

const MAX_MESSAGES = 200

/**
 * The end of the conversation, in words only: a tool call may carry what an agent asked to be
 * allowed to do, and requests are never kept on the phone.
 */
export const wordsOf = (chat: ConversationWithMessages): ConversationWithMessages => ({
  ...chat,
  messages: chat.messages
    .filter(m => (m.role === 'user' || m.role === 'assistant') && m.content.trim())
    .slice(-MAX_MESSAGES)
    .map(({ toolCalls: _, ...message }) => message),
})
