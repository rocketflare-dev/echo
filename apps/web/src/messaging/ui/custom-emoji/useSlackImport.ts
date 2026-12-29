/** Bringing emoji over from Slack. The token is used for one request and then let go. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  addedEmojiSchema,
  type EmojiRefusal,
  type SlackEmojiList,
  slackEmojiListSchema,
  slackListSchema,
} from '@rocketflare/shared/custom-emoji/index'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { customEmojiKeys } from '../query-keys'
import { batches, nameProblem } from './pile'
import { EMOJI_URL, emojiByName, useCustomEmoji } from './useCustomEmoji'
import { useStandardNames } from './useStandardNames'

export type Result = 'added' | EmojiRefusal

export function useSlackImport(onBusy: (busy: boolean) => void) {
  const client = useQueryClient()
  const here = emojiByName(useCustomEmoji().data?.items ?? [])
  const standard = useStandardNames()
  const [token, setToken] = useState('')
  const [found, setFound] = useState<SlackEmojiList | null>(null)
  /** The names not wanted: everything else that can be added is ticked. */
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const [results, setResults] = useState<ReadonlyMap<string, Result>>(new Map())
  const [listing, setListing] = useState(false)
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const said = (failed: unknown) =>
    setError(failed instanceof Error ? failed.message : 'That did not work')

  /** Why one cannot be ticked, if it cannot. */
  const why = (name: string) => (results.has(name) ? null : nameProblem(name, { here, standard }))
  const ticked = (name: string) => !results.has(name) && !why(name) && !unticked.has(name)
  const chosen = found?.items.filter(one => ticked(one.name)) ?? []

  const list = async () => {
    const parsed = slackListSchema.safeParse({ token })
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? null)
    setError(null)
    setListing(true)
    try {
      // Not a mutation: its cache would hold on to the token.
      const answer = await api.post(`${EMOJI_URL}/slack/list`, parsed.data, {
        schema: slackEmojiListSchema,
        showErrorToast: false,
      })
      setFound(answer)
      setToken('')
    } catch (failed) {
      said(failed)
    } finally {
      setListing(false)
    }
  }

  const tick = (names: string[], on: boolean) =>
    setUnticked(held => {
      const next = new Set(held)
      for (const name of names) on ? next.delete(name) : next.add(name)
      return next
    })

  const bring = async () => {
    const all = chosen
    setError(null)
    setProgress({ done: 0, of: all.length })
    onBusy(true)
    let done = 0
    try {
      for (const items of batches(all)) {
        const answer = await api.post(
          `${EMOJI_URL}/slack/import`,
          { items },
          { schema: addedEmojiSchema, showErrorToast: false }
        )
        setResults(held => {
          const next = new Map(held)
          for (const [i, one] of items.entries())
            next.set(one.name, answer.items[i]?.refused ?? 'added')
          return next
        })
        done += items.length
        setProgress({ done, of: all.length })
      }
    } catch (failed) {
      said(failed)
    } finally {
      setProgress(null)
      onBusy(false)
      void client.invalidateQueries({ queryKey: customEmojiKeys.all })
    }
  }

  return {
    token,
    setToken,
    found,
    results,
    listing,
    progress,
    error,
    why,
    ticked,
    chosen,
    list,
    tick,
    bring,
  }
}
