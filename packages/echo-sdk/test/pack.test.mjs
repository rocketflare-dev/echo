// The packed file, as somebody else gets it: built, packed, installed in an empty project, imported by
// Node and type-checked there under `strict` with no DOM library.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc')
const typeRoots = dirname(dirname(require.resolve('@types/node/package.json')))

const run = (command, args, cwd) => {
  try {
    return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: 'pipe' })
  } catch (error) {
    throw new Error(`${command} ${args.join(' ')}\n${error.stdout}${error.stderr}`)
  }
}

test('R9 the packed package installs, imports and type-checks on its own', () => {
  const dir = mkdtempSync(join(tmpdir(), 'echo-sdk-'))
  try {
    run(process.execPath, ['-e', "fs.rmSync('dist',{recursive:true,force:true})"], root)
    run(process.execPath, [tsc, '-p', 'tsconfig.build.json'], root)
    run('pnpm', ['pack', '--pack-destination', dir], root)
    const packed = readdirSync(dir).find(file => file.endsWith('.tgz'))
    assert.ok(packed)

    writeFileSync(
      join(dir, 'package.json'),
      '{ "name": "consumer", "private": true, "type": "module" }'
    )
    run('npm', ['install', '--offline', '--no-audit', '--no-fund', `./${packed}`], dir)

    writeFileSync(
      join(dir, 'use.mjs'),
      `import { card, createEcho, EchoError, escape } from '@rocketflare/echo'
let sent
const echo = createEcho({
  url: 'https://echo.example/',
  key: 'k',
  fetch: async (url, init) => {
    sent = [url, JSON.parse(init.body)]
    return Response.json({ id: 'i', url: 'u', created: true, notified: false }, { status: 201 })
  },
})
await echo.post({ card: card('Hi').status('Up', 'good'), text: escape('*a*') })
console.log(JSON.stringify([sent, typeof EchoError]))
`
    )
    assert.deepEqual(JSON.parse(run(process.execPath, ['use.mjs'], dir)), [
      [
        'https://echo.example/api/hooks/messaging/apps/v1/messages',
        { card: { title: 'Hi', status: { label: 'Up', tone: 'good' } }, text: '\\*a\\*' },
      ],
      'function',
    ])

    writeFileSync(
      join(dir, 'use.ts'),
      `import { card, createEcho, EchoError, type Posted } from '@rocketflare/echo'
const echo = createEcho({ url: 'https://echo.example', key: 'k', fetch })
export const posted: Promise<Posted> = echo.post({ card: card('Hi').field('a', 'b') })
export const code = (error: unknown) => (error instanceof EchoError ? error.code : undefined)
`
    )
    const options = ['--strict', '--noEmit', '--target', 'es2022', '--lib', 'es2022']
    run(
      process.execPath,
      [
        tsc,
        ...options,
        '--module',
        'nodenext',
        '--types',
        'node',
        '--typeRoots',
        typeRoots,
        'use.ts',
      ],
      dir
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
