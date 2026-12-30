# Stages

Smaller improvements, and ideas for later: [slack-parity.md](slack-parity.md).

## Stage 1: Talk in channels and direct messages

**Goal**: two people can hold a live conversation, in the open or in private. Runs locally.

**Done when**:

- A member can create a public channel, and another member can find it, join it and post.
- A member can create a private channel and add people; someone not added, admins included, cannot see its name anywhere or open its link.
- A member can start a direct message with one or more people.
- With two windows side by side, a message sent in one appears in the other within about a second, without a reload.
- Someone in a second workspace sees no channel, person or message from the first, even with a direct link.
- A channel with new messages shows as unread, and opening it clears that.
- The author can edit or delete their own message; an edit is marked and a deletion leaves no text behind.

**Depends on**: organisations, one membership check for every channel.

## Stage 2: Real conversations, live for the team

**Goal**: threads, reactions and mentions work, and people can sign in at echo.rocketflare.dev.

**Done when**:

- A reply opens in a side panel, and the original message shows how many replies it has.
- A person can add and remove an emoji reaction, and see who reacted.
- Mentioning a person or @channel puts the message in a Mentions list for the people it reaches.
- Someone with a rocketflare.dev Google account signs in at echo.rocketflare.dev and lands in the Rocketflare workspace.
- Anyone else who signs in sees that their request is waiting, and gets their own workspace once approved.
- A person removed from the Rocketflare workspace signs in again and is not back in it.
- A platform admin who enters a workspace they do not belong to sees no messages.
- A person invited to a second workspace can switch between the two.

**Fog to clear first**: the Google client; who the platform admin, owners and admins are.

## Stage 3: Files and search

**Goal**: anything said or shared can be found again from one search box.

**Done when**:

- A person can drop an image or file into a message; images show inline and other files download.
- ⌘K finds channels, people, messages and files, and a result opens at the message itself.
- A member who is not in a private channel finds nothing from it, in ⌘K or by opening a file's link.
- Someone removed from a private channel can no longer find its messages.
- An owner, admin or platform admin who is not in a private channel finds nothing from it either.
- Messages sent before this stage can be found too.
- A file of 50 MB can be shared.
- A deleted message can no longer be found.

**Depends on**: every thread indexed, private ones restricted to the people in them.

**Fog to clear first**: the largest file; how long messages are kept.

## Stage 4: Notifications away from the app

**Goal**: people hear about what is meant for them when Echo is not on screen.

**Done when**:

- With Echo in the background, a direct message or a mention shows a browser notification that opens the message.
- A person can set a channel to all messages, mentions only, or muted, and it is respected.
- A person can set quiet hours, and nothing arrives during them.
- Someone removed from a channel gets no more notifications from it.

**Fog to clear first**: phones.

## Stage 5: Ask Echo

**Goal**: people get answers from past conversations instead of scrolling.

**Done when**:

- A question in Ask Echo gets an answer with links to the messages it came from.
- Asked about something nobody has mentioned, such as a made-up project name, it says it found nothing.
- Two members asking the same question about a private channel get different results: only its member gets an answer.
- Mentioning @echo in a channel gets a reply in the thread.
- @echo, asked in one channel about a different private channel, does not reveal it, even to someone who is in both.
- An admin outside a private channel cannot open the record of an @echo answer given there.

**Depends on**: Stage 3's index.

**Fog to clear first**: which AI model and whose key; the spending limit.

## Stage 6: Webhooks and Slack history

**Goal**: other systems post into Echo, and old conversations come along.

**The first half, other systems, is built 2026-12-30** as apps: `docs/app/apps.md`, designed in `apps-that-post.md`. After it, each its own release:
card templates, forms and buttons that answer, and link previews. The Slack history is still to come.

**Done when**:

- An admin can create a webhook for a channel, and a Slack-style text post to it appears there under the webhook's name.
- An admin can revoke a webhook, and the next post to it is refused.
- An admin can upload a Slack export and see how many channels, people and messages it will bring before saying yes.
- The admin can leave out what bots posted, for the whole import or channel by channel, and the counts follow. Bot posts
  come along unless they do. Asked for by the owner on 2026-12-25.
- Imported messages show their original author, time and thread, and can be found in search.
- Running the same import twice creates no duplicates.

**Fog to clear first**: what the Slack export contains.

## Stage 7: Guests

**Goal**: someone outside a workspace's team can work in the private channels they are invited to and see nothing else.

**Done when**:

- Any member of a private channel can invite an outside address to it, and is told first that the person will read everything already said there.
- The guest signs in by email link or Google, accepts, and lands in that channel.
- The guest sees only their own channels and direct messages, and only the people in them. Every other address in the app refuses them.
- The guest gets live updates, browser notifications, files, threads and reactions, and can start a direct message with someone they share a channel with.
- A guest cannot ask @echo, create, browse or join channels, or add or remove people.
- A conversation with a guest in it says so to everyone, and guests carry a badge.
- Asked by a member where a guest reads the answer, @echo uses that conversation alone.
- A guest taken out of a channel loses it at once.

**Not in this stage**: search for guests, an end date on their access, the Android and desktop apps. Public channels were left out
too, and added on 2026-12-30.

## Stage 8: One navigation panel

**Goal**: everything a person uses in Echo is in one wide panel on the left, as in Slack, and nothing the kit brought
along is in the way. Asked for by the owner on 2026-12-25. Suggested order: straight after Stage 3, because every later
stage adds something to the navigation.

**Done when**:

- There is one left-hand panel, not a rail of icons beside a list: mentions, channels, direct messages and
  settings are all in it, with their names and unread counts.
- The kit's Chat, Agents and document Search pages are not in the navigation.
- Agents are reached from the settings pages. The Knowledge base was too, until the owner moved it into the panel for every
  member on 2026-12-27; its search opens from it.
- Home welcomes someone new to the workspace and shows its public channels to join. It shows none of the kit's
  default content.
- On a phone the same panel opens from the menu button.

**Fog to clear first**: whether members may open the Knowledge base and its search in settings, or only owners and admins,
as for Agents (assumed); whether someone who has already joined channels lands on Home or on their last channel (the
last channel is assumed); whether the kit's Chat is hidden until Ask Echo arrives in Stage 5 (assumed).

## Stage 9: People's profiles

**Goal**: anyone can see who they are talking to without leaving the conversation, as in Slack. Asked for by the owner on
2026-12-25. Suggested order: straight after Stage 5, before Stage 6. It is small.

**Done when**:

- Clicking a person's name, picture or @mention opens their profile in the right-hand panel; on a phone it fills the
  screen, as a thread does.
- It shows a larger picture, their name, their email and their role in the workspace.
- "Message" opens the direct message with them. A person's own profile has "Edit profile" instead.
- Opened over a thread, it takes the thread's place, and a back button returns to that thread.
- It shows only people in the same workspace: someone from another workspace cannot be looked up.
- Someone who has left the workspace has no profile to open.

**Depends on**: Stage 2's thread panel.

**Later, not in this stage**: job title, phone, time zone and local time, a status, and whether they are online. Echo
stores no title, phone or status today.

## Stage 10: The Android app

**Goal**: Echo on a phone, beside the web app, for a team that replaced Slack. Asked for by the owner in December 2026.
How it is kept working with the server: `docs/app/mobile.md`.

**Built in 0.10.0**: Home, DMs, Mentions and Search; conversations, threads, reactions, pictures, files and Ask Echo on
native screens, live; recent conversations saved, and unsent messages kept. It is an APK installed by hand.

**Done when**, still to come:

- With the app closed, a direct message or mention notifies, and opens at the message. Mute, quiet hours, what is already
  read and an active computer are respected.
- After sign-out nothing arrives.
- The person can point the app at another Echo server, and it holds nothing from the first.
- The team installs it from Google Play.

**Not in this stage**: several servers at once, notifications on an iPhone, dark mode, an online indicator.

## Stage 11: Echo from other apps

**Goal**: a person uses Echo from another AI app, such as Claude, through the MCP server the kit brings. Asked for by the owner on
2026-12-28. Built 2026-12-28: `docs/app/mcp.md`.

**Done when**:

- From a connected app a person lists and reads their channels, creates a channel, posts to one and gets an answer from Echo.
- A connection that may only read is offered nothing that writes.
- Nobody reads through it what they cannot open in Echo.
- It does not post where a guest reads.

**Depends on**: Stage 7, for the last line.

## Stage 12: Presence and richer messages

**Goal**: links with their own words, a status and who is online, custom emoji, and previews of links. Chosen by the owner on
2026-12-28. Links (`docs/app/formatting.md`), and status and who is online (`docs/app/presence.md`), are
built; the others are to be designed.

## Stage 13: What Echo notices

**Goal**: Echo saves people from asking twice, forgetting and searching, without a large model reading everything. Chosen by the owner on
2026-12-28 from a list of ideas that go beyond Slack. Built 2026-12-28: `docs/app/noticing.md`, tried first in
[signals-from-chat.md](signals-from-chat.md).

**Done when**:

- Home shows a person what needs them, what they said they would do and what they wait for, from every conversation they are in.
- Nobody else can read it, owners and platform admins included.
- A public channel's decisions are suggested, a person confirms them, and a later one replaces an earlier one.
- Someone who asks what was answered before is shown that answer alone.
- Each can be turned off, and then reads nothing.

**Not in this stage**: the Android app, summaries of channels, Home on a schedule.

**Depends on**: Stage 7, for what a guest may see.
