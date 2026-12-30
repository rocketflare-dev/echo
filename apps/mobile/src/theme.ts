/** The bar on top of Home: the web navigation panel's colours (`--sidebar-*` in the web theme). */
export const BAR = {
  surface: '#343a17',
  text: '#f9fbf5',
  muted: '#bcc1ab',
  field: '#525a32',
  tile: '#f0f4e2',
  tileText: '#343a17',
} as const

/** A conversation, in the colours of the web theme: `--head-*`, `--link`, `--mention-*`, `--message-target`. */
export const HEAD = { surface: '#e0e8c6', muted: '#4b503d', mark: '#515c0a' } as const
/** Someone who is here: the web theme's success. */
export const ACTIVE = '#2f8f46'
export const LINK = '#02629c'
export const MENTION = {
  other: { backgroundColor: '#e3ebc6', color: '#444e05' },
  /** It calls the reader. */
  me: { backgroundColor: '#5e6b13', color: '#fbfcfa' },
} as const
/** Code, in a line and by itself: `--code-surface` there. */
export const CODE = {
  inline: { fontFamily: 'monospace', fontSize: 14.5, backgroundColor: '#dce1ce' },
  block: { marginVertical: 4, borderWidth: 1, borderRadius: 8, backgroundColor: '#dce1ce' },
  text: { fontFamily: 'monospace', fontSize: 14, lineHeight: 20 },
} as const
/** What a card's status says, readable as words on white: the web's tones there. `neutral` is the theme's muted. */
export const TONE = {
  good: '#1f7a3a',
  warning: '#8f5a00',
  bad: '#b3261e',
  info: '#02629c',
  done: '#7e22ce',
  neutral: undefined,
} as const
export const TARGET = '#e1eac1'

/** Behind the initials of someone without a photo: `personColour` says which, `--person-N` there. */
export const PERSON = [
  '#a13835',
  '#89511b',
  '#5c681b',
  '#267147',
  '#0f6e6e',
  '#076798',
  '#4b56ae',
  '#9a3764',
] as const
export const PERSON_TEXT = '#fbfcfa'
