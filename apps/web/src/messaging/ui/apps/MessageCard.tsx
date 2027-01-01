/** A card, drawn in place of a message's `body` (`@rocketflare/shared/cards`). Only `above` and `text` read marks. */
import { ArrowUpRightIcon } from '@heroicons/react/16/solid'
import type { MessageCard as Card, CardTone } from '@rocketflare/shared/cards/index'
import { iconOf, leadsTo, opens } from '@rocketflare/shared/cards/shown'
import type { Named } from '@rocketflare/shared/mentions/draft'
import type { ReactNode } from 'react'
import { MessageText } from '../mentions/MessageText'
import { CardIcon } from './CardIcon'

const INK: Record<CardTone, string> = {
  good: 'text-success',
  warning: 'text-warning',
  bad: 'text-error',
  info: 'text-info',
  done: 'text-[color:var(--tone-done-text)]',
  neutral: 'text-[color:var(--text-secondary)]',
}

const WORDS = 'message-text whitespace-pre-wrap break-words'
/** The card's own link lies over all of it. */
const WHOLE = 'after:absolute after:inset-0 after:rounded-lg'
/** What has a link of its own lies over that one. */
const OVER = 'relative z-10'

/** Opens as a link in a message does. Anything but `https` is left as words. */
function Out({
  url,
  className,
  children,
}: {
  url: string | undefined
  className: string
  children: ReactNode
}) {
  const to = opens(url)
  if (!to) return children
  return (
    <a href={to} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  )
}

/** On one line with the others: its icon, or its name, and then what it says. */
function Field({ field }: { field: Card['fields'][number] }) {
  const { name, value, url, icon } = field
  return (
    <div className="flex min-w-0 max-w-full items-start gap-1" title={icon ? name : undefined}>
      <dt className="shrink-0 text-muted">
        {icon ? (
          <>
            <span className="flex h-5 items-center [&>svg]:size-3.5">
              <CardIcon name={icon} />
            </span>
            <span className="sr-only">{name}</span>
          </>
        ) : (
          name
        )}
      </dt>
      <dd
        className={`min-w-0 text-[color:var(--text-secondary)] tabular-nums ${icon ? '' : 'font-medium'}`}
      >
        <Out url={url} className={`${OVER} hover:text-link hover:underline`}>
          {value}
        </Out>
      </dd>
    </div>
  )
}

export function MessageCard({
  card,
  mentions,
  picture,
}: {
  card: Card
  mentions: readonly Named[]
  /** The app's own, shown where the card has a status that no icon stands for. */
  picture?: string | null
}) {
  const { above, source, title, status, text, fields, actions } = card
  const url = leadsTo(card)
  const ink = INK[status?.tone ?? 'neutral']
  const icon = iconOf(card)
  const buttons = actions.map((action, i) => (
    <Out
      // biome-ignore lint/suspicious/noArrayIndexKey: as above
      key={i}
      url={action.url}
      className={`${OVER} inline-flex max-w-full items-center gap-0.5 font-medium text-link text-xs leading-5 hover:underline pointer-coarse:-my-2 pointer-coarse:min-h-11`}
    >
      {action.label}
      <ArrowUpRightIcon aria-hidden="true" className="size-3 shrink-0" />
    </Out>
  ))
  return (
    <div className="[overflow-wrap:anywhere]">
      {above && (
        <div className={WORDS}>
          <MessageText links body={above} mentions={mentions} />
        </div>
      )}
      <div
        data-card
        className={`${url ? 'transition-colors hover:border-[color:var(--border-strong)] hover:bg-[var(--surface-hover)]' : ''} relative isolate mt-1 flex gap-2 whitespace-normal rounded-lg border border-[color:var(--border-default)] bg-[var(--surface-raised)] px-2.5 py-1 shadow-[var(--shadow-panel)]`}
      >
        {!title && url && (
          <Out url={url} className={WHOLE}>
            <span className="sr-only">Open</span>
          </Out>
        )}
        {(icon || (title && status)) && (
          <span aria-hidden="true" className={`flex h-6 w-4 shrink-0 items-center ${ink}`}>
            {icon ? (
              <CardIcon name={icon} />
            ) : (
              // Without a picture the place is kept, so that titles line up with the cards around it.
              picture && <img src={picture} alt="" className="size-4 rounded-sm object-cover" />
            )}
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-0.5 py-0.5">
          {/* One row, as in a list of issues: what does not fit beside the title goes under it. */}
          {(source || title || fields.length > 0 || !text) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              {source && (
                <p className="min-w-0 font-medium text-[color:var(--text-secondary)] leading-5">
                  <Out url={source.url} className={`${OVER} hover:text-link hover:underline`}>
                    {source.name}
                  </Out>
                </p>
              )}
              {title && (
                <p className="min-w-0 font-semibold leading-5">
                  <Out url={url} className={WHOLE}>
                    {title}
                  </Out>
                </p>
              )}
              {fields.length > 0 && (
                <dl className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-xs leading-5">
                  {fields.map((field, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: two fields may say the same
                    <Field key={i} field={field} />
                  ))}
                </dl>
              )}
              {!text && buttons}
            </div>
          )}
          {text && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div
                className={`${WORDS} min-w-0 max-w-[100ch] text-[color:var(--text-secondary)] text-[0.8125rem] leading-5 [&_a]:relative [&_a]:z-10 [&_button]:relative [&_button]:z-10`}
              >
                <MessageText links body={text} mentions={mentions} />
              </div>
              {buttons}
            </div>
          )}
        </div>
        {status && (
          <span
            className={`mt-0.5 max-w-[40%] shrink-0 self-start font-semibold text-xs leading-5 ${ink}`}
          >
            {status.label}
          </span>
        )}
      </div>
    </div>
  )
}
