/** Text on a touch screen. jsdom applies no media query, so the stylesheet's rule is read. */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve('src/ui/index.css'), 'utf8')
const coarse = css.slice(css.indexOf('@media (pointer: coarse) {'))

describe('touch screens', () => {
  it('R5 small text goes up a step, in rem', () => {
    expect(coarse).toMatch(/--text-sm: 1rem;/)
    expect(coarse).toMatch(/--text-xs: 0\.8125rem;/)
    expect(coarse).toMatch(/body \{\s*font-size: 1rem;/)
    expect(coarse).not.toMatch(/font(-size|size): [\d.]+px/)
  })

  it('R5 every field is 16px, so an iPhone does not zoom, and table cells with it', () => {
    expect(coarse).toMatch(
      /:is\(input, select, textarea, [^)]*\.input, \.select, \.textarea\) \{\s*font-size: 1rem;/
    )
    expect(coarse).toMatch(/\.data-table,[^{]*\{\s*font-size: 1rem;/)
  })

  it('R5 a mouse sees none of it: the sizes are changed there and nowhere else', () => {
    const before = css.slice(0, css.indexOf('@media (pointer: coarse) {'))
    expect(before).not.toMatch(/--text-(sm|xs):/)
  })
})
