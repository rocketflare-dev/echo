/** One report, as those who may read it see it: the one message it holds, and nothing around it. */
import { formatDateTime } from '@rocketflare/kit-sdk/ui-kit'
import {
  REPORT_REASON_LABELS,
  type Report,
  type SettleReport,
} from '@rocketflare/shared/reports/index'
import { personName } from '../channels/names'
import { MessageText } from '../mentions/MessageText'

const OUTCOMES = {
  dismissed: 'Dismissed',
  dealt_with: 'Dealt with',
  message_removed: 'Message removed',
}
const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

function where({ place, channelName }: NonNullable<Report['message']>) {
  if (place === 'public' && channelName) return `In #${channelName}`
  return place === 'dm' ? 'In a direct message' : 'In a private channel'
}

export function ReportRow({
  report,
  workspace,
  busy,
  onSettle,
}: {
  report: Report
  /** Named where the list spans workspaces. */
  workspace?: string
  busy: boolean
  onSettle: (action: SettleReport['action']) => void
}) {
  const { message, settled } = report
  const gone = 'someone whose account is gone'
  const reporter = report.reporter ? personName(report.reporter) : gone
  const about = report.kind === 'echo' ? 'Echo' : report.about ? personName(report.about) : gone
  return (
    <li className="space-y-2 py-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold">{REPORT_REASON_LABELS[report.reason]}</h3>
        <time className="text-muted text-xs tabular-nums" dateTime={report.at.toISOString()}>
          {formatDateTime(report.at)}
        </time>
      </div>
      <p className="break-words text-secondary">
        {workspace && `${workspace}. `}
        {message?.app
          ? `From ${message.app}, an app. Reported by ${reporter}.`
          : `About ${about}, reported by ${reporter}.`}
      </p>
      {message && (
        <figure className="surface-inset rounded-lg p-3">
          <figcaption className="pb-1 text-muted text-xs">
            {where(message)}, {formatDateTime(message.sentAt)}
          </figcaption>
          <div className="message-text whitespace-pre-wrap break-words">
            <MessageText body={message.body} mentions={message.mentions} />
          </div>
          {message.files.length > 0 && (
            <p className="break-all pt-1 text-muted text-xs">
              Attached: {message.files.join(', ')}
            </p>
          )}
        </figure>
      )}
      {report.note && (
        <p className="whitespace-pre-wrap break-words">
          <span className="text-muted">Note: </span>
          {report.note}
        </p>
      )}
      {settled ? (
        <p className="text-muted text-xs">
          {OUTCOMES[settled.outcome]}
          {settled.by && ` by ${personName(settled.by)}`}, {formatDateTime(settled.at)}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON}
            disabled={busy}
            onClick={() => onSettle('dismiss')}
          >
            Dismiss
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={busy}
            onClick={() => onSettle('dealt_with')}
          >
            Dealt with
          </button>
          {message?.removable && (
            <button
              type="button"
              className={`${BUTTON} btn-outline btn-error`}
              disabled={busy}
              onClick={() => onSettle('remove_message')}
            >
              Remove message
            </button>
          )}
        </div>
      )}
    </li>
  )
}
