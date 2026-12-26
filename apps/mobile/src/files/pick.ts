/** The phone's own screens for choosing. Android's need no permission; its camera asks the first time. */
import { getDocumentAsync } from 'expo-document-picker'
import { File } from 'expo-file-system'
import {
  type ImagePickerAsset,
  type ImagePickerOptions,
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
} from 'expo-image-picker'
import type { Found } from './chosen'

/** As it is: made smaller, a GIF stops moving. */
const AS_IT_IS: ImagePickerOptions = { mediaTypes: ['images'], quality: 1 }
const BYTES = 'application/octet-stream'

const photo = (asset: ImagePickerAsset, name = asset.fileName): Found => ({
  uri: asset.uri,
  name: name ?? 'photo',
  size: new File(asset.uri).size,
  contentType: asset.mimeType ?? BYTES,
})

export async function pickPhotos(room: number): Promise<Found[]> {
  const { assets } = await launchImageLibraryAsync({
    ...AS_IT_IS,
    allowsMultipleSelection: true,
    orderedSelection: true,
    selectionLimit: Math.max(1, room),
  })
  return (assets ?? []).map(asset => photo(asset))
}

const two = (n: number) => String(n).padStart(2, '0')
const nameNow = (now: Date) =>
  `Photo ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.jpg`

/** `null`: Echo may not use the camera. */
export async function takePhoto(): Promise<Found[] | null> {
  const { granted } = await requestCameraPermissionsAsync()
  if (!granted) return null
  const { assets } = await launchCameraAsync(AS_IT_IS)
  return (assets ?? []).map(asset => photo(asset, nameNow(new Date())))
}

export async function pickFiles(): Promise<Found[]> {
  const { assets } = await getDocumentAsync({ multiple: true, copyToCacheDirectory: false })
  return (assets ?? []).map(({ uri, name, size, mimeType }) => ({
    uri,
    name,
    size: size ?? new File(uri).size,
    contentType: mimeType || BYTES,
  }))
}
