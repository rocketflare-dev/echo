# DESIGN: rules for the screens

These sit on top of `.claude/rules/kit/ui.md`.

## The feel

- Compact density: `data-density="compact"` on the root element. Quiet: messages carry the screen.
- On a touch screen small text is larger: body and `text-sm` 16px, `text-xs` 13px, every field 16px. A mouse is unchanged.
- Colour means something: unread, a mention, the current channel, a failed send. Never decoration.
- The main colour is olive. Success and warning sit near it, so they always carry an icon or a word.

## Colour

Tokens are in `apps/web/src/ui/theme.css` (`--sidebar-*`, `--mention-*`, `--link`, `--person-*`), in both themes.

- The navigation panel and the top bar are one olive frame around the messages, in both themes. The bar's
  search field is a step lighter than the bar, with an edge. Menus that open from the bar keep the page's surface.
- In the list, read channels are quiet; unread ones are bright, semibold and dotted; the open one is inverted.
- The head of a conversation, and of the thread beside it, is a pale band of the same olive with a short shadow below:
  messages scroll under it.
- Messages sit on the lightest surface in the light theme, and on a panel raised from the canvas in the dark. The
  thread is a sheet lying over them: its own tint and a shadow to the left in light, a raised surface and an edge
  in dark. Where the thread fills the area it has neither.
- Blue text opens something: a reply count, a link. An olive chip is a mention: tinted for someone else, solid
  when it calls the reader (their name, or `@channel`).
- A person without a photo has one of eight colours, picked from their id, the same in both themes.
- A person's picture is square on the left and rounded on the right, and hangs beside the message with its top level
  with the top of the name.
- The reader's own reaction is a pale tint with an olive outline, never a solid fill: an emoji brings its own colours.
- Text is at least 4.5:1 on its surface, marks and icons 3:1.

## Layout

- Three columns: the navigation panel, the conversation, and the open thread, profile or list of decisions. On a phone, one at a time,
  and the panel opens from the menu button.
- A channel's settings are a page in the conversation's column, opened from the cog in its head. In a narrow column
  the head's buttons are icons alone, each still named. A channel's picture stands where its `#` or lock was: at the
  same size in a list, 36px in the conversation's head. A private one keeps a small lock on its corner.
- One panel holds everything a person uses: Home and Mentions, then Channels and Direct messages, which fold,
  then Settings. Unread conversations come first, and no row moves while the pointer is over the list. Its right edge
  drags, from 220 to 480px.
- A community channel, which outsiders join, has the ordinary `#` or its picture, never a lock. To members it works as a
  public one, listed apart: a Community section between Channels and Direct messages, and its own heading in Browse. Its
  head says Community, and in a wide column that people outside the workspace read it. The message box says nothing more.
  Nothing said of internal public channels is shown there.
- A guest sees the sections they have something in, and no empty ones.
- In a community channel the workspace's own people are marked Team and guests Guest, which stays on what they wrote after they leave. In a
  conversation the word is under the picture with no box; in a list it is a badge beside the name, Team filled and Guest outlined.
- A public or private channel with guests in it has a label beside its name, "2 guests", in the warning colour with an icon. It keeps
  its words at every width: the name is cut short, and in a narrow column the label goes below it in place of who made the channel. For a member it opens Members. In a direct message the Guest badge is by the name.
- A guest's conversation head has no Members, Decisions or Settings.
- To a guest a profile is picture, name, badge, Report and Block: Message only where they share a channel that is no community one.
  Someone Echo tells the reader nothing about has no dot, never a ring.
- Its members list has icon actions beside each guest, to allow or stop files and to remove, and a list of who was removed.
  Who may not send files has no attach button.
- The members list has each person's picture, a Groups column only when someone has a group, and icon actions
  named for the person. In a narrow panel each person is a stacked block, never a table scrolling sideways.
- Several pictures in a message are one row at one height, which scrolls sideways. One alone keeps its shape.
- A message with replies has a quiet row below it: up to three faces, the count, and "New". With a mouse on it or the focus
  in it, it also has a frame, when the last came and an arrow. The Android app has the quiet row alone.
- A message's buttons are hidden until it is hovered, reached by keyboard or, on a touch screen, tapped. A click shows and
  keeps nothing. They lie over its top edge and take no room.
- A message is changed in the message box, never where it stands, where it is highlighted. The draft that was there comes back.
- Formatting looks the same in the message box and in the message (`.message-text`). Its buttons open to the right
  of "Aa", last in the row under the words, and also appear over selected text. On a touch screen they start closed, and
  the selection keeps the phone's own menu
- The message box is one raised frame: the words above; files, emoji and mentions below them, and send on the right,
  solid once there is something to send. No button for what Echo cannot do.
- The thread's left edge drags. The thread keeps 320px and the messages 380px; where both do not fit, the thread
  fills the area. The width is remembered in the browser.
- A person's name, picture or mention opens their profile in the thread's place, at its width. Over a thread, Back and
  `Esc` return to it. Names look as they did, and are underlined under the pointer. Echo has no profile.
- Someone active has a filled green dot, someone away a ring, each named. In Direct messages it stands where the icon was. A status is
  its emoji beside the name, and in full under the name at the head of a direct message and on a profile.
- Consecutive messages from one person within five minutes share one name and time.
- The message box stays at the bottom and keeps its draft per channel.
- Opening a channel lands on the first unread message, under a "New" line. New messages never move what
  someone is reading; a "New messages" button appears instead.
- An app's card is dense and as wide as the messages: a coloured icon, what it is about (the repository, the project), the title in ink, its details on the same row, its status as a coloured word at the end, as in a list of issues; words and buttons take a second. Each detail is led by
  an icon or its name. All of it opens its link, or its first button's; what has a link of its own keeps it. The status colours the icon and its word, with no background and no coloured edge. Purple is for what is finished for good, as merged.
- A decision Echo noticed is a quiet box under its message, never a message of its own. It says who can see it. An earlier answer is an ordinary
  reply of Echo's; its eyes are on the question while it looks.
- Home lists other people's messages in lines, not cards, each with Open and Done. An empty heading is not drawn.
  What waits for someone is the same list for a whole channel, so its lines have Open alone.
- The channel, thread, profile and message are in the URL, so any message can be linked.

## Keyboard

`⌘K` goes anywhere. `↑` in an empty box edits your last message. `Enter` sends, `Shift+Enter` adds a line,
`Esc` closes the thread. Shortcuts show in tooltips.

## States

- A sent message shows at once, muted until saved. A failed send stays, with Retry.
- Lost connection: one quiet line above the message box. No pop-up.
- A private channel always carries a lock.
- An assistant's reply is labelled as one, and its sources are links.

## Ruled out

- Pop-ups for a new message while Echo is open; animated reactions; gradients; a coloured bar down the left of a box.
- Emoji as interface icons. Emoji are for people's messages and reactions.
