# DESIGN: rules for the screens

These sit on top of `.claude/rules/kit/ui.md`.

## The feel

- Compact density: `data-density="compact"` on the root element. Quiet: messages carry the screen.
- Colour means something: unread, a mention, the current channel, a failed send. Never decoration.
- The main colour is olive. Success and warning sit near it, so they always carry an icon or a word.

## Layout

- Three columns: channels and direct messages, the conversation, and the open thread. On a phone, one at a
  time.
- Consecutive messages from one person within five minutes share one name and time.
- The message box stays at the bottom and keeps its draft per channel.
- Opening a channel lands on the first unread message, under a "New" line. New messages never move what
  someone is reading; a "New messages" button appears instead.
- The channel, thread and message are in the URL, so any message can be linked.

## Keyboard

`⌘K` goes anywhere. `↑` in an empty box edits your last message. `Enter` sends, `Shift+Enter` adds a line,
`Esc` closes the thread. Shortcuts show in tooltips.

## States

- A sent message shows at once, muted until saved. A failed send stays, with Retry.
- Lost connection: one quiet line above the message box. No pop-up.
- A private channel always carries a lock.
- An assistant's reply is labelled as one, and its sources are links.

## Ruled out

- Pop-ups for a new message while Echo is open; animated reactions; gradients.
- Emoji as interface icons. Emoji are for people's messages and reactions.
