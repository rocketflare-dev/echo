import { setStringAsync } from 'expo-clipboard'

/** Android says itself that it was copied. */
export const copy = (text: string) => void setStringAsync(text).catch(() => {})
