/**
 * A message's words as a screen reader should say them: without the marks that only say how they look. The
 * web hides them from a screen reader by drawing them; here a row is said as one piece of text. Pure.
 */
const PAIRS = [
  // A block of code: what is in it, without its fences.
  /^```[^\n`]*\n([\s\S]*?)\n?```$/gm,
  /`([^`\n]+)`/g,
  /\*\*(?=\S)([^\n]*?\S)\*\*/g,
  /~~(?=\S)([^\n]*?\S)~~/g,
  // Within a word they are part of it: `first_last_name`, `2*3*4`.
  /(?<![\p{L}\p{N}*])\*(?=[^\s*])([^\n*]*[^\s*])\*(?![\p{L}\p{N}*])/gu,
  /(?<![\p{L}\p{N}_])_(?=[^\s_])([^\n_]*[^\s_])_(?![\p{L}\p{N}_])/gu,
]
const LINE_MARKS = /^(?:#{1,6}|>)\s+/gm

export const aloud = (text: string): string =>
  PAIRS.reduce((said, mark) => said.replace(mark, '$1'), text.replace(LINE_MARKS, ''))
