/** What a pasted picture is called: a clipboard says nothing about it. Pure. */
const two = (n: number) => String(n).padStart(2, '0')

/** `place`: which of those pasted together it is, from 0. */
export function pastedName(contentType: string, at: Date, place: number): string {
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
  const time = `${two(at.getHours())}.${two(at.getMinutes())}.${two(at.getSeconds())}`
  const extension = /^image\/(\w+)/.exec(contentType)?.[1]?.replace('jpeg', 'jpg')
  const nth = place ? ` (${place + 1})` : ''
  return `Pasted image ${day} ${time}${nth}${extension ? `.${extension}` : ''}`
}
