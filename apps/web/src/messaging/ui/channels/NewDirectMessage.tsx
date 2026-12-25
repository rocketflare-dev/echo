import { DIRECT_MESSAGE_MAX_PEOPLE, type Person } from '@rocketflare/shared/channels/index'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { ColumnHeader } from './ColumnHeader'
import { useStartDirectMessage } from './hooks/useChannels'
import { PeoplePicker } from './PeoplePicker'

export function NewDirectMessage() {
  const [people, setPeople] = useState<Person[]>([])
  const start = useStartDirectMessage()
  const navigate = useNavigate()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (people.length === 0) return
    start.mutate(
      people.map(p => p.id),
      { onSuccess: channel => navigate(`/channels/${channel.id}`) }
    )
  }

  return (
    <>
      <ColumnHeader>
        <h1 className="text-base font-semibold">New direct message</h1>
      </ColumnHeader>
      <form className="min-h-0 flex-1 overflow-y-auto p-4" onSubmit={submit}>
        <div className="max-w-md space-y-4">
          <PeoplePicker
            label="Who is it with?"
            chosen={people}
            onChange={setPeople}
            max={DIRECT_MESSAGE_MAX_PEOPLE - 1}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm pointer-coarse:min-h-11"
            disabled={people.length === 0 || start.isPending}
          >
            Start conversation
          </button>
        </div>
      </form>
    </>
  )
}
