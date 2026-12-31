/** "Post updates", in a fling's bar, for its owners: where its updates go, and adding a channel. */
import { BellAlertIcon } from '@heroicons/react/24/outline'
import { FieldError, Modal } from '@rocketflare/kit-sdk/ui-kit'
import { APP_SERVICES, firstEvents } from '@rocketflare/shared/apps/services'
import { addFlingUpdatesSchema, type FlingUpdates } from '@rocketflare/shared/fling/index'
import { type FormEvent, useState } from 'react'
import { ChannelChoices, type Choice, EventChoices, useHasAppChannel } from '@/messaging/ui/public'
import { useChangeFlingUpdates, useFlingUpdates } from './useFlingUpdates'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

type Item = FlingUpdates['items'][number]
type Changes = ReturnType<typeof useChangeFlingUpdates>

const where = (item: Item) =>
  item.channels.map(one => one.name).join(', ') || 'A private channel you’re not in'

function Posted({ items, remove }: { items: Item[]; remove: Changes['remove'] }) {
  return (
    <section aria-label="Posting now" className="space-y-1">
      <h4 className="font-medium text-base-content">Posting now</h4>
      <ul className="divide-y divide-[color:var(--border-subtle)] border-[color:var(--border-subtle)] border-y">
        {items.map(item => (
          <li key={item.appId} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="break-words font-semibold text-base-content">{where(item)}</p>
              <p className="text-muted text-xs">
                {APP_SERVICES.fling.events
                  .filter(event => item.events.includes(event.id))
                  .map(event => event.short)
                  .join(', ')}
              </p>
              {item.stopped && (
                <p className="text-xs">
                  Stopped: Fling gave up sending these. Remove it and add it again.
                </p>
              )}
            </div>
            {item.canRemove && (
              <button
                type="button"
                className={BUTTON}
                aria-label={`Remove from ${where(item)}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(item.appId)}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {remove.error && (
        <p role="alert" className="text-error">
          {remove.error.message}
        </p>
      )}
    </section>
  )
}

function AddForm({ add }: { add: Changes['add'] }) {
  const any = useHasAppChannel()
  const [channel, setChannel] = useState<Choice>()
  const [events, setEvents] = useState(() => firstEvents('fling'))
  const [errors, setErrors] = useState<{ channelId?: string; events?: string }>({})

  if (any === false)
    return <p>There is no channel you may add this to. Ask an owner or admin of the workspace.</p>

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const parsed = addFlingUpdatesSchema.safeParse({ channelId: channel?.id, events })
    if (!parsed.success) {
      const of = (field: string) => parsed.error.issues.find(i => i.path[0] === field)?.message
      setErrors({ channelId: channel ? undefined : 'Choose a channel', events: of('events') })
      return
    }
    setErrors({})
    add.mutate(parsed.data, { onSuccess: () => setChannel(undefined) })
  }

  return (
    <form aria-label="Post to a channel" className="space-y-4" onSubmit={submit} noValidate>
      <fieldset className="space-y-2">
        <legend className="pb-1 font-medium text-base-content">Channel</legend>
        <ChannelChoices
          forApps
          chosen={channel ? [channel] : []}
          // One channel at a time: choosing another takes its place.
          onChoose={(one, on) => setChannel(on ? one : undefined)}
        />
        <FieldError message={errors.channelId} />
      </fieldset>
      <EventChoices service="fling" chosen={events} onChoose={setEvents} error={errors.events} />
      <p>Everyone in the channel will see these updates, whether or not they can open the fling.</p>
      <button type="submit" className={`${BUTTON} btn-primary`} disabled={add.isPending}>
        Add
      </button>
      {add.error && (
        <p role="alert" className="text-error">
          {add.error.message}
        </p>
      )}
    </form>
  )
}

function UpdatesModal({
  name,
  updates,
  onClose,
}: {
  name: string
  updates: FlingUpdates
  onClose: () => void
}) {
  const { add, remove } = useChangeFlingUpdates(name)
  return (
    <Modal open onClose={onClose} title="Post updates">
      <div className="space-y-5">
        {updates.items.length > 0 && <Posted items={updates.items} remove={remove} />}
        {updates.canAdd && <AddForm add={add} />}
      </div>
    </Modal>
  )
}

export function PostUpdates({ name }: { name: string }) {
  const updates = useFlingUpdates(name).data
  const [open, setOpen] = useState(false)
  if (!updates || !(updates.canAdd || updates.items.length)) return null
  return (
    <>
      <button type="button" className={`${BUTTON} btn-ghost gap-1`} onClick={() => setOpen(true)}>
        <BellAlertIcon aria-hidden="true" className="h-4 w-4" />
        Post updates
      </button>
      {open && <UpdatesModal name={name} updates={updates} onClose={() => setOpen(false)} />}
    </>
  )
}
