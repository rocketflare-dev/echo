# Formatting in messages

A message is plain text with marks in it, close to Slack's. Nothing about formatting is stored beside it, so search, notifications,
Echo and phones all work from the one text.

| Typed | Shown |
|---|---|
| `*words*` `_words_` `~words~` `` `words` `` | bold, italic, struck through, code |
| `- ` or `1. ` at the start of a line | a list, one level deep |
| `> ` at the start of a line | a quote |
| ```` ``` ```` around lines | a block of code |
| `[words](https://example.com)` | a link with words of its own |
| `\` before a mark | the mark itself |

- **The one place that knows the marks** is `packages/shared/src/messages/format.ts`: `parseMessage` reads a body, `writeMessage` writes
  one, `plainText` and `plainWords` say it without marks. The web, the server and the phone all use it. Anything that shows
  a body outside the message list must go through the last two
- **`#` links to a channel** (`ui/channels/channel-link.ts`). It offers public channels, never private ones, and writes
  `[#general](https://…/channels/<id>)`: an ordinary link, so phones, search, notifications and Echo need to know nothing new. The web draws it as a
  chip that opens in place. Where people from outside read, it offers only the community channels the writer is in, so no internal name is told.
  The words stay as written when a channel is renamed, and the link still opens it
- **Marks count at the edges of words**, so `snake_case` and `2*3*4` stay as typed. Half a word cannot be bold: the box shows it, and
  the mark is dropped when the message is sent. No word is ever lost: `apps/web/tests/messaging/config/format.test.ts` tries
  thousands of awkward texts
- **The box** is Tiptap (MIT), in `apps/web/src/messaging/ui/editor/`. `schema.ts` holds what it can contain, exactly what a message can
  say; `body.ts` turns its document into a body and back. A new kind of formatting goes in `format.ts` first
- **The Android app's box** is `react-native-enriched-html` (MIT), which holds HTML. `packages/shared/src/messages/html.ts` turns that into a
  body and back, and drops any tag a message has no words for. Marks typed there count when the message is sent; `- `, `1. ` and
  `> ` at once. An emoji goes in as a mention of its own kind, because the box takes text at the caret in no other way
- **Known limits of that box**: the first word the keyboard corrects after Bold is pressed loses it, undo can drop formatting,
  and a list that does not start at 1 is shown as lines
- **A link with words of its own** (`packages/shared/src/messages/links.ts`) leads to `http` or `https` only. Words that are a web address
  themselves must lead to that host, or it is no link. On the web: the Link button, Ctrl/⌘+Shift+U, an address pasted over selected
  words, or typed out. The Android box shows it as it is written. An installed app too old to know it shows the words and the address
- **Where it leads must not be lost.** Search, Echo, facts and other apps are given `words (address)`: `plainText` on the server says it
  unless told not to, as for notifications. Echo's own answers never hold one (`withoutNamedLinks`): something it read could
  have it hide an address
- **Pasted text** keeps its lines, and any marks in it are shown as they are. Text pasted from a page keeps the formatting a message has
- **Enter** sends, Shift+Enter starts a line or the next item, and an empty item ends the list
- **Faces** (`packages/shared/src/reactions/emoticons.ts`): `:)` turns into its emoji as its last sign is typed; `:D` and `<3`, which could be the
  start of something longer, once the word has ended or the message is sent. Backspace right after gives the signs back. Never in code, and only as
  a word of its own. On the phone only those that start with a `:` and end with a sign turn at once, the others as the message is sent
- **Emoji names** come from the `gemoji` package (MIT), fetched when the box is first used
- **Echo's answers** are formatted as any message is. Its prompt says which marks there are, and `messaging/server/echo/marks.ts`
  turns the Markdown a model slips into (`**bold**`, `# heading`, `[words](address)`) into them
