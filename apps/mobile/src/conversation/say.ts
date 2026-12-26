import { Alert, type AlertButton } from 'react-native'

/** The phone's own dialog. Going Back, or touching beside it, closes it and does nothing. */
export const say = (title: string, body: string, buttons?: AlertButton[]) =>
  Alert.alert(title, body, buttons, { cancelable: true })
