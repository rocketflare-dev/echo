/** When the agreement covers the app. The server does not check it on sending, so nobody is ever shut out by it. Pure. */
import type { ReadAgreement } from '../server/read'

/** What is asked for: other terms, or another company, ask again. */
export const askedOf = ({ termsVersion, aiCompany }: ReadAgreement) =>
  JSON.stringify([termsVersion, aiCompany])

/**
 * `agreement` is missing while it is asked for, when that failed, and on an older server. `passed` is what they
 * agreed to when the server could not take it: it asks again the next time the app starts.
 */
export const isAsked = (
  agreement: ReadAgreement | undefined,
  { offline, passed }: { offline: boolean; passed: string | null }
): agreement is ReadAgreement =>
  agreement?.needed === true && !offline && passed !== askedOf(agreement)

export const aiWords = (company: string) =>
  `I agree that my messages and documents are sent to ${company}, which powers Echo’s answers and search`
