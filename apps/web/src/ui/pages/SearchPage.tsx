/** `/search`: everything the reader may open, from one box (`SearchView`, which holds its rules). */
import { SearchView } from '@rocketflare/kit-ui/components/search/SearchView'
import { PageHeader } from '@rocketflare/kit-ui/components/shared'

/** The kit calls what a unit finds a record. Here that is mostly messages, channels and files. */
const TAB_NAMES = { records: 'Messages and more' }

export default function SearchPage() {
  return (
    <div>
      <PageHeader title="Search" />
      <SearchView tabNames={TAB_NAMES} />
    </div>
  )
}
