/** `mobile doctor`: each check over facts written by hand, so no Android SDK is needed. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { report, runMobileDoctor } from '../../src/cli/index'
import { type Facts, runChecks, SIGNING_PROPERTIES } from '../../src/doctor/checks'
import { findRoot, readFacts } from '../../src/doctor/facts'
import { type Lockfile, reachable } from '../../src/doctor/lockfile'

const expoList = {
  react: '19.3.0',
  'react-dom': '19.3.0',
  'react-native': '0.88.2',
  'react-native-worklets': '0.13.3',
  'react-native-reanimated': '4.7.1',
  'react-native-gesture-handler': '~3.3.0',
  'react-native-webview': '14.0.1',
  'expo-constants': '~58.0.16',
}

/** An app that asks for `versions`, where reanimated brings worklets in as its peer. */
function lockfile(versions: Record<string, string>, worklets = '0.13.3'): Lockfile {
  const entries = Object.entries(versions)
  return {
    importers: {
      'apps/mobile': {
        dependencies: Object.fromEntries([
          [
            '@rocketflare/kit-ui',
            { specifier: 'workspace:*', version: 'link:../../packages/kit-ui' },
          ],
          ...entries.map(([name, version]) => [
            name,
            {
              specifier: version,
              version:
                name === 'react-native-reanimated'
                  ? `${version}(react-native-worklets@${worklets})`
                  : version,
            },
          ]),
        ]),
      },
      // The web app's React, which Expo's bundler never gives the phone.
      'packages/kit-ui': {
        devDependencies: { react: { specifier: '^19.3.1', version: '19.3.1' } },
      },
    },
    snapshots: Object.fromEntries(
      entries.map(([name, version]) =>
        name === 'react-native-reanimated'
          ? [
              `${name}@${version}(react-native-worklets@${worklets})`,
              { dependencies: { 'react-native-worklets': worklets } },
            ]
          : [`${name}@${version}`, {}]
      )
    ),
  }
}

const versions = {
  react: '19.3.0',
  'react-dom': '19.3.0',
  'react-native': '0.88.2',
  'react-native-worklets': '0.13.3',
  'react-native-reanimated': '4.7.1',
  'expo-constants': '58.0.17',
}
const declared = { ...versions, 'expo-constants': '~58.0.16' }

const good: Facts = {
  kit: { version: '1.18.0', wants: '>=1.18.0 <2' },
  manifest: { dependencies: declared },
  lockfile: lockfile(versions),
  installed: lockfile(versions),
  expoList,
  node: { version: '26.13.0', wants: [{ by: 'Expo', range: '^22.13.0 || ^24.3.0 || >=26' }] },
  java: { version: '17.0.21.1', from: 'JAVA_HOME' },
  android: {
    home: 'ok',
    platforms: ['android-37.0'],
    buildTools: ['36.0.0', '37.0.0'],
    wants: { compileSdk: '37', buildTools: '37.0.0' },
  },
  config: {
    value: {
      scheme: 'acmecrm',
      icon: './assets/icon.png',
      android: { package: 'com.acme.crm', adaptiveIcon: { foregroundImage: './assets/front.png' } },
      extra: { origin: 'https://app.acme.com' },
    },
  },
  schemes: { server: 'acmecrm', app: 'acmecrm' },
  links: {
    verifiedOrigins: ['https://app.acme.com', 'https://staging.acme.com'],
    origin: 'https://app.acme.com',
    ids: { android: 'com.acme.crm', ios: 'com.acme.crm', appleTeam: 'ABCDE12345' },
    stale: [],
  },
  images: { './assets/icon.png': true, './assets/front.png': true },
  signing: { set: [...SIGNING_PROPERTIES], storeFileExists: true, releaseUsesDebugKey: false },
}

const problems = (change: Partial<Facts>, id: string) =>
  runChecks({ ...good, ...change }).find(c => c.id === id)?.problems ?? []
const wrong = (change: Partial<Facts>, id: string) => problems(change, id).map(p => p.wrong)
const value = 'value' in good.config ? good.config.value : {}

it('passes a machine and an app that are ready, versions first', () => {
  const checks = runChecks(good)
  expect(checks.flatMap(c => c.problems)).toEqual([])
  expect(checks.map(c => c.id)).toEqual([
    ...['kit', 'native-versions', 'react', 'node', 'jdk', 'android-sdk'],
    ...['identity', 'sign-in', 'verified-link', 'icons', 'signing'],
  ])
})

describe('the kit', () => {
  const kit = (version: string | null, wants: string | null = '>=1.18.0 <2') =>
    wrong({ kit: { version, wants } }, 'kit')

  it.each(['1.17.0', '1.17.9', '2.0.0'])('refuses %s', version => {
    expect(kit(version)).toEqual([expect.stringContaining(`on kit ${version}`)])
  })

  it('takes the first with native sign-in, and later ones', () => {
    expect([kit('1.18.0'), kit('1.20.3')]).toEqual([[], []])
  })

  it('does not pass what it cannot read', () => {
    expect(kit(null)).toHaveLength(1)
    expect(kit('1.18.0', null)).toHaveLength(1)
  })

  it('has the range this plugin ships', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../plugin.json', import.meta.url), 'utf8')
    ) as { kit: string }
    expect(kit('1.17.0', manifest.kit)).toHaveLength(1)
    expect(kit('1.18.0', manifest.kit)).toEqual([])
  })
})

describe('native library versions', () => {
  it('refuses a declared version Expo does not list, and what it resolved to', () => {
    const found = problems(
      {
        manifest: { dependencies: { ...declared, 'react-native-worklets': '0.15.0' } },
        lockfile: lockfile({ ...versions, 'react-native-worklets': '0.15.0' }),
        installed: null,
      },
      'native-versions'
    )
    expect(found.map(p => p.wrong)).toEqual([
      'react-native-worklets is declared as 0.15.0; this Expo SDK is built for 0.13.3.',
      'react-native-worklets resolves to 0.15.0; this Expo SDK is built for 0.13.3.',
    ])
    expect(found[0]?.fix).toBe(
      'Set "react-native-worklets": "0.13.3" in apps/mobile/package.json, then pnpm install'
    )
  })

  it('finds a peer pnpm added by itself', () => {
    const { 'react-native-worklets': _, ...rest } = versions
    const lock = lockfile(rest, '0.15.0')
    lock.snapshots = { ...lock.snapshots, 'react-native-worklets@0.15.0': {} }
    expect(
      problems(
        { manifest: { dependencies: rest }, lockfile: lock, installed: lock },
        'native-versions'
      )
    ).toEqual([
      {
        wrong:
          'react-native-worklets resolves to 0.15.0, brought in by react-native-reanimated; this Expo SDK is built for 0.13.3.',
        fix: 'Set "react-native-worklets": "0.13.3" in apps/mobile/package.json, then pnpm install',
      },
    ])
  })

  it('asks for an override when the pin is right and something else still wins', () => {
    const lock = lockfile(versions, '0.15.0')
    const [first] = problems({ lockfile: lock, installed: lock }, 'native-versions')
    expect(first?.fix).toMatch(/^Add "react-native-worklets": "0\.13\.3" to "overrides"/)
  })

  it('refuses a range that could move past the list, though it resolves well today', () => {
    const manifest = { dependencies: { ...declared, 'react-native-reanimated': '^4.7.1' } }
    expect(wrong({ manifest }, 'native-versions')).toEqual([
      'react-native-reanimated is declared as ^4.7.1; this Expo SDK is built for 4.7.1.',
    ])
  })

  it("holds React Native's Metro config to React Native's version", () => {
    const manifest = {
      dependencies: declared,
      devDependencies: { '@react-native/metro-config': '0.89.1' },
    }
    expect(wrong({ manifest }, 'native-versions')).toEqual([
      '@react-native/metro-config is declared as 0.89.1; this Expo SDK is built for 0.88.2.',
    ])
  })

  it('checks a native library that only a linked package brings', () => {
    const lock = lockfile(versions)
    const ui = lock.importers?.['packages/kit-ui']
    if (ui) ui.dependencies = { 'react-native-webview': { specifier: '*', version: '15.0.0' } }
    expect(wrong({ lockfile: lock, installed: lock }, 'native-versions')).toEqual([
      'react-native-webview resolves to 15.0.0, brought in by @rocketflare/kit-ui; this Expo SDK is built for 14.0.1.',
    ])
  })

  it('says when node_modules is behind the lockfile, or nothing can be read', () => {
    const older = lockfile({ ...versions, 'react-native-webview': '14.0.1' })
    expect(wrong({ installed: older }, 'native-versions')).toEqual([
      'node_modules is not what pnpm-lock.yaml says.',
    ])
    expect(wrong({ manifest: null }, 'native-versions')).toEqual([
      'There is no apps/mobile/package.json.',
    ])
    expect(wrong({ expoList: null }, 'native-versions')).toEqual([
      'Expo is not installed in apps/mobile.',
    ])
    expect(wrong({ lockfile: { importers: {} } }, 'native-versions')).toHaveLength(1)
  })
})

describe('one React', () => {
  it("refuses a second one in the app, and ignores the web app's behind a link", () => {
    const lock = lockfile({ ...versions, 'react-dom': '19.3.1' })
    expect(wrong({ lockfile: lock, installed: lock }, 'react')).toEqual([
      'react-dom 19.3.1 is installed; Expo needs 19.3.0.',
    ])
    expect(reachable(good.lockfile as Lockfile, 'apps/mobile')).toContainEqual({
      ...{ name: 'react', version: '19.3.1', via: ['@rocketflare/kit-ui'], linked: true },
    })
  })

  it('wants both declared', () => {
    const { 'react-dom': _, ...rest } = declared
    expect(wrong({ manifest: { dependencies: rest } }, 'react')).toEqual([
      'react-dom is not declared, so pnpm picks a newer one.',
    ])
  })
})

describe('this machine', () => {
  it('Node', () => {
    const node = { version: '20.1.0', wants: good.node.wants }
    expect(wrong({ node }, 'node')).toEqual([
      'Node is 20.1.0; Expo needs ^22.13.0 || ^24.3.0 || >=26.',
    ])
  })

  it.each([
    [{ version: '21.0.2', from: 'PATH' }, 'The JDK (from PATH) is 21.0.2; the build needs 17.'],
    [
      { version: '1.8.0_392', from: 'JAVA_HOME' },
      'The JDK (from JAVA_HOME) is 1.8.0_392; the build needs 17.',
    ],
    [{ version: null, from: 'JAVA_HOME' }, 'JAVA_HOME has no working java.'],
    [{ version: null, from: 'PATH' }, 'No java was found.'],
  ] as const)('JDK %o', (java, expected) => {
    expect(wrong({ java }, 'jdk')).toEqual([expected])
  })

  it('the Android SDK, with the command that installs what is missing', () => {
    const android = (change: Partial<Facts['android']>) =>
      problems({ android: { ...good.android, ...change } }, 'android-sdk')
    expect(android({ home: 'unset' })).toHaveLength(1)
    expect(android({ home: 'missing' })).toHaveLength(1)
    expect(android({ platforms: ['android-36'], buildTools: ['36.0.0'] }).map(p => p.fix)).toEqual([
      'sdkmanager "platforms;android-37.0"',
      'sdkmanager "build-tools;37.0.0"',
    ])
    const older = { compileSdk: '36', buildTools: '36.0.0' }
    expect(android({ platforms: ['android-36'], wants: older })).toEqual([])
    expect(android({ platforms: [], wants: older })[0]?.fix).toBe(
      'sdkmanager "platforms;android-36"'
    )
  })
})

describe('the app', () => {
  const config = (change: object): Partial<Facts> => ({
    config: { value: { ...value, ...change } },
  })

  it.each([
    ['nothing set', { android: undefined, scheme: undefined, extra: undefined }, 3],
    [
      'placeholders',
      {
        android: { package: 'com.example.app' },
        scheme: 'example',
        extra: { origin: 'https://app.example.com' },
      },
      3,
    ],
    ['an id with one part', { android: { package: 'acme' } }, 1],
    ['a scheme with a capital', { scheme: 'AcmeCrm' }, 1],
    ['an origin with a path', { extra: { origin: 'https://app.acme.com/' } }, 1],
    ['an origin over plain http', { extra: { origin: 'http://app.acme.com' } }, 1],
    ['a development server', { extra: { origin: 'http://localhost:3000' } }, 0],
    ['a name that only contains the word', { android: { package: 'com.counterexamples.app' } }, 0],
  ])('identity: %s', (_name, change, count) => {
    expect(problems(config(change), 'identity')).toHaveLength(count)
  })

  it('identity: a config Expo cannot read is said once', () => {
    const broken: Partial<Facts> = { config: { error: 'SyntaxError' } }
    expect(wrong(broken, 'identity')).toEqual(["Expo cannot read the app's config: SyntaxError"])
    expect(wrong(broken, 'icons')).toEqual([])
  })

  it.each([
    ['the server knows another', { schemes: { server: 'acme', app: 'acmecrm' } }, 1],
    ['the app is built with another', config({ scheme: 'acme' }), 1],
    ['it is one of several', config({ scheme: ['acmecrm', 'acme'] }), 1],
    ['a file does not load', { schemes: { error: 'SyntaxError' } }, 1],
    ['Expo cannot read its config', { config: { error: 'SyntaxError' } }, 0],
  ] as [string, Partial<Facts>, number][])('the return link: %s', (_name, change, count) => {
    expect(problems(change, 'sign-in')).toHaveLength(count)
  })

  it.each([
    ['none is set', { verifiedOrigins: [] }, 1],
    [
      'an origin with a path',
      { verifiedOrigins: ['https://app.acme.com/x', 'https://app.acme.com'] },
      1,
    ],
    [
      'one over http',
      { verifiedOrigins: ['http://localhost:3000'], origin: 'http://localhost:3000' },
      1,
    ],
    ['a build for a server that is not listed', { origin: 'https://other.acme.com' }, 1],
    ['no id to claim it with', { ids: { android: 'com.acme.crm', ios: 'com.acme.crm' } }, 1],
    ['files that say something else', { stale: ['a', 'b'] }, 2],
  ] as [string, object, number][])('the verified link: %s', (_name, change, count) => {
    const links = { ...good.links, ...change } as Facts['links']
    expect(problems({ links }, 'verified-link')).toHaveLength(count)
    const status = (release: boolean) =>
      runChecks({ ...good, links }, { release }).find(c => c.id === 'verified-link')?.status
    expect([status(false), status(true)]).toEqual(['warning', 'failed'])
  })

  it('icons: none, and one that is not there', () => {
    expect(
      wrong({ ...config({ icon: undefined, android: {} }), images: {} }, 'icons')
    ).toHaveLength(2)
    expect(wrong({ images: { './assets/icon.png': false } }, 'icons')).toEqual([
      'The icon ./assets/icon.png does not exist.',
    ])
  })

  it('signing: names what is missing and never a value', () => {
    const signing = (change: Partial<Facts['signing']>) =>
      wrong({ signing: { ...good.signing, ...change } }, 'signing')
    expect(signing({ set: ['MOBILE_UPLOAD_KEY_ALIAS'] })).toEqual([
      'Not set: MOBILE_UPLOAD_STORE_FILE, MOBILE_UPLOAD_STORE_PASSWORD, MOBILE_UPLOAD_KEY_PASSWORD.',
    ])
    expect(signing({ storeFileExists: false })).toHaveLength(1)
    expect(signing({ releaseUsesDebugKey: true })).toHaveLength(1)
    expect(signing({ releaseUsesDebugKey: null })).toEqual([])
  })
})

it('an unsigned release is a warning until a release is asked about; nothing else is', () => {
  const unsigned = { ...good, signing: { ...good.signing, set: [] } }
  const status = (facts: Facts, id: string, release?: boolean) =>
    runChecks(facts, { release }).find(c => c.id === id)?.status
  expect(status(unsigned, 'signing')).toBe('warning')
  expect(status(unsigned, 'signing', true)).toBe('failed')
  expect(status(good, 'signing', true)).toBe('ok')
  expect(status({ ...good, manifest: null }, 'native-versions')).toBe('failed')
  expect(report(runChecks(unsigned))).toContain('⚠ Release signing (warning')
  expect(report(runChecks(unsigned, { release: true }))).toContain('✖ Release signing\n')
})

describe('the command', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'mobile-doctor-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))
  const secret = 'hunter2-not-to-be-printed'
  mkdirSync(path.join(root, 'apps/mobile/src'), { recursive: true })
  mkdirSync(path.join(root, 'gradle'))
  writeFileSync(path.join(root, 'pnpm-lock.yaml'), 'importers: {}\n')
  writeFileSync(
    path.join(root, 'gradle/gradle.properties'),
    `MOBILE_UPLOAD_STORE_FILE=/nowhere/${secret}.jks\nMOBILE_UPLOAD_STORE_PASSWORD=${secret}\n`
  )

  const run = async () => {
    const printed: unknown[] = []
    const out = {
      json: true,
      data: (raw: unknown, human: () => string) => printed.push(raw, human()),
      text: (line: string) => printed.push(line),
      line: () => {},
    }
    const env = { GRADLE_USER_HOME: path.join(root, 'gradle'), PATH: '' }
    const ready = await runMobileDoctor({ out } as never, {
      cwd: path.join(root, 'apps/mobile/src'),
      env,
    })
    return { ready, printed }
  }

  it('finds the checkout from a folder inside it', () => {
    expect(findRoot(path.join(root, 'apps/mobile/src'))).toBe(root)
  })

  it('answers false on an empty checkout, with a fix for everything and no secret', async () => {
    const { ready, printed } = await run()
    expect(ready).toBe(false)
    const [raw] = printed as [{ ok: boolean; checks: { problems: { fix: string }[] }[] }]
    expect(raw.ok).toBe(false)
    expect(raw.checks.flatMap(c => c.problems).every(p => p.fix.length > 0)).toBe(true)
    expect(JSON.stringify(printed)).not.toContain(secret)
  })

  it('reads the kit, and the scheme each side uses', async () => {
    const app = path.join(root, 'apps/mobile')
    writeFileSync(path.join(root, '.rocketflare.json'), '{"kit":{"version":"1.17.0"}}')
    mkdirSync(path.join(root, 'packages/plugin-mobile'), { recursive: true })
    writeFileSync(path.join(root, 'packages/plugin-mobile/plugin.json'), '{"kit":">=1.18.0 <2"}')
    writeFileSync(path.join(app, 'identity.ts'), "export const identity = { scheme: 'one' }\n")
    writeFileSync(path.join(app, 'mobile.config.ts'), "export const mobile = { scheme: 'two' }\n")
    const facts = await readFacts(root, {})
    expect(facts.kit).toEqual({ version: '1.17.0', wants: '>=1.18.0 <2' })
    expect(facts.schemes).toEqual({ server: 'one', app: 'two' })
  })

  it('prints one line for a check that passes', () => {
    expect(report(runChecks(good)).split('\n')).toHaveLength(11)
  })
})
