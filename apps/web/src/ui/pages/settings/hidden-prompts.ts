/**
 * Prompt keys left out of Settings → Prompts and Agent models, because Echo never uses them: the
 * knowledge feature flags are off, and nothing calls the decisions fallback. A list of what to
 * hide, so a new prompt appears by itself. Take a key out when its feature is turned on. A key
 * with an override or a model assignment is still shown, so that it can be reset.
 */
export const HIDDEN_PROMPT_KEYS: ReadonlySet<string> = new Set([
  'agent-decide',
  'knowledge-extract',
  'knowledge-context',
  'knowledge-decide',
  'evals-judge',
])
