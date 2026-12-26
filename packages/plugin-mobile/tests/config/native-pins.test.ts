import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'))

describe('the native libraries', () => {
  // The engine is typechecked against its own copies; the app builds with its own.
  it('are the same version for the engine and the app it is laid into', () => {
    const engine = read('package.json')
    const app = read('scaffold/apps/mobile/package.json')
    const native = (name: string) => /^(expo|react-native)/.test(name)
    const pinned = { ...engine.devDependencies, ...engine.peerDependencies }
    for (const name of Object.keys(pinned).filter(native)) {
      expect({ [name]: engine.devDependencies[name] }).toEqual({ [name]: app.dependencies[name] })
      if (engine.peerDependencies[name])
        expect(engine.peerDependencies[name]).toBe(app.dependencies[name])
    }
  })
})

describe('what an app type-checks with its web app', () => {
  // The web app's type check takes in these tests and `scaffold/apps/web`. A phone library reached from
  // one, even for a type, replaces `FormData` and `fetch` in every other file of the app.
  it('reaches no phone library', () => {
    const root = fileURLToPath(new URL('../../', import.meta.url))
    const seen = new Set<string>()
    const phone: string[] = []
    const visit = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const source = readFileSync(file, 'utf8')
      for (const [, name = ''] of source.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) {
        if (/^(expo|react-native)/.test(name)) phone.push(`${file.slice(root.length)}: ${name}`)
        if (!name.startsWith('.')) continue
        const base = fileURLToPath(new URL(name, `file://${file}`))
        const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find(
          path => existsSync(path) && statSync(path).isFile()
        )
        if (found) visit(found)
      }
    }
    for (const folder of ['tests/config', 'scaffold/apps/web']) {
      for (const path of readdirSync(`${root}${folder}`, { recursive: true, encoding: 'utf8' })) {
        if (/\.tsx?$/.test(path)) visit(`${root}${folder}/${path}`)
      }
    }
    for (const entry of [
      'server.ts',
      'testing.ts',
      'web/index.ts',
      'contracts/index.ts',
      'cli/index.ts',
    ]) {
      visit(`${root}src/${entry}`)
    }
    expect(seen.size).toBeGreaterThan(30)
    expect(phone).toEqual([])
  })
})
