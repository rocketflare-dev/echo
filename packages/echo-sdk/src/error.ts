/**
 * What went wrong. `code` is Echo's own (`app_key_refused`, `channel_needed`, `channel_refused`,
 * `thread_missing`…), or one of this package's: `bad_url`, `bad_key`, `bad_input`, `timeout`, `network`,
 * `redirect`, `bad_response`, `http_<status>`. It never holds the key.
 */
export class EchoError extends Error {
  readonly code: string
  /** The HTTP status, or 0 when there was no answer. */
  readonly status: number
  /** Trying again later may work. */
  readonly retryable: boolean

  constructor(message: string, code: string, status = 0, retryable = false) {
    super(message)
    this.name = 'EchoError'
    this.code = code
    this.status = status
    this.retryable = retryable
  }
}
