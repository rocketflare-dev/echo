import { PermissionsAndroid, Platform } from 'react-native'

/** Android asks the person once or twice, then answers by itself. Before version 13 there is nothing to ask. */
export async function askPermission(): Promise<void> {
  if (Platform.OS === 'android' && Platform.Version >= 33)
    await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS')
}
