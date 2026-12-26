/** The two halves of the sign-in handoff that need no device: the request, and reading its answer. */

const url64 = (base64: string) =>
  base64.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

export interface HandoffCrypto {
  randomBytes(length: number): Uint8Array
  /** SHA-256 of the text, in base64. */
  sha256(text: string): Promise<string>
}

export interface Handoff {
  verifier: string
  challenge: string
  state: string
}

export async function createHandoff(crypto: HandoffCrypto): Promise<Handoff> {
  const random = (n: number) => url64(btoa(String.fromCharCode(...crypto.randomBytes(n))))
  const verifier = random(48)
  return { verifier, challenge: url64(await crypto.sha256(verifier)), state: random(24) }
}

/** The one-time code in the return link. Throws when it answers some other request, or none. */
export function readReturn(link: string, { state }: { state: string | null }): string {
  const answer = new URL(link).searchParams
  const code = answer.get('code')
  if (!state || answer.get('state') !== state || !code) {
    throw new Error('That sign-in did not start here. Try again.')
  }
  return code
}
