/**
 * The two things asked of Slack: what emoji a token's workspace has, and one picture of theirs. Nothing
 * here logs, and no error carries the token, an address or a name (docs/app/houston.md).
 */
import { ApiError } from '@rocketflare/kit-sdk/errors'
import {
  EMOJI_MAX_BYTES,
  nameFrom,
  SLACK_REFUSED,
  SLACK_UNREACHABLE,
  type SlackEmojiList,
  slackPictureUrlSchema,
} from '@rocketflare/shared/custom-emoji/index'
import { z } from 'zod'

const LIST_URL = 'https://slack.com/api/emoji.list'
const TIMEOUT_MS = 10_000
const ALIAS = 'alias:'

const answerSchema = z.object({
  ok: z.boolean(),
  emoji: z.record(z.string(), z.string()).optional(),
})

const unreachable = () =>
  new ApiError(502, 'Slack did not answer. Try again in a moment', SLACK_UNREACHABLE)

async function emojiOf(token: string): Promise<Record<string, string>> {
  let answer: z.infer<typeof answerSchema>
  try {
    const res = await fetch(LIST_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.status !== 200) throw unreachable()
    answer = answerSchema.parse(await res.json())
  } catch {
    throw unreachable()
  }
  if (!answer.ok || !answer.emoji)
    throw new ApiError(
      400,
      'Slack refused this token. It needs the emoji:read permission',
      SLACK_REFUSED
    )
  return answer.emoji
}

/** The picture an entry comes to, through any aliases; null for a standard emoji's, or a loop. */
function followed(all: Map<string, string>, value: string): string | null {
  const seen = new Set<string>()
  let at = value
  while (at.startsWith(ALIAS)) {
    const next = at.slice(ALIAS.length)
    const found = all.get(next)
    if (found === undefined || seen.has(next)) return null
    seen.add(next)
    at = found
  }
  return at
}

/** Slack takes letters Echo does not, so two of its names can come to one here: the second is `name-2`. */
function unused(name: string, used: Set<string>): string {
  let found = name
  for (let n = 2; name && used.has(found); n++) found = `${name}-${n}`
  used.add(found)
  return found
}

export async function slackEmoji(token: string): Promise<SlackEmojiList> {
  const all = new Map(Object.entries(await emojiOf(token)))
  const items: SlackEmojiList['items'] = []
  const used = new Set<string>()
  let left = 0
  for (const [slackName, value] of all) {
    const url = followed(all, value)
    const name = unused(nameFrom(slackName), used)
    // One that is too short or too long is listed, and refused by name when it is imported.
    if (url === null || !name || !slackPictureUrlSchema.safeParse(url).success) left++
    else items.push({ name, url })
  }
  items.sort((a, b) => a.name.localeCompare(b.name))
  return { items, left }
}

/** The body, read no further than the most a picture may be. */
async function capped(res: Response): Promise<Uint8Array | 'too_large'> {
  const reader = res.body?.getReader()
  if (!reader) return new Uint8Array()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > EMOJI_MAX_BYTES) {
      await reader.cancel().catch(() => {})
      return 'too_large'
    }
    parts.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    bytes.set(part, at)
    at += part.length
  }
  return bytes
}

/** One picture from Slack's own emoji hosts, and from nowhere it points on to. */
export async function slackPicture(url: string): Promise<Uint8Array | 'too_large' | 'not_fetched'> {
  if (!slackPictureUrlSchema.safeParse(url).success) return 'not_fetched'
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => {})
      return 'not_fetched'
    }
    return await capped(res)
  } catch {
    return 'not_fetched'
  }
}
