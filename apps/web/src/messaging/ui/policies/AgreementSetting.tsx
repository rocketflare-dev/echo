/**
 * Settings → General: the workspace's own policy links, and whether its people are asked to agree to them
 * (extension `settings.general`). A link left empty is the server's, where it has one. With no terms link nobody is asked.
 */
import {
  api,
  FieldError,
  fieldErrorFor,
  SectionPanel,
  SettingToggle,
  useAuth,
} from '@rocketflare/kit-sdk/ui-kit'
import {
  agreementSettingSchema,
  type SetAgreementSetting,
  type AgreementSetting as Setting,
  setAgreementSettingSchema,
} from '@rocketflare/shared/policies/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { agreementKey, agreementSettingKey } from './keys'

const PATH = '/api/messaging/agreement/setting'

export function AgreementSetting() {
  const { tenant } = useAuth()
  // The server refuses anyone else, a visiting platform admin too.
  const mayChange = tenant?.role === 'owner' || tenant?.role === 'admin'
  const { data } = useQuery({
    queryKey: agreementSettingKey(tenant?.id ?? ''),
    queryFn: () => api.get(PATH, { schema: agreementSettingSchema }),
    enabled: mayChange,
  })
  if (!mayChange || !tenant || !data) return null
  // Started afresh when the saved links change, from here or another tab.
  return <Panel key={`${data.privacyUrl} ${data.termsUrl}`} tenantId={tenant.id} saved={data} />
}

function Panel({ tenantId, saved }: { tenantId: string; saved: Setting }) {
  const client = useQueryClient()
  const [privacy, setPrivacy] = useState(saved.privacyUrl ?? '')
  const [terms, setTerms] = useState(saved.termsUrl ?? '')
  const [issues, setIssues] = useState<{ path: PropertyKey[]; message: string }[]>()
  const set = useMutation({
    mutationFn: (change: SetAgreementSetting) =>
      api.put(PATH, change, { schema: agreementSettingSchema }),
    onSuccess: next => {
      client.setQueryData(agreementSettingKey(tenantId), next)
      return client.invalidateQueries({ queryKey: agreementKey(tenantId) })
    },
  })
  const links = { privacyUrl: privacy.trim() || null, termsUrl: terms.trim() || null }
  const hasTerms = Boolean(saved.termsUrl ?? saved.defaults.termsUrl)
  const dirty = links.privacyUrl !== saved.privacyUrl || links.termsUrl !== saved.termsUrl

  const save = (e: FormEvent) => {
    e.preventDefault()
    const parsed = setAgreementSettingSchema.safeParse(links)
    setIssues(parsed.success ? undefined : parsed.error.issues)
    if (parsed.success) set.mutate(parsed.data)
  }

  const field = (
    id: 'privacyUrl' | 'termsUrl',
    label: string,
    value: string,
    change: (value: string) => void
  ) => {
    const problem = fieldErrorFor(issues, id)
    return (
      <div>
        <label htmlFor={`policies-${id}`} className="label flex text-sm">
          {label}
        </label>
        <input
          id={`policies-${id}`}
          type="url"
          className="input w-full pointer-coarse:min-h-11"
          placeholder={saved.defaults[id] ?? 'https://…'}
          value={value}
          aria-invalid={problem ? true : undefined}
          onChange={e => change(e.target.value)}
        />
        <FieldError message={problem} />
      </div>
    )
  }

  return (
    <SectionPanel
      title="Policies"
      description={
        saved.defaults.termsUrl || saved.defaults.privacyUrl
          ? 'Shown to everyone in this workspace. Leave a link empty to use this server’s own.'
          : 'Your own links, shown to everyone in this workspace.'
      }
    >
      <form onSubmit={save} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('privacyUrl', 'Privacy policy', privacy, setPrivacy)}
          {field('termsUrl', 'Terms of service', terms, setTerms)}
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="btn btn-primary btn-sm pointer-coarse:min-h-11"
            disabled={!dirty || set.isPending}
          >
            {set.isPending ? <span className="loading loading-spinner loading-xs" /> : 'Save links'}
          </button>
        </div>
      </form>
      <SettingToggle
        id="agreement-asks"
        label="Ask people to agree to the policies"
        description={
          hasTerms
            ? 'Before they start, each person agrees to the terms, and to messages and documents being sent to the AI company used here.'
            : 'Add a link to the terms first.'
        }
        checked={saved.asks}
        disabled={!hasTerms || set.isPending}
        onChange={asks => set.mutate({ asks })}
      />
    </SectionPanel>
  )
}
