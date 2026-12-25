/** Whether a refusal is the day's spending limit (`ai_budget_exceeded`), and whose. Pure. */
export type Limit = 'workspace' | 'person'

export function limitOf(error: unknown): Limit | null {
  if (!error || typeof error !== 'object') return null
  const { code, details } = error as { code?: unknown; details?: { scope?: unknown } }
  if (code !== 'ai_budget_exceeded') return null
  return details?.scope === 'chat_user' ? 'person' : 'workspace'
}
