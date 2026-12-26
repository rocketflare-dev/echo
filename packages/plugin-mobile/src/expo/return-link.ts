/** No import from Expo, not even a type: the web app's type check reaches this through a test. */
import { RETURN_PATH } from '../contracts/return-link.ts'

interface Links {
  android?: {
    intentFilters?: {
      action: string
      autoVerify?: boolean
      category?: string | string[]
      data?: object | object[]
    }[]
  }
  ios?: { associatedDomains?: string[] }
}

/**
 * Claims the verified return link for this app, in a build for that server. Android asks the server
 * whether the claim is true when the app is installed, Apple's own servers ask for an iPhone
 * (`mobile links` writes what they are told).
 */
export function withVerifiedReturn<C extends Links>(
  config: C,
  app: { origin: string; verifiedOrigins?: readonly string[] }
): C {
  if (!app.verifiedOrigins?.includes(app.origin)) return config
  const { host, hostname } = new URL(app.origin)
  return {
    ...config,
    android: {
      ...config.android,
      intentFilters: [
        ...(config.android?.intentFilters ?? []),
        {
          action: 'VIEW',
          autoVerify: true,
          category: ['BROWSABLE', 'DEFAULT'],
          data: [{ scheme: 'https', host: hostname, path: RETURN_PATH }],
        },
      ],
    },
    ios: {
      ...config.ios,
      associatedDomains: [
        ...(config.ios?.associatedDomains ?? []),
        // The sign-in sheet asks for the first; a link opened in Safari for the second.
        `webcredentials:${host}`,
        `applinks:${host}`,
      ],
    },
  }
}
