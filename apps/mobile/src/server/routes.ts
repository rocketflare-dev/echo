/**
 * Every route of the server's that this app's own screens call. They are recorded (`../../contract.ts`),
 * so a change to the server that an installed app would not survive fails the gate. An address is made
 * nowhere else: a test looks for one. Pure.
 */

import {
  type AnyRouteContract,
  defineRoute,
  type PathParams,
  pathOf,
  type QueryValue,
  type RouteMethod,
  type RouteQuery,
} from '@rocketflare/kit-contracts/routes/contract'
import { confirmUploadRoute, createUploadRoute } from '@rocketflare/kit-contracts/routes/uploads'
import { createUploadRequestSchema } from '@rocketflare/kit-contracts/uploads'
import {
  phonePushSchema,
  registerPhoneSchema,
  removePhoneSchema,
  testPhoneSchema,
} from '@rocketflare/shared/android-push/index'
import { blocksSchema } from '@rocketflare/shared/blocking/index'
import {
  addChannelMembersSchema,
  channelListResponseSchema,
  channelMembersResponseSchema,
  channelSchema,
  peopleQuerySchema,
  peopleResponseSchema,
} from '@rocketflare/shared/channels/index'
import { customEmojiListSchema } from '@rocketflare/shared/custom-emoji/index'
import {
  accountDeletionSchema,
  deleteAccountSchema,
} from '@rocketflare/shared/delete-account/index'
import { answerAskSchema } from '@rocketflare/shared/echo-tools/index'
import {
  MESSAGE_FILE_TARGET,
  messageFileFieldsSchema,
  messageFileSchema,
} from '@rocketflare/shared/files/index'
import {
  gantryAnswerSchema,
  gantryDoneSchema,
  gantryLinkSchema,
  gantryLinksRequestSchema,
  gantryLinksSchema,
  gantryNoteSchema,
  gantryStatusSchema,
  gantryUpgradeSchema,
} from '@rocketflare/shared/gantry/index'
import {
  editMessageSchema,
  markReadSchema,
  messageChangesQuerySchema,
  messageChangesSchema,
  messagePageQuerySchema,
  messagePageSchema,
  messageSchema,
  sendMessageSchema,
  sentMessageSchema,
} from '@rocketflare/shared/messages/index'
import { agreementSchema, agreeSchema, policiesSchema } from '@rocketflare/shared/policies/index'
import { presenceSchema } from '@rocketflare/shared/presence/index'
import {
  reactionPeopleResponseSchema,
  setReactionSchema,
} from '@rocketflare/shared/reactions/index'
import { createReportSchema, reportReceiptSchema } from '@rocketflare/shared/reports/index'
import { phoneSearchQuerySchema, phoneSearchResultSchema } from '@rocketflare/shared/search/phone'
import { threadPageSchema } from '@rocketflare/shared/threads/index'
import { typingSchema } from '@rocketflare/shared/typing/index'
import { z } from 'zod'

const MESSAGING = '/api/messaging'
const GANTRY = '/api/gantry'
const CHANNEL = `${MESSAGING}/channels/:id` as const
const MESSAGE = `${CHANNEL}/messages/:messageId` as const

export const routes = {
  channels: defineRoute({
    id: 'channels',
    method: 'GET',
    path: `${MESSAGING}/channels`,
    response: channelListResponseSchema,
  }),
  channel: defineRoute({ id: 'channel', method: 'GET', path: CHANNEL, response: channelSchema }),
  join: defineRoute({
    id: 'channel.join',
    method: 'POST',
    path: `${CHANNEL}/join`,
    response: channelSchema,
  }),
  echo: defineRoute({
    id: 'echo',
    method: 'POST',
    path: `${MESSAGING}/direct-messages/echo`,
    response: channelSchema,
    status: [200, 201],
  }),
  members: defineRoute({
    id: 'channel.members',
    method: 'GET',
    path: `${CHANNEL}/members`,
    response: channelMembersResponseSchema,
  }),
  addMembers: defineRoute({
    id: 'channel.members.add',
    method: 'POST',
    path: `${CHANNEL}/members`,
    body: addChannelMembersSchema,
    response: channelMembersResponseSchema,
  }),
  people: defineRoute({
    id: 'people',
    method: 'GET',
    path: `${MESSAGING}/people`,
    query: peopleQuerySchema,
    response: peopleResponseSchema,
  }),
  messages: defineRoute({
    id: 'messages',
    method: 'GET',
    path: `${CHANNEL}/messages`,
    query: messagePageQuerySchema,
    response: messagePageSchema,
  }),
  thread: defineRoute({
    id: 'thread',
    method: 'GET',
    path: `${MESSAGE}/thread`,
    query: messagePageQuerySchema,
    response: threadPageSchema,
  }),
  changes: defineRoute({
    id: 'changes',
    method: 'GET',
    path: `${CHANNEL}/changes`,
    query: messageChangesQuerySchema,
    response: messageChangesSchema,
  }),
  send: defineRoute({
    id: 'message.send',
    method: 'POST',
    path: `${CHANNEL}/messages`,
    body: sendMessageSchema,
    response: sentMessageSchema,
    status: [200, 201],
  }),
  edit: defineRoute({
    id: 'message.edit',
    method: 'PATCH',
    path: MESSAGE,
    body: editMessageSchema,
    response: sentMessageSchema,
  }),
  answerAsk: defineRoute({
    id: 'message.answer-ask',
    method: 'POST',
    path: `${MESSAGE}/answer`,
    body: answerAskSchema,
    response: messageSchema,
  }),
  stopEcho: defineRoute({
    id: 'message.stop-echo',
    method: 'POST',
    path: `${MESSAGE}/stop`,
    response: messageSchema,
  }),
  remove: defineRoute({
    id: 'message.delete',
    method: 'DELETE',
    path: MESSAGE,
    response: messageSchema,
  }),
  react: defineRoute({
    id: 'reaction.set',
    method: 'PUT',
    path: `${MESSAGE}/reactions`,
    body: setReactionSchema,
    response: messageSchema,
  }),
  whoReacted: defineRoute({
    id: 'reaction.people',
    method: 'GET',
    path: `${MESSAGE}/reactions`,
    response: reactionPeopleResponseSchema,
  }),
  emoji: defineRoute({
    id: 'emoji',
    method: 'GET',
    path: `${MESSAGING}/emoji`,
    response: customEmojiListSchema,
  }),
  /** Bytes. */
  emojiPicture: defineRoute({
    id: 'emoji.picture',
    method: 'GET',
    path: `${MESSAGING}/emoji/:id/picture`,
    response: null,
  }),
  readChannel: defineRoute({
    id: 'channel.read',
    method: 'POST',
    path: `${CHANNEL}/read`,
    body: markReadSchema,
    response: null,
    status: [204],
  }),
  readThread: defineRoute({
    id: 'thread.read',
    method: 'POST',
    path: `${MESSAGE}/thread/read`,
    body: markReadSchema,
    response: null,
    status: [204],
  }),
  typing: defineRoute({
    id: 'typing',
    method: 'POST',
    path: `${CHANNEL}/typing`,
    body: typingSchema,
    response: null,
    status: [204],
  }),
  presence: defineRoute({
    id: 'presence',
    method: 'GET',
    path: `${MESSAGING}/presence`,
    response: presenceSchema,
  }),
  sayActive: defineRoute({
    id: 'presence.active',
    method: 'POST',
    path: `${MESSAGING}/presence/active`,
    response: null,
    status: [204],
  }),
  /** Signed out too. */
  policies: defineRoute({
    id: 'policies',
    method: 'GET',
    path: '/api/policies',
    response: policiesSchema,
  }),
  agreement: defineRoute({
    id: 'agreement',
    method: 'GET',
    path: `${MESSAGING}/agreement`,
    response: agreementSchema,
  }),
  agree: defineRoute({
    id: 'agreement.agree',
    method: 'PUT',
    path: `${MESSAGING}/agreement`,
    body: agreeSchema,
    response: agreementSchema,
  }),
  report: defineRoute({
    id: 'report.create',
    method: 'POST',
    path: `${MESSAGING}/reports`,
    body: createReportSchema,
    response: reportReceiptSchema,
    status: [200, 201],
  }),
  blocks: defineRoute({
    id: 'blocks',
    method: 'GET',
    path: `${MESSAGING}/blocks`,
    response: blocksSchema,
  }),
  block: defineRoute({
    id: 'block.set',
    method: 'PUT',
    path: `${MESSAGING}/blocks/:userId`,
    response: null,
    status: [204],
  }),
  unblock: defineRoute({
    id: 'block.delete',
    method: 'DELETE',
    path: `${MESSAGING}/blocks/:userId`,
    response: null,
    status: [204],
  }),
  phonePush: defineRoute({
    id: 'push',
    method: 'GET',
    path: `${MESSAGING}/notifications/phones`,
    response: phonePushSchema,
  }),
  registerPush: defineRoute({
    id: 'push.register',
    method: 'POST',
    path: `${MESSAGING}/notifications/phones`,
    body: registerPhoneSchema,
    response: null,
    status: [204],
  }),
  removePush: defineRoute({
    id: 'push.remove',
    method: 'POST',
    path: `${MESSAGING}/notifications/phones/remove`,
    body: removePhoneSchema,
    response: null,
    status: [204],
  }),
  testPush: defineRoute({
    id: 'push.test',
    method: 'POST',
    path: `${MESSAGING}/notifications/phones/test`,
    body: testPhoneSchema,
    response: null,
    status: [202],
  }),
  /** What deleting the account would do. */
  deletion: defineRoute({
    id: 'account.deletion',
    method: 'GET',
    path: '/api/me/deletion',
    response: accountDeletionSchema,
  }),
  deleteAccount: defineRoute({
    id: 'account.delete',
    method: 'DELETE',
    path: '/api/me',
    body: deleteAccountSchema,
    response: null,
    status: [202],
  }),
  search: defineRoute({
    id: 'search',
    method: 'GET',
    path: '/api/global-search',
    query: phoneSearchQuerySchema,
    response: phoneSearchResultSchema,
  }),
  /** Gantry, from Echo 0.37.0 on: `docs/app/gantry.md`. */
  gantry: defineRoute({
    id: 'gantry',
    method: 'GET',
    path: `${GANTRY}/me`,
    response: gantryStatusSchema,
  }),
  gantryLinks: defineRoute({
    id: 'gantry.links',
    method: 'POST',
    path: `${GANTRY}/links`,
    body: gantryLinksRequestSchema,
    response: gantryLinksSchema,
  }),
  gantryAnswer: defineRoute({
    id: 'gantry.answer',
    method: 'POST',
    path: `${GANTRY}/answer`,
    body: gantryAnswerSchema,
    response: gantryDoneSchema,
  }),
  gantryNote: defineRoute({
    id: 'gantry.note',
    method: 'POST',
    path: `${GANTRY}/note`,
    body: gantryNoteSchema,
    response: gantryDoneSchema,
  }),
  gantryEnd: defineRoute({
    id: 'gantry.end',
    method: 'POST',
    path: `${GANTRY}/end`,
    body: gantryLinkSchema,
    response: gantryDoneSchema,
  }),
  gantryAgain: defineRoute({
    id: 'gantry.again',
    method: 'POST',
    path: `${GANTRY}/again`,
    body: gantryLinkSchema,
    response: gantryDoneSchema,
  }),
  gantryWork: defineRoute({
    id: 'gantry.work',
    method: 'POST',
    path: `${GANTRY}/work`,
    body: gantryLinkSchema,
    response: gantryDoneSchema,
  }),
  gantryTriage: defineRoute({
    id: 'gantry.triage',
    method: 'POST',
    path: `${GANTRY}/triage`,
    body: gantryLinkSchema,
    response: gantryDoneSchema,
  }),
  gantryUpgrade: defineRoute({
    id: 'gantry.upgrade',
    method: 'POST',
    path: `${GANTRY}/upgrade`,
    body: gantryUpgradeSchema,
    response: gantryDoneSchema,
  }),
  /** The kit's, with what it takes and answers for a message's file. The ticket says where the bytes go. */
  upload: defineRoute({
    ...createUploadRoute,
    body: createUploadRequestSchema.extend({
      target: z.literal(MESSAGE_FILE_TARGET),
      fields: messageFileFieldsSchema,
    }),
    stream: undefined,
    redirect: undefined,
  }),
  confirmUpload: defineRoute({
    ...confirmUploadRoute,
    response: messageFileSchema,
    stream: undefined,
    redirect: undefined,
  }),
  /** Bytes. `fileUrl` and `shownUrl` of the shared contracts make these two. */
  file: defineRoute({ id: 'file', method: 'GET', path: '/api/files/:id', response: null }),
  thumbnail: defineRoute({
    id: 'file.thumbnail',
    method: 'GET',
    path: `${MESSAGING}/files/:id/thumbnail`,
    response: null,
  }),
}

declare const made: unique symbol
/** A path of the server's, with its method. Only `to` makes one. */
export type Address<M extends RouteMethod = RouteMethod> = string & { readonly [made]: M }

/** Where a request goes. What is `undefined` in the query is left out. */
export function to<C extends AnyRouteContract>(
  route: C,
  params?: PathParams<C['path']>,
  query?: RouteQuery<C>
): Address<C['method']> {
  const search = Object.entries((query ?? {}) as Record<string, QueryValue>)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([name, value]) => `${name}=${encodeURIComponent(String(value))}`)
    .join('&')
  const path = (pathOf as (route: AnyRouteContract, params: object) => string)(route, params ?? {})
  return `${path}${search && `?${search}`}` as Address<C['method']>
}

const THUMBNAIL = new RegExp(`^${routes.thumbnail.path.replace(':id', '([^/?]+)')}$`)

/** For a server from before small copies of pictures: the picture itself. `null`: it is not a small copy. */
export function originalOf(path: string): string | null {
  const id = THUMBNAIL.exec(path)?.[1]
  return id ? to(routes.file, { id }) : null
}
