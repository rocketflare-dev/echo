/** The two files that tell Android and Apple which phone app may open the verified return link. */
import { RETURN_PATH } from '../contracts/return-link'

export interface LinkIds {
  android: string
  ios: string
  androidCertificates?: readonly string[]
  appleTeam?: string
}

/** Where Vite takes files that are served as they are. */
export const PUBLIC = 'apps/web/src/ui/public'
export const ANDROID_FILE = '.well-known/assetlinks.json'
export const APPLE_FILE = '.well-known/apple-app-site-association'
/** Apple's file has no extension to tell its type by. */
export const APPLE_HEADERS = `/${APPLE_FILE}\n  Content-Type: application/json\n`

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/
const TEAM = /^[A-Z0-9]{10}$/

export function idProblems({ androidCertificates = [], appleTeam = '' }: LinkIds): string[] {
  const problems = androidCertificates
    .filter(print => !FINGERPRINT.test(print))
    .map(
      print =>
        `androidCertificates: ${print} is not a SHA-256 fingerprint like AB:CD:…, in capitals.`
    )
  if (appleTeam && !TEAM.test(appleTeam))
    problems.push(`appleTeam: ${appleTeam} is not ten letters and digits.`)
  if (androidCertificates.length === 0 && !appleTeam)
    problems.push('Neither androidCertificates nor appleTeam is set.')
  return problems
}

/** By path below `PUBLIC`. A platform whose ids are not set yet has no file. */
export function linkFiles(ids: LinkIds): Record<string, string> {
  const { android, ios, androidCertificates = [], appleTeam } = ids
  const text = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`
  const apps = [`${appleTeam}.${ios}`]
  return {
    ...(androidCertificates.length > 0 && {
      [ANDROID_FILE]: text([
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: android,
            sha256_cert_fingerprints: androidCertificates,
          },
        },
      ]),
    }),
    ...(appleTeam && {
      [APPLE_FILE]: text({
        applinks: { details: [{ appIDs: apps, components: [{ '/': RETURN_PATH }] }] },
        webcredentials: { apps },
      }),
    }),
  }
}
