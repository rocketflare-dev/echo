/** What went wrong with a request. Apart from `./api`, which needs a device. */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    /** A 404 for the address itself, not for what was asked of it: this server has no such route. */
    readonly unknownRoute = false
  ) {
    super(message)
  }
}

/** No answer at all: no network, or no server there. */
export class OfflineError extends Error {
  constructor() {
    super('No connection. Check your network and try again.')
  }
}

export const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'Something went wrong. Try again.'

/** Told how one request ended, so that who is signed in and what is reachable stay known. */
export interface Watch {
  refused(): void
  offline(): void
  answered(): void
}
