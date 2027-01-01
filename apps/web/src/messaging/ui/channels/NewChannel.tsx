import { ApiError, fieldErrorFor } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import {
  ADD_MEMBERS_MAX,
  createChannelSchema,
  type Person,
} from '@rocketflare/shared/channels/index'
import { COMMUNITY_ADDRESS_TAKEN } from '@rocketflare/shared/community/index'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { CommunityFields, suggestedSlug } from '../community/CommunityFields'
import { type ChannelKindChoice, ChannelKindField, ChannelNameField } from './ChannelFields'
import { ColumnHeader } from './ColumnHeader'
import { useCreateChannel } from './hooks/useChannels'
import { PeoplePicker } from './PeoplePicker'

const KINDS: ChannelKindChoice[] = ['public', 'private', 'community']

type Errors = { name?: string; slug?: string; about?: string }

export function NewChannel() {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<ChannelKindChoice>('public')
  const [people, setPeople] = useState<Person[]>([])
  // Until it is typed in, the address follows the name.
  const [typedSlug, setTypedSlug] = useState<string>()
  const [about, setAbout] = useState('')
  const [invalid, setInvalid] = useState<Errors>({})
  const create = useCreateChannel()
  const navigate = useNavigate()
  // Owners and admins alone make one; the server decides.
  const mayOpen = useNavGuard()('admin')
  const community = kind === 'community'
  const slug = typedSlug ?? suggestedSlug(name)

  const code = create.error instanceof ApiError ? create.error.code : undefined
  const nameError =
    invalid.name ??
    (code === 'channel_name_taken' ? 'A public channel already has that name' : undefined)
  const slugError =
    invalid.slug ??
    (code === COMMUNITY_ADDRESS_TAKEN
      ? 'Another page has that address. Choose another.'
      : undefined)
  const refused = code === 'channel_name_taken' || code === COMMUNITY_ADDRESS_TAKEN

  const changed = () => {
    setInvalid({})
    create.reset()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const parsed = createChannelSchema.safeParse({
      kind: community ? 'public' : kind,
      name,
      userIds: people.map(p => p.id),
      ...(community && { community: { slug, about } }),
    })
    if (!parsed.success) {
      const { issues } = parsed.error
      const of = (field: string) => issues.find(issue => issue.path[1] === field)?.message
      const errors = { name: fieldErrorFor(issues, 'name'), slug: of('slug'), about: of('about') }
      setInvalid(errors.name || errors.slug || errors.about ? errors : { name: 'Check the form' })
      return
    }
    setInvalid({})
    create.mutate(parsed.data, { onSuccess: channel => navigate(`/channels/${channel.id}`) })
  }

  return (
    <>
      <ColumnHeader>
        <h1 className="text-base font-semibold">Create channel</h1>
      </ColumnHeader>
      <form className="min-h-0 flex-1 overflow-y-auto p-4" onSubmit={submit} noValidate>
        <div className="max-w-md space-y-4">
          <ChannelNameField
            value={name}
            error={nameError}
            autoFocus
            onChange={next => {
              setName(next)
              changed()
            }}
          />
          <ChannelKindField
            kinds={mayOpen ? KINDS : KINDS.filter(one => one !== 'community')}
            value={kind}
            onChange={next => {
              setKind(next)
              changed()
            }}
          />
          {community && (
            <CommunityFields
              slug={slug}
              about={about}
              slugError={slugError}
              aboutError={invalid.about}
              onSlug={next => {
                setTypedSlug(next)
                changed()
              }}
              onAbout={next => {
                setAbout(next)
                changed()
              }}
            />
          )}
          <PeoplePicker
            label={community ? 'Add colleagues (optional)' : 'Add people (optional)'}
            chosen={people}
            onChange={setPeople}
            max={ADD_MEMBERS_MAX}
          />
          {create.error && !refused && (
            <p role="alert" className="text-sm text-error">
              {create.error.message}
            </p>
          )}
          <button
            type="submit"
            className="btn btn-primary btn-sm pointer-coarse:min-h-11"
            disabled={create.isPending}
          >
            Create channel
          </button>
        </div>
      </form>
    </>
  )
}
