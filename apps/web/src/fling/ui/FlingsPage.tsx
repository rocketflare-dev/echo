/** `/flings`: the reader's own flings and those shared with them. The tab and search are in the address. */
import { PageHeader, SearchInput, URLTabs } from '@rocketflare/kit-sdk/ui-kit'
import { useSearchParams } from 'react-router'
import { SiteList } from './SiteList'
import { FlingGate } from './states'

export default function FlingsPage() {
  const [params, setParams] = useSearchParams()
  const q = (params.get('q') ?? '').slice(0, 100)

  const search = (next: string) => {
    if (next === q) return
    const to = new URLSearchParams(params)
    if (next) to.set('q', next)
    else to.delete('q')
    setParams(to, { replace: true })
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Flings" />
      <FlingGate>
        {status =>
          status.can.list ? (
            <div className="space-y-4">
              <SearchInput
                value={q}
                onChange={search}
                placeholder="Search flings"
                aria-label="Search flings"
                className="max-w-sm"
              />
              <URLTabs
                tabs={[
                  {
                    id: 'yours',
                    label: 'Yours',
                    content: <SiteList key="mine" list="mine" q={q} address={status.address} />,
                  },
                  {
                    id: 'shared',
                    label: 'Shared with me',
                    content: <SiteList key="shared" list="shared" q={q} address={status.address} />,
                  },
                ]}
              />
            </div>
          ) : (
            <p className="text-sm">
              Your Fling needs updating before your flings can show here. Ask whoever runs it.
            </p>
          )
        }
      </FlingGate>
    </div>
  )
}
