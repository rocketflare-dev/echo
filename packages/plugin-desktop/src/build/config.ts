/**
 * What `apps/desktop/desktop.config.ts` holds, and the Tauri configuration made from it. No import
 * but the version and types: `scripts/tauri.ts` loads this in plain Node.
 */
export interface DesktopConfig {
  name: string
  scheme: string
  /** The reverse domain name the system knows the app by. Settle it before the first release. */
  id: string
  /** Of this build. Raise it for each release: the updater compares it. */
  version: string
  /** Where the app is deployed. */
  origin: string
  /** Of the bundled screens: signing in, no connection, an update that has to be made. */
  colors: Record<
    'light' | 'dark',
    { background: string; text: string; muted: string; brand: string; onBrand: string }
  >
  /** Shorter links: `{ '/t/:id': '/tickets/:id' }` makes `acme:t/7` open ticket 7. */
  appLinks?: Record<string, string>
  /** Other sites a page of the app shows in a frame, by origin. Every other site opens in the browser. */
  frames?: readonly string[]
  /** Automatic updates: off without it. */
  updates?: {
    /** The https address of `latest.json`. */
    url: string
    /** What `tauri signer generate` printed. Its private half stays with whoever builds. */
    publicKey: string
  }
  /** Where to get the newest app, for someone whose app cannot update itself. */
  downloadUrl?: string
}

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/

/** Why a build with this config would not work, one line each. */
export function configProblems({ id, version, origin, scheme, updates }: DesktopConfig): string[] {
  const problems: string[] = []
  if (!/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(id))
    problems.push(`id "${id}" is not like com.example.app`)
  else if (id.endsWith('.app'))
    problems.push(`id "${id}" must not end in .app, which macOS uses for the bundle`)
  if (!/^\d+\.\d+\.\d+$/.test(version)) problems.push(`version "${version}" is not like 1.2.0`)
  if (!/^[a-z][a-z0-9+.-]*$/.test(scheme))
    problems.push(`scheme "${scheme}" is not lower case letters and digits`)
  let normal: string | null = null
  try {
    normal = new URL(origin).origin
  } catch {}
  if (normal !== origin)
    problems.push(`origin "${origin}" is not an address alone, like https://app.example.com`)
  else if (!origin.startsWith('https:') && !LOCAL.test(origin))
    problems.push(
      `origin "${origin}" is not https, which only a server on this machine may do without`
    )
  if (updates && !updates.url.startsWith('https:'))
    problems.push('updates.url is not an https address')
  return problems
}

/** What is merged over `src-tauri/tauri.conf.json`. `clientApi`: the version the app says it speaks. */
export function tauriConfig(config: DesktopConfig, clientApi: string, { debug = false } = {}) {
  const {
    name,
    scheme,
    id,
    version,
    origin,
    colors,
    appLinks = {},
    frames = [],
    updates,
    downloadUrl,
  } = config
  return {
    productName: name,
    version,
    identifier: id,
    app: {
      security: {
        capabilities: [
          'screens',
          {
            identifier: 'page',
            description: 'The one thing a page of the app may ask of the window it is in.',
            local: false,
            windows: ['main', 'page-*'],
            remote: { urls: [origin] },
            permissions: ['allow-bridge'],
          },
        ],
      },
    },
    bundle: {
      createUpdaterArtifacts: updates !== undefined && !debug,
      // macOS lets a packaged app load plain http only where it is told to.
      ...(origin.startsWith('http:') && {
        macOS: { exceptionDomain: new URL(origin).hostname },
      }),
    },
    plugins: {
      'deep-link': { desktop: { schemes: [scheme] } },
      updater: {
        endpoints: updates ? [updates.url] : [],
        pubkey: updates?.publicKey ?? '',
        windows: { installMode: 'passive' },
      },
      desktop: {
        name,
        scheme,
        origin,
        clientApi,
        colors,
        appLinks: Object.entries(appLinks),
        frames,
        updates: updates !== undefined,
        downloadUrl: downloadUrl ?? null,
      },
    },
  }
}
