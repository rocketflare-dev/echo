/**
 * The policies of whoever runs this copy of Echo, and each person's agreement to them.
 *
 *   GET  /api/policies              signed out too → `policiesSchema`
 *   GET  /api/messaging/agreement   → `agreementSchema`
 *   PUT  /api/messaging/agreement   `agreeSchema` → `agreementSchema`; 409 `agreement_changed` when it names
 *                                   other terms or another company than are asked for now
 *   GET  /api/messaging/agreement/setting   owners and admins → `agreementSettingSchema`
 *   PUT  /api/messaging/agreement/setting   `setAgreementSettingSchema` → `agreementSettingSchema`;
 *                                           409 `terms_needed` to ask with no terms link
 *
 * - The deployment's addresses are its settings, blank by default: a copy that someone else runs never points at ours.
 *   The sign-in page and the apps link to them,
 *   and every workspace starts with them
 * - Owners and admins may give their workspace links of its own, which its people see instead. **Where there is a terms
 *   link, either's, people are asked to agree**, unless an owner or admin turns it off. What was agreed is kept
 * - A person agrees once in each workspace, to the terms and, apart, to their messages and documents being
 *   sent to the AI company named. Another terms link, a new
 *   `TERMS_VERSION` where the link is the deployment's own, or another company, asks again
 * - The screens ask. Sending does not check it: phones that have the app from before this must keep working
 */
import { z } from 'zod'

const webAddress = z.preprocess(
  value => (value === '' ? undefined : value),
  z.url({ protocol: /^https?$/ }).optional()
)

export const policiesConfigShape = {
  PRIVACY_POLICY_URL: webAddress,
  TERMS_URL: webAddress,
  /** Where someone without the app can ask for their account to be deleted. */
  DELETE_ACCOUNT_URL: webAddress,
  /** Changing it asks everyone to agree again: the date of the terms. */
  TERMS_VERSION: z.string().trim().max(40).default(''),
}

const link = z.string().nullable()
export const policiesSchema = z.object({
  privacyUrl: link,
  termsUrl: link,
  deleteAccountUrl: link,
})
export type Policies = z.infer<typeof policiesSchema>

export const agreementSchema = z.object({
  policies: policiesSchema,
  /** The person has something to agree to before they go on. */
  needed: z.boolean(),
  /** They have agreed here before, to something else: older terms, or another company. */
  agreedBefore: z.boolean(),
  termsVersion: z.string(),
  /** The company that answers and indexes here, as people know it: "Cloudflare", "Anthropic". */
  aiCompany: z.string(),
})
export type Agreement = z.infer<typeof agreementSchema>

/** Both are asked for by name, so what is recorded is what the person was shown. */
export const agreeSchema = z.object({
  termsVersion: z.string().max(40),
  aiCompany: z.string().min(1).max(200),
  terms: z.literal(true),
  ai: z.literal(true),
})
export type Agree = z.infer<typeof agreeSchema>

const ownLink = z
  .url({ protocol: /^https?$/, error: 'Enter a web address, starting https://' })
  .max(500)

/** Each is left as it is when absent; `null` takes a link away. */
export const setAgreementSettingSchema = z.object({
  asks: z.boolean().optional(),
  privacyUrl: ownLink.nullable().optional(),
  termsUrl: ownLink.nullable().optional(),
})
export type SetAgreementSetting = z.infer<typeof setAgreementSettingSchema>

export const agreementSettingSchema = z.object({
  /** People here are asked to agree before they use the workspace. Never without a terms link. */
  asks: z.boolean(),
  /** The workspace's own links. */
  privacyUrl: z.string().nullable(),
  termsUrl: z.string().nullable(),
  /** The deployment's, used where the workspace has none. */
  defaults: z.object({ privacyUrl: z.string().nullable(), termsUrl: z.string().nullable() }),
})
export type AgreementSetting = z.infer<typeof agreementSettingSchema>
