/** The Tauri configuration made from `desktop.config.ts`. */
import { describe, expect, it } from 'vitest'
import { configProblems, type DesktopConfig, tauriConfig } from '../../src/build/config'
import { type Latest, merged, platformOf, publishedName } from '../../src/build/release'

const palette = { background: '#fff', text: '#000', muted: '#666', brand: '#05a', onBrand: '#fff' }
const config: DesktopConfig = {
  name: 'Acme',
  scheme: 'acme',
  id: 'com.acme.desktop',
  version: '1.2.0',
  origin: 'https://app.acme.test',
  colors: { light: palette, dark: palette },
}
const updates = { url: 'https://acme.test/latest.json', publicKey: 'key' }

describe('a page of the web app', () => {
  it('may ask one thing, and only from the origin', () => {
    const [, page] = tauriConfig(config, '1.0.0').app.security.capabilities
    expect(page).toMatchObject({
      local: false,
      remote: { urls: [config.origin] },
      permissions: ['allow-bridge'],
    })
  })
})

describe('a build', () => {
  it('has updates only where they are set up, and signs none while testing', () => {
    expect(tauriConfig(config, '1.0.0').bundle.createUpdaterArtifacts).toBe(false)
    expect(tauriConfig({ ...config, updates }, '1.0.0').bundle.createUpdaterArtifacts).toBe(true)
    expect(
      tauriConfig({ ...config, updates }, '1.0.0', { debug: true }).bundle.createUpdaterArtifacts
    ).toBe(false)
  })

  it('may use plain http only with a server on this machine', () => {
    expect(tauriConfig(config, '1.0.0').bundle).not.toHaveProperty('macOS')
    const local = { ...config, origin: 'http://localhost:3000' }
    expect(tauriConfig(local, '1.0.0').bundle).toHaveProperty('macOS.exceptionDomain', 'localhost')
  })

  it('is refused with a setting that would not work', () => {
    expect(configProblems({ ...config, updates })).toEqual([])
    const wrong: Partial<DesktopConfig>[] = [
      { id: 'acme' },
      { id: 'com.acme.app' },
      { version: '1.2' },
      { scheme: 'Acme' },
      { origin: 'https://app.acme.test/' },
      { origin: 'http://app.acme.test' },
      { origin: 'http://localhost.evil.test' },
      { updates: { ...updates, url: 'http://acme.test/latest.json' } },
    ]
    for (const part of wrong) {
      expect(configProblems({ ...config, ...part }), JSON.stringify(part)).toHaveLength(1)
    }
  })
})

describe('an update', () => {
  it.each([
    ['Acme.app.tar.gz', 'aarch64', 'darwin-aarch64-app', 'acme-1.2.0-darwin-aarch64.app.tar.gz'],
    [
      'Acme_1.2.0_x64-setup.exe',
      'x86_64',
      'windows-x86_64-nsis',
      'acme-1.2.0-windows-x86_64-setup.exe',
    ],
    ['Acme_1.2.0_amd64.deb', 'x86_64', 'linux-x86_64-deb', 'acme-1.2.0-linux-x86_64.deb'],
  ])('%s', (file, arch, platform, name) => {
    expect(platformOf(file, arch)).toBe(platform)
    expect(publishedName(file, 'acme', '1.2.0', arch)).toBe(name)
  })

  it('keeps what another machine built of the same version, and drops an older one', () => {
    const of = (version: string, platform: string): Latest => ({
      version,
      pub_date: '',
      platforms: { [platform]: { url: platform, signature: 's' } },
    })
    const mac = of('1.2.0', 'mac')
    expect(Object.keys(merged(mac, of('1.2.0', 'linux')).platforms)).toEqual(['mac', 'linux'])
    expect(Object.keys(merged(mac, of('1.3.0', 'linux')).platforms)).toEqual(['linux'])
    expect(platformOf('Acme.dmg', 'aarch64')).toBeNull()
  })
})
