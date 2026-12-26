/**
 * The marks of a message (`@rocketflare/shared/messages/format`) in place of the Markdown a model slips
 * into, whatever its prompt says. What is written as code is left alone. Pure.
 */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]+`)/

const words = (text: string) =>
  text
    .replace(
      /^[ \t]*#{1,6}[ \t]+(.+?)[ \t]*#*$/gm,
      (_, title: string) => `*${title.replace(/\*+/g, '')}*`
    )
    .replace(/^([ \t]*)[*+][ \t]+(?=\S)/gm, '$1- ')
    .replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, '*$1*')
    .replace(/(?<![\p{L}\p{N}_])__(?=\S)([^\n]*?\S)__(?![\p{L}\p{N}_])/gu, '_$1_')
    .replace(/~~(?=\S)([^\n]*?\S)~~/g, '~$1~')
    .replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, url: string) =>
      label === url ? url : `${label} (${url})`
    )

export const toMarks = (text: string): string =>
  text
    .split(CODE)
    .map((part, i) => (i % 2 ? part.replace(/^```[\w-]+(?=\n)/, '```') : words(part)))
    .join('')
