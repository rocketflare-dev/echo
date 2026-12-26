/**
 * The settings form's rules. Only what the person has changed is held, over what the server says, so
 * a refetch never writes over their typing and a save sends the changes alone.
 */
import { ApiError, fieldErrorFor } from '@rocketflare/kit-sdk/ui-kit'
import {
  type ChannelSettings,
  updateChannelSchema,
} from '@rocketflare/shared/channel-settings/index'
import { type FormEvent, useState } from 'react'
import { useUpdateChannel } from './useChannelSettings'

type Fields = Pick<ChannelSettings, 'name' | 'echoContext' | 'isStarting'>
type Draft = Partial<Fields>

/** What of the draft differs from what is saved. */
function changed(draft: Draft, saved: Fields): Draft {
  return Object.fromEntries(
    Object.entries(draft).filter(([key, value]) => value !== saved[key as keyof Fields])
  )
}

export function useSettingsForm(saved: ChannelSettings) {
  const [draft, setDraft] = useState<Draft>({})
  const [invalid, setInvalid] = useState<{ name?: string; echoContext?: string }>({})
  const update = useUpdateChannel(saved.id)
  const values: Fields = { ...saved, ...draft }
  const dirty = Object.keys(changed(draft, saved)).length > 0
  const taken =
    update.error instanceof ApiError && update.error.code === 'channel_name_taken'
      ? update.error.message
      : undefined

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => {
    setDraft(current => ({ ...current, [key]: value }))
    setInvalid({})
    if (!update.isPending) update.reset()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!dirty || update.isPending) return
    const sent = draft
    const parsed = updateChannelSchema.safeParse(changed(sent, saved))
    if (!parsed.success) {
      setInvalid({
        name: fieldErrorFor(parsed.error.issues, 'name'),
        echoContext: fieldErrorFor(parsed.error.issues, 'echoContext'),
      })
      return
    }
    setInvalid({})
    // As the server will hold it, `General` is `general`: that may be no change at all.
    const change = changed(parsed.data as Draft, saved)
    if (Object.keys(change).length === 0) return setDraft({})
    update.mutate(change, {
      // What was typed while it was on its way stays.
      onSuccess: () =>
        setDraft(
          current =>
            Object.fromEntries(
              Object.entries(current).filter(([key, value]) => value !== sent[key as keyof Fields])
            ) as Draft
        ),
    })
  }

  return {
    values,
    set,
    submit,
    dirty,
    saving: update.isPending,
    saved: update.isSuccess && !dirty,
    nameError: invalid.name ?? taken,
    contextError: invalid.echoContext,
    refusal: taken ? undefined : update.error?.message,
  }
}
