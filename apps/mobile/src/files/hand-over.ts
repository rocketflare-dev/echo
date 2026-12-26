/** Giving a file to the rest of the phone: another app opens it, or a copy goes to Downloads. */
import { requireOptionalNativeModule } from 'expo'
import { File, Paths } from 'expo-file-system'
import { startActivityAsync } from 'expo-intent-launcher'
import { Platform } from 'react-native'

const BYTES = 'application/octet-stream'
const VIEW = 'android.intent.action.VIEW'
const FLAG_GRANT_READ_URI_PERMISSION = 1

/** `modules/downloads`, the app's own. */
const downloads = requireOptionalNativeModule<{
  available: boolean
  save(uri: string, name: string, type: string): Promise<void>
}>('Downloads')

/** The server calls a file that it will not show, a PDF among them, only bytes: its name's ending says more. */
function typeOf({ name }: File, contentType: string): string {
  if (contentType && contentType !== BYTES) return contentType
  // By a plain name: Android does not find the ending of one with spaces in it.
  const ending = /\.[a-z0-9]{1,8}$/i.exec(name)?.[0]
  return (ending && new File(Paths.cache, `x${ending}`).type) || BYTES
}

/** `false`: no app on this phone opens it. The app that does may read this one file, while it is open. */
export async function openElsewhere(uri: string, contentType: string): Promise<boolean> {
  const file = new File(uri)
  const type = typeOf(file, contentType)
  if (Platform.OS !== 'android') {
    if (!(await file.canPreview({ mimeType: type }))) return false
    await file.preview({ mimeType: type })
    return true
  }
  // Not `preview`: Android tells it of no other app, unless this one lists the kinds of file it asks about.
  try {
    const flags = FLAG_GRANT_READ_URI_PERMISSION
    await startActivityAsync(VIEW, { data: file.contentUri, type, flags })
    return true
  } catch (error) {
    if (/no activity found/i.test(String(error))) return false
    throw error
  }
}

/** `false`: this phone cannot (an iPhone, or Android 9 and older), and another app was asked to open it instead. */
export async function saveToPhone(uri: string, name: string, contentType: string) {
  if (!downloads?.available) {
    await openElsewhere(uri, contentType)
    return false
  }
  await downloads.save(uri, name, typeOf(new File(uri), contentType))
  return true
}
