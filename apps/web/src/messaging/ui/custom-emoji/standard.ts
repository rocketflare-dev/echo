/**
 * A run of standard emoji, with their skin tones, joined ones, flags and keycaps. A sign that is a picture only
 * when asked, such as ™, stays with the words. In a message,
 * a reaction and the message box each run is drawn larger.
 */
export const STANDARD =
  /((?:(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}(?=\uFE0F|\u200D|\p{Emoji_Modifier})|[0-9#*](?=\uFE0F?\u20E3))(?:\p{Emoji_Modifier}|\uFE0F|\u20E3|\u200D\p{Emoji}|[\u{E0020}-\u{E007F}])*)+)/u
