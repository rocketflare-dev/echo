import { expect, it } from 'vitest'

// A trial of what a failing check reports, never merged. The token is made up, and built here so no scanner takes it for one.
const madeUp = ['gh', 'p_', 'Planted0', 'x9'.repeat(14)].join('')

it('planted failure in the web app, thrown away after', () => {
  expect(1, `planted-web-131 says the value ${madeUp} was refused`).toBe(2)
})
