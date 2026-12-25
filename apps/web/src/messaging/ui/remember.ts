/** What this browser remembers. Private windows and full storage: it lasts until the page is left. */
export function recall(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Not remembered, and nothing else is lost.
  }
}
