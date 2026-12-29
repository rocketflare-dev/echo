/** What Echo does for this person without asking, and the way back (extension `account.sections`). */
import { api, SectionPanel, showToast } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { echoAlwaysListSchema } from '@rocketflare/shared/echo-tools/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MESSAGING_GUARD } from '..'
import { useIsGuest } from '../guests/useIsGuest'
import { echoAlwaysKey } from '../query-keys'

const URL = '/api/messaging/echo-always'

export function AlwaysAllowed() {
  // A guest cannot ask Echo, so it does nothing for them.
  const guest = useIsGuest()
  const mayRead = useNavGuard()(MESSAGING_GUARD) && !guest
  const client = useQueryClient()
  const { data } = useQuery({
    queryKey: echoAlwaysKey,
    queryFn: () => api.get(URL, { schema: echoAlwaysListSchema }),
    enabled: mayRead,
    // Allowed in a thread, perhaps in another tab.
    refetchOnMount: 'always',
  })
  const askAgain = useMutation({
    mutationFn: (id: string) => api.delete(`${URL}/${id}`),
    onError: () => showToast('That did not work. Try again.', 'error'),
    onSettled: () => client.invalidateQueries({ queryKey: echoAlwaysKey }),
  })
  if (!data?.items.length) return null
  return (
    <SectionPanel
      title="Echo does these without asking you"
      description="You chose Always allow for them. An admin’s rules still apply."
    >
      <ul className="divide-y divide-base-300">
        {data.items.map(({ id, label, service }) => (
          <li key={id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0 text-sm">
              <p className="break-words font-medium">{label}</p>
              {service && <p className="text-muted">{service}</p>}
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm shrink-0 pointer-coarse:min-h-11"
              aria-label={`Ask me again: ${label}`}
              disabled={askAgain.isPending}
              onClick={() => askAgain.mutate(id)}
            >
              Ask me again
            </button>
          </li>
        ))}
      </ul>
    </SectionPanel>
  )
}
