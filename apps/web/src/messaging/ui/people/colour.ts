/** How many `--person-N` fills `ui/theme.css` declares. */
export const PERSON_COLOURS = 8

/** Which fill is this person's, 1 to 8: from the id alone, so it is the same everywhere and always. */
export function personColour(id: string): number {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) >>> 0
  return (hash % PERSON_COLOURS) + 1
}
