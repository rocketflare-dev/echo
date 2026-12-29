import { formatDate } from '@rocketflare/kit-sdk/ui-kit'

/** `2027-01-01` as the reader's own calendar has it, and not as midnight somewhere else. */
export const dayInWords = (day: string) => formatDate(new Date(`${day}T00:00`))
