/** Whose address signs in with a password. Light: the sign-in route asks it about every address. */
import type { PluginConfig } from '@rocketflare/kit-sdk/types'
import { REVIEWER_PASSWORD_MIN, reviewerConfigShape } from '@rocketflare/shared/reviewer/index'
import { z } from 'zod'

function reviewerOf(config: PluginConfig): { email: string; password: string } | null {
  const { REVIEWER_EMAIL, REVIEWER_PASSWORD } = z.object(reviewerConfigShape).parse(config)
  if (!REVIEWER_EMAIL || !REVIEWER_PASSWORD) return null
  if (REVIEWER_PASSWORD.length < REVIEWER_PASSWORD_MIN) return null
  return { email: REVIEWER_EMAIL, password: REVIEWER_PASSWORD }
}

export const isReviewer = (config: PluginConfig, email: string): boolean =>
  reviewerOf(config)?.email === email.trim().toLowerCase()

const digest = async (text: string) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))

/** Compared as digests, every byte of them, so the time taken says nothing of how close a guess was. */
export async function isReviewersPassword(
  config: PluginConfig,
  input: { email: string; password: string }
): Promise<boolean> {
  const reviewer = reviewerOf(config)
  if (!reviewer || reviewer.email !== input.email) return false
  const [given, wanted] = await Promise.all([digest(input.password), digest(reviewer.password)])
  return given.reduce((differs, byte, i) => differs | (byte ^ (wanted[i] ?? 0)), 0) === 0
}
