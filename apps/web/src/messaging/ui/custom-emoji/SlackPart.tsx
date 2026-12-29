import { PaginationControls, SearchInput } from '@rocketflare/kit-sdk/ui-kit'
import { emojiToken, REFUSED } from '@rocketflare/shared/custom-emoji/index'
import { useId, useState } from 'react'
import { pageOf } from './paged'
import { useSlackImport } from './useSlackImport'

const PAGE = 60
const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

function Steps() {
  return (
    <ol className="list-decimal space-y-1 pl-5">
      <li>
        Create a Slack app at{' '}
        <a
          href="https://api.slack.com/apps"
          target="_blank"
          rel="noopener noreferrer"
          className="text-link underline"
        >
          api.slack.com/apps
        </a>
        .
      </li>
      <li>Add the emoji:read User Token Scope.</li>
      <li>Install it to your workspace.</li>
      <li>Copy the User OAuth Token, which starts xoxp-, and paste it here.</li>
    </ol>
  )
}

export function SlackPart({ onBusy }: { onBusy: (busy: boolean) => void }) {
  const slack = useSlackImport(onBusy)
  const { found, results, progress, error } = slack
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const tokenId = useId()

  const failed = error && (
    <p role="alert" className="text-error">
      {error}
    </p>
  )
  if (!found)
    return (
      <form
        className="space-y-3"
        onSubmit={e => {
          e.preventDefault()
          void slack.list()
        }}
      >
        <Steps />
        <div>
          <label htmlFor={tokenId} className="block pb-1 font-medium">
            Slack token
          </label>
          <input
            id={tokenId}
            type="password"
            autoComplete="off"
            className="input w-full pointer-coarse:min-h-11"
            value={slack.token}
            onChange={e => slack.setToken(e.target.value)}
          />
          <p className="pt-1 text-muted">Echo uses it once and does not keep it.</p>
        </div>
        {failed}
        <button
          type="submit"
          className={`${BUTTON} btn-primary`}
          disabled={slack.listing || !slack.token.trim()}
        >
          {slack.listing ? 'Asking Slack' : 'See the emoji'}
        </button>
      </form>
    )

  const wanted = q.trim().toLowerCase().replaceAll(':', '')
  const matching = found.items.filter(one => one.name.includes(wanted))
  const names = matching.map(one => one.name)
  const shown = pageOf(matching, page, PAGE)
  const all = [...results.values()]
  const added = all.filter(one => one === 'added').length

  return (
    <div className="space-y-3">
      <p>
        {found.items.length} from Slack.
        {found.left > 0 &&
          ` ${found.left} left out: Echo already draws them, or cannot fetch them.`}
      </p>
      <SearchInput
        value={q}
        onChange={value => {
          setQ(value)
          setPage(1)
        }}
        debounceMs={0}
        size="sm"
        placeholder="Search by name…"
        aria-label="Search Slack emoji"
      />
      <div className="flex gap-2">
        <button type="button" className={BUTTON} onClick={() => slack.tick(names, true)}>
          Tick all
        </button>
        <button type="button" className={BUTTON} onClick={() => slack.tick(names, false)}>
          Tick none
        </button>
      </div>
      <ul aria-label="Slack emoji" className="grid gap-x-3 sm:grid-cols-2">
        {shown.items.map(one => {
          const result = results.get(one.name)
          const why = slack.why(one.name)
          return (
            <li key={one.name}>
              <label className="flex min-h-9 items-center gap-2 pointer-coarse:min-h-11">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={slack.ticked(one.name)}
                  disabled={result !== undefined || why !== null || progress !== null}
                  onChange={e => slack.tick([one.name], e.target.checked)}
                />
                <img
                  src={one.url}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="size-6 shrink-0 object-contain"
                />
                <span className="min-w-0 break-all">
                  {emojiToken(one.name)}
                  {(result || why) && (
                    <span
                      className={`block text-xs ${result && result !== 'added' ? 'text-error' : 'text-muted'}`}
                    >
                      {result === 'added' ? 'Added' : result ? REFUSED[result] : why}
                    </span>
                  )}
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      <PaginationControls pagination={shown.pagination} onPageChange={setPage} />
      <div role="status">
        {progress ? (
          <>
            <progress
              className="progress w-full"
              aria-label="Importing emoji"
              value={progress.done}
              max={progress.of}
            />
            <p>
              Importing {progress.done} of {progress.of}
            </p>
          </>
        ) : (
          all.length > 0 && (
            <p>
              Added {added}.{all.length > added && ` ${all.length - added} could not be added.`}
            </p>
          )
        )}
      </div>
      {failed}
      <button
        type="button"
        className={`${BUTTON} btn-primary`}
        disabled={progress !== null || slack.chosen.length === 0}
        onClick={() => void slack.bring()}
      >
        Import {slack.chosen.length} emoji
      </button>
    </div>
  )
}
