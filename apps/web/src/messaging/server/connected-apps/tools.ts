/**
 * What another AI app may do here for a person, over the kit's MCP server (docs/app/mcp.md). Each tool
 * calls the service the page calls, as that person, so it opens nothing they cannot open themselves.
 * MCP alone: Echo has its own search, and the kit's chat is off.
 */
import { defineTool, type Tool, type ToolCtx } from '@rocketflare/kit-sdk/ai'
import { messageKeySchema } from '@rocketflare/shared/apps/index'
import { newCardSchema } from '@rocketflare/shared/cards/index'
import { CHANNEL_NAME_MAX, createChannelSchema } from '@rocketflare/shared/channels/index'
import { channelTitle } from '@rocketflare/shared/channels/names'
import { timeZoneSchema } from '@rocketflare/shared/echo-tools/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import { z } from 'zod'
import { browseChannels, createChannel, joinedChannels } from '../channels/service'
import { mentionsEcho } from '../echo/ask'
import { readMessages, sendMessage } from '../messages/service'
import { readThread } from '../threads/service'
import { askEcho, echoAnswer } from './ask'
import { connectedAppName, keyedClientId, postedCard } from './post'
import { linkTo, messageLink, newestThatFit, showMessages } from './show'

const SURFACES = ['mcp'] as const
const LIST_MAX = 100
const PAGE_MAX = 50
/** A call is a request held open, so it waits for less time than an app would for its answer. */
const WAIT_MAX_SECONDS = 20

const channelId = z.uuid().describe('The conversation, by the id messaging_list_channels gives')

export function connectedAppTools(ctx: ToolCtx): Tool[] {
  return [
    ...(ctx.can('read', MESSAGING_CHANNEL_SUBJECT)
      ? [listChannelsTool(ctx) as Tool, readTool(ctx) as Tool, echoAnswerTool(ctx) as Tool]
      : []),
    ...(ctx.can('create', MESSAGING_CHANNEL_SUBJECT)
      ? [createChannelTool(ctx) as Tool, postTool(ctx) as Tool, askEchoTool(ctx) as Tool]
      : []),
  ]
}

const listSchema = z.object({
  q: z.string().trim().max(CHANNEL_NAME_MAX).optional().describe('Only names with this in them'),
})

const listChannelsTool = (ctx: ToolCtx): Tool<z.infer<typeof listSchema>> =>
  defineTool({
    name: 'messaging_list_channels',
    description:
      'List the channels and direct messages this person is in, and the public channels they have not joined. ' +
      'Those may be read, but the person must join them in the app before anything is posted there.',
    schema: listSchema,
    surfaces: SURFACES,
    egress: false,
    label: 'Listing channels',
    mcp: { title: 'List channels', annotations: { openWorldHint: false } },
    async handler({ q }) {
      const me = ctx.asPerson()
      const [mine, open] = await Promise.all([
        joinedChannels(me),
        browseChannels(me, { q, page: 1, pageSize: LIST_MAX }),
      ])
      const wanted = mine.filter(
        channel => !q || channelTitle(channel).toLowerCase().includes(q.toLowerCase())
      )
      const others = open.items.filter(channel => !channel.isMember)
      const more = wanted.length > LIST_MAX || open.total > LIST_MAX
      return JSON.stringify({
        conversations: wanted.slice(0, LIST_MAX).map(channel => ({
          id: channel.id,
          kind: channel.kind,
          name: channelTitle(channel),
          unread: channel.unread,
          ...(channel.guestIds && { includesGuests: true }),
        })),
        notJoined: others.map(({ id, name, memberCount }) => ({ id, name, memberCount })),
        ...(more && { hint: 'There are more. Give a part of the name as q.' }),
      })
    },
  })

const readSchema = z.object({
  channelId,
  threadId: z.uuid().optional().describe('A message with replies: read its thread instead'),
  before: z.coerce.number().int().min(1).optional().describe('Only messages before this seq'),
  limit: z.coerce.number().int().min(1).max(PAGE_MAX).default(30),
})

const readTool = (ctx: ToolCtx): Tool<z.input<typeof readSchema>> =>
  defineTool({
    name: 'messaging_read',
    description:
      'Read the newest messages of one channel, direct message or thread, oldest first, as this person may read ' +
      'them. It marks nothing as read. For older ones, give the first seq returned as before.',
    schema: readSchema,
    surfaces: SURFACES,
    egress: false,
    label: 'Reading messages',
    mcp: { title: 'Read messages', annotations: { openWorldHint: false } },
    async handler(input) {
      const { channelId, threadId, before, limit } = readSchema.parse(input)
      const me = ctx.asPerson()
      const query = { limit, ...(before !== undefined && { before }) }
      if (!threadId) {
        const page = await readMessages(me, channelId, query)
        const { items, cut } = newestThatFit(await showMessages(me, page.items))
        return JSON.stringify({ messages: items, hasOlder: page.hasOlder || cut })
      }
      const page = await readThread(me, channelId, threadId, query)
      const [original, ...replies] = await showMessages(me, [page.root, ...page.items])
      const { items, cut } = newestThatFit(replies)
      return JSON.stringify({ original, replies: items, hasOlder: page.hasOlder || cut })
    },
  })

const createSchema = z.object({
  name: z.string().min(1).max(CHANNEL_NAME_MAX).describe('Letters, numbers, hyphens, underscores'),
  kind: z.enum(['public', 'private']).describe('Public: every member of the workspace may read it'),
})

const createChannelTool = (ctx: ToolCtx): Tool<z.infer<typeof createSchema>> =>
  defineTool({
    name: 'messaging_create_channel',
    description:
      'Create a channel with only this person in it. They add others in the app. Ask them which kind they want ' +
      'when they have not said.',
    schema: createSchema,
    surfaces: SURFACES,
    egress: false,
    sideEffects: true,
    label: ({ name }) => `Creating ${name}`,
    mcp: { title: 'Create a channel', annotations: { destructiveHint: false } },
    async handler(input) {
      const me = ctx.asPerson()
      const parsed = createChannelSchema.safeParse(input)
      if (!parsed.success)
        return me.badRequest(parsed.error.issues[0]?.message ?? 'That name cannot be used')
      const { id, name, kind } = await createChannel(me, parsed.data)
      return JSON.stringify({ id, name, kind, url: linkTo(me, `/channels/${id}`) })
    },
  })

const postSchema = z
  .object({
    channelId,
    text: z
      .string()
      .max(MESSAGE_BODY_MAX)
      .refine(text => text.trim().length > 0, 'Write a message first')
      .optional()
      .describe(
        'Plain text. *bold*, _italic_, `code` and lines starting with "- " are shown as such'
      ),
    card: newCardSchema
      .optional()
      .describe(
        'A card under the text, for something with a title, a status or fields. https links'
      ),
    key: messageKeySchema
      .optional()
      .describe('Your own id for this message: a retry with it posts once and changes nothing'),
    threadId: z.uuid().optional().describe('Reply in the thread of this message'),
  })
  .refine(post => post.text || post.card, { path: ['text'], message: 'Write a message first' })

const postTool = (ctx: ToolCtx): Tool<z.input<typeof postSchema>> =>
  defineTool({
    name: 'messaging_post',
    description:
      'Post a message, or a reply in a thread, in the name of this person. Everyone in the conversation sees it as ' +
      'theirs. Refused where a guest from outside the workspace reads. It asks Echo nothing: use messaging_ask_echo.',
    schema: postSchema,
    surfaces: SURFACES,
    // Members alone read it: `sendMessage` refuses a conversation with a guest, and starts no run.
    egress: false,
    sideEffects: true,
    label: 'Posting a message',
    mcp: { title: 'Post a message', annotations: { destructiveHint: false } },
    async handler(input, call) {
      const { channelId, text, card, key, threadId } = postSchema.parse(input)
      const me = ctx.asPerson()
      if ([text, card?.text].some(words => words && mentionsEcho(words)))
        return me.badRequest('A post cannot ask Echo. Use messaging_ask_echo.', 'ask_echo_instead')
      const written = card ? postedCard(text, card) : { body: text ?? '' }
      const clientId = key
        ? await keyedClientId(me, { connection: call?.thread, channelId, key })
        : crypto.randomUUID()
      const { message } = await sendMessage(
        me,
        channelId,
        { clientId, body: written.body, ...(threadId && { rootId: threadId }) },
        { fromApp: true, via: connectedAppName(call), ...('card' in written && written) }
      )
      return JSON.stringify({ id: message.id, url: messageLink(me, message) })
    },
  })

const askSchema = z.object({
  question: z
    .string()
    .max(MESSAGE_BODY_MAX)
    .refine(text => text.trim().length > 0, 'Ask something'),
  threadId: z.uuid().optional().describe('To follow up: the threadId an earlier question answered'),
  timeZone: timeZoneSchema.optional().describe('Where the person is, such as Europe/London'),
})

const askEchoTool = (ctx: ToolCtx): Tool<z.infer<typeof askSchema>> =>
  defineTool({
    name: 'messaging_ask_echo',
    description:
      'Ask Echo, the workspace’s assistant, in this person’s own conversation with it, which nobody else is in. It answers ' +
      'from the conversations, documents and connected services they may use. Then call messaging_echo_answer.',
    schema: askSchema,
    surfaces: SURFACES,
    // Echo's run has tools of its own, some of which reach other services.
    egress: true,
    sideEffects: true,
    requiresApproval: true,
    label: 'Asking Echo',
    mcp: {
      title: 'Ask Echo',
      withoutApproval:
        'Echo asks its person in the app before it uses a tool that needs approval, whoever put the question. Only ' +
        'the services the workspace or that person connected can be sent anything, by tools they set to Always allow.',
    },
    handler: async (input, call) =>
      JSON.stringify(await askEcho(ctx.asPerson(), input, connectedAppName(call))),
  })

const answerSchema = z.object({
  questionId: z.uuid().describe('The questionId messaging_ask_echo gave'),
  waitSeconds: z.coerce
    .number()
    .int()
    .min(0)
    .max(WAIT_MAX_SECONDS)
    .default(15)
    .describe('How long to wait for an answer that is not there yet'),
})

const echoAnswerTool = (ctx: ToolCtx): Tool<z.input<typeof answerSchema>> =>
  defineTool({
    name: 'messaging_echo_answer',
    description:
      'Read Echo’s answer to a question this person asked in their own conversation with it. Where the state is ' +
      '"working", call it again. Where it is "needs_approval", give the person the link.',
    schema: answerSchema,
    surfaces: SURFACES,
    egress: false,
    label: 'Reading Echo’s answer',
    mcp: { title: 'Read Echo’s answer', annotations: { openWorldHint: false } },
    handler: async input =>
      JSON.stringify(await echoAnswer(ctx.asPerson(), answerSchema.parse(input))),
  })
