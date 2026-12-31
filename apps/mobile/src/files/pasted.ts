/** Pictures pasted into the message box. The box has copied each to a file of the app's own by the time it tells. */
import { pastedName } from '@rocketflare/shared/files/pasted'
import { File } from 'expo-file-system'
import type { Found } from './chosen'

export const pastedPictures = (images: readonly { uri: string; type: string }[]): Found[] => {
  const now = new Date()
  return images.map(({ uri, type }, i) => ({
    uri,
    name: pastedName(type, now, i),
    size: new File(uri).size,
    contentType: type,
  }))
}
