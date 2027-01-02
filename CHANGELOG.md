# Changelog

Releases of this app. The kit releases it has absorbed are recorded in `.rocketflare.json`
(`kit`, `history`); the kit's repository describes each one in its own `CHANGELOG.md`.

## Unreleased

## 0.40.1 (2027-01-02)

- What a screen reads in one request is sent compressed

## 0.40.0 (2027-01-02)

- The Rocketflare kit is 1.31.0. Its tests need one Postgres, and a pull request of only documents runs few of them
- Opening Echo no longer loads most things twice: it reads them again only if something changed while it was loading
- Home, mentions, presence, emoji and blocked people answer with one question less to the database
- What a screen reads at the same moment is asked for in one request, and Home is read once when Echo opens
- CI runs a pull request from a fork on GitHub's own machines
- `pnpm gate` checks the types while the tests run, on a machine with eight cores or more

## 0.39.0 (2027-01-01)

- iPhone app 0.11.0: notifications for direct messages, mentions and the channels you follow, also with the app closed. A tap opens the message.
  Turn them on from the first tab or in More. Apple passes them on and cannot read them

## 0.38.0 (2027-01-01)

- Android app 0.10.0: Gantry can be answered from the phone, under its cards and under links to it, as on the web. Connecting opens your account
  page in the browser. A card whose status has no icon shows its app's picture
- Approving more money in Gantry always asks first, also where the sum could not be read
- A connection to Fling no longer shows "Fling no longer offers fling_keep" where Fling has no archive policy
- The site tells Apple which iPhone app may sign people in, for the first iPhone app, on TestFlight
- A Fling that leaves out tools by its own settings, or for a guest of it, is no longer shown as a connection with a problem
- A Gantry that lets apps only read is no longer shown as a connection with a problem

## 0.37.0 (2027-01-01)

- Gantry can be answered from Echo. An admin adds it in Settings → Integrations, and each person connects their own account once
- A card from Gantry that waits has its answers under it: a button for each suggestion, a form for several questions, or Approve, Ask for changes
  and End the task. Spending more, ending and starting ask once more, and say about what it costs
- A link to a task, an issue or a repository in Gantry shows how it stands, and what you may do: send a note, start again, have an issue fixed
  or built, upgrade
- `@echo` can read Gantry for you, and asks before it changes anything there
- A conversation stays at its newest message while cards under links are still loading

## 0.36.0 (2027-01-01)

- Home lists what waits for someone: cards an app has marked as needing somebody, in the channels you are in, oldest first. Each stays, however
  old, until the app says it is settled, and open windows follow at once. It works with Home's reading turned off
- An app marks a card with `"waiting": true`, or `.waiting()` in the SDK (`@rocketflare/echo` 0.2.0)
- Adding an app in Settings can create a channel for it in the same step: its name, public or private, and who is in it
- A card whose status has no icon shows its app's picture there, and lines up with the cards around it

## 0.35.2 (2026-12-31)

- Each of your own flings has a cog that opens its settings on Fling. A fling's buttons stay on one row, and its picture fills the card

## 0.35.1 (2026-12-31)

- Flings carry Fling's own logo in the panel, in search and where one has no picture

## 0.35.0 (2026-12-31)

- Fling is part of Echo. An admin adds the workspace's Fling in Settings → Integrations, and each person connects their own account once
- A Flings page lists the flings you made and those shared with you, with their pictures and a search. ⌘K finds them too
- A fling opens inside Echo, as the site or in review mode. The desktop app does this from 0.2.0
- A link to a fling in a message shows its picture, title and who published it, to each reader who may open it. For anyone else it stays a link
- The owner of a fling can have its publishes and comments posted in a channel

## 0.34.0 (2026-12-31)

- A picture or file pasted anywhere in a conversation is added to its message, not only while the cursor is in the message box. So is a picture
  copied together with its address. Where files cannot be added, a pasted one says why
- Android: a pasted picture is added to the message
- `:)`, `:D`, `<3` and other typed faces turn into emoji

## 0.33.0 (2026-12-31)

- Making a thread searchable no longer holds a database connection while the AI model reads it
- A new message in a private channel or direct message arrives in its members' open windows at once, as in a public channel, without each
  one asking the server for it. So does an app's post
- An edit, a reaction and a change to an app's card appear in members' open windows the same way, and on Android from 0.9.0
- Someone removed from a private channel, and a guest removed from any, has its messages closed and cleared from their open windows at once.
  Android does the same from 0.9.0, with the copy saved on the phone
- Echo tells open windows when somebody becomes active or away, and no longer every few minutes in between
- Saying how far you have read a channel asks the database once, not three times

## 0.32.0 (2026-12-30)

- Guests can be invited to public channels, by any member in one. They read that channel and no other. Echo answers there from that channel
  alone, learns nothing from what a guest writes, and asks before changing anything once it has read a guest's words there
- A channel with guests in it says so beside its name, with how many
- Open windows ask the server for the number of waiting approvals only when that number changes, not at every step an agent takes

## 0.31.0 (2026-12-30)

- Android: an app's message is drawn as its card, as on the web, and says “App” beside its name. What somebody posted through another app says
  “via Claude”. Nobody is offered to block an app, or to edit a card
- The GitHub app's page names the boxes to tick in GitHub's webhook: for deploys “Deployment statuses”, not “Deployments”

## 0.30.0 (2026-12-30)

- Settings → Apps is a dense list: what each app posts, to which channels, and when it last did. Adding an app and changing one each have a page of
  their own, where its name, picture, events and channels are changed together. A channel's apps work the same way

## 0.29.0 (2026-12-30)

- The GitHub app can post deploys: one card for each, which goes from Deploying to Deployed or Failed, with the repository, environment, version,
  commit, who started it and how long it took. Turn on Deployments in the app, and tick “Deployment statuses” in GitHub's webhook
- A failed workflow run's card turns to Fixed when a later run passes on the same branch, and not only when that run is run again. While it is broken, one
  card moves on with each new failure; when it breaks again after that, there is a new one
- The GitHub app can post all workflow runs, each a card from Running to Passed or Failed

## 0.28.0 (2026-12-30)

- **Apps can post into Echo.** Add one in Settings → Apps, or in a channel's settings. It gets a name, a picture and a key, and posts messages and
  cards: an icon, what it is about, a title, a status, fields and links. All of a card opens its link. It can change a card it has posted, so one alert is one message
- An address that takes what Slack's incoming webhooks take: paste it where a Slack webhook address goes
- GitHub and Linear are ready-made: choose the events, paste the address, and each pull request or issue is one card that is kept up to date
- An app interrupts nobody unless you allow it, and then only a few times an hour
- `@rocketflare/echo`, a small package for posting from code of your own
- Echo treats what it reads from an app as possibly written by strangers. After reading some it asks before it changes anything, also where you chose
  Always allow, and says why
- What Claude or another connected app posts for you says "via Claude", and may be a card

## 0.27.0 (2026-12-30)

- A platform admin can delete the account of somebody who asked by email: Admin → Users → the person → Delete this account. It is the
  deletion a person does themselves, with the same choice about their messages
- Removing your profile picture deletes the stored picture, and any you had before it

## 0.26.0 (2026-12-29)

- Android app 0.8.1: the notifications of one conversation are one, which grows as messages arrive, and all of Echo's are in one group.
  Direct messages show who is active, with their status, and using the app shows you as active too. Community channels have a section of their own

## 0.25.0 (2026-12-29)

- Android app 0.8.0: notifications of direct messages, mentions and the channels you follow, with Echo closed too. They are encrypted
  for the one phone, so Google, which passes them on, cannot read them. Needs the new secret `FCM_SERVICE_ACCOUNT`
- Android app 0.7.1: takes new versions of its screens by itself, without the store

## 0.24.0 (2026-12-29)

- Your own emoji show as pictures in the message box too, however you put them there
- A message recorded as a decision says so. Click it to open that decision
- Android app 0.7.0: your own emoji are pictures in messages and reactions, and you can choose them when reacting or by typing `:`. While
  you write a message, one shows as its name

## 0.23.0 (2026-12-29)

- Add your own emoji: in Settings → Emoji or from the emoji picker, drop in pictures or a zip, each named after its file, or bring them from your Slack. Everyone in the
  workspace can use them in messages and reactions. You can remove the ones you added; owners and admins can remove any. The Android app shows
  their names for now
- Standard emoji are larger in messages, reactions, the picker and the message box, the same size as your own
- Every member can open Settings, where they see Emoji alone

## 0.22.0 (2026-12-29)

- Type # in a message to link to a public channel, chosen from a list

## 0.21.0 (2026-12-29)

- Community channels: a channel anyone on the internet can join, from a public page of its own that never changes, to link to from your website.
  Owners and admins create one (New channel → Community), write what its page says and can close it to new people. People join with an emailed
  link and see that channel alone. They cannot use @echo, write directly to anyone, or see anyone's email address, role or status
- Members find community channels in a section of their own, and read and join them as they do public channels. Any member in one can
  let a person send files, or remove them for good, and let them back in
- Guests are no longer offered Members and Decisions in a conversation
- Echo says in the channel when somebody new joins, and welcomes them
- In a community channel your own people are marked Team, so outsiders see who speaks for you. A guest's messages stay marked Guest after they
  leave or are removed
- Asked in a community channel, @echo can use your connected services. Anything that changes something asks you first there, even
  what you always allow. Your own Ask Echo does not read community channels
- An owner or admin can invite a guest's address to make them a full member. They keep their channels and messages
- The login page checks that you are a person, with Cloudflare Turnstile, before it emails a link
- Guests no longer see the role of the people they share a channel with, and Echo is not told your email address where a guest reads the answer

## 0.20.0 (2026-12-29)

- The Agents page has tabs: Agents, Runs and, for owners and admins, Background work
- Decisions are noticed as a message is sent, in threads too, where Echo waited for 15 quiet minutes. It misses fewer, and uses the workspace's own decision
  model (Settings → Providers)
- Echo knows the workspace's decisions. Asked again when the pub is, it answers with the decision that holds and not the one it replaced; asked what was decided,
  @Echo lists them
- A decision for one occasion can have a last day. Echo suggests it, anyone in the channel can change or clear it, and once it has passed the decision is marked as over
- The list of a channel's decisions shows those that hold. Those replaced or over are there on request
- Background work lists the public chats waiting to be read for facts in a table, and what ran. Open a job to see its steps: the models it asked, the tokens
  and the time, never what was read

## 0.19.0 (2026-12-29)

- Beside Echo's name on each answer: what it cost and how many tokens it took. It counts up as Echo works on your question. Guests are not shown it
- Agents → Runs lists everyone's Echo runs for owners and admins: who asked, when, how it ended, the tools it called, tokens and cost.
  What was asked and answered, and where, stays with the person who asked
- Echo answers faster when services such as Google are connected. It is told of each tool in a line and looks up the ones it needs, where it was
  sent all of them with every question. It no longer waits for a service's list of tools before it starts
- Settings → Integrations has "MCP tool cache": how long a service's list of tools is kept before it is asked for again. An hour, unless you
  change it
- An answer in a channel is no longer shown only to you because Echo read how a tool works. It still is when it used your own account
- The notification count changes in every window as you read, and an open window no longer asks for it every minute
- Echo notices sooner that its connection was lost, after the computer sleeps or changes network, and catches up
- Signing in, and opening the phone app, start faster
- The list of channels, a channel and a thread open with fewer waits

## 0.18.0 (2026-12-29)

- Guests: any member of a private channel can invite someone from outside to it (the channel's member list → Invite someone from outside).
  They read all of that channel, share files, react, and send direct messages to people they share a channel with. They
  see nothing else of the workspace. A conversation with a guest in it says so, and guests carry a badge
- Asked where a guest reads the answer, @echo uses that conversation alone. An answer that used a connected service is shown only to
  the person who asked, until they share it
- Guests use Echo in the browser. The phone and desktop apps are for members
- Echo from other AI apps, such as Claude: an owner or admin turns it on in Settings → MCP server, and each person connects their own
  app. It lists and reads the channels they can open, and, where the admin allows more than reading, creates channels, posts in their
  name and asks Echo. It does not post where a guest reads
- Links with words of their own: select some words and paste an address over them, or press the Link button (Ctrl/⌘+Shift+U). The next
  Android app shows them too; the one installed now shows the words and the address
- See who is active: a dot beside the people in Direct messages, in a channel's members and on a profile. You are away ten minutes after
  you last used Echo. Someone who uses only the Android app shows as away until its next version
- A status: an emoji and a few words, which clear by themselves when you say. Press your name at the foot of the navigation. Appear
  offline is there too
- Facts are found by what they mean, by Echo and in search: "who runs Tessel?" finds its chief executive. Settings → Facts shows how many are indexed and
  indexes them again
- Settings → Ask Echo has "How sure Echo must be" before it answers from an earlier answer or a fact: Careful, Balanced or Eager.
  Beside it is the most answers one person gets in a day, now 20 where it was a fixed 5
- Home is a page of your own: who is waiting for you, what you said you would do, and which of your questions nobody has answered. Echo opens on
  it when something needs you. **To find these Echo reads the conversations you are in, private channels and direct messages too, with a small model
  on Cloudflare.** Only you see what it finds, admins included, and you can turn it off in your account, under Privacy.
  An owner or admin can turn it off for the whole workspace, in Settings → Ask Echo
- Each channel has a list of its decisions. Echo suggests them in public channels and a person says yes; anywhere but in a direct message you can record
  one from the message's menu. An owner or admin can turn the suggestions off
- Ask something in a public channel that was answered before, or that the workspace keeps as a fact, and Echo replies in the thread. It
  answers the question itself, such as "No, Ben works at Northwind.", with the source underneath. 👀 on your question means it is
  looking. Press Not helpful and its reply is deleted. Turn it off for your own questions in your account, or for everyone in
  Settings → Ask Echo
- One page in Settings, Ask Echo, holds all of a workspace's choices about Echo. Facts from chat moved there
- Where a workspace uses an AI company other than Cloudflare, people are asked again to agree, as Cloudflare is now named too
- In a busy channel, each open tab reports what was read every 3 seconds, no longer after every message
- Fixed: with many conversations in the side panel, the whole page could be scrolled into empty space

## 0.17.0 (2026-12-28)

- Search shows what it found under headings: channels, people, messages, files, records, facts and documents. Members find documents too.
  `/search` is one page over all of it. The Re-ranking settings are gone: search uses Cloudflare's re-ranker, or the one set in Settings → AI
- Where Echo asks to use a tool, a warning from whoever made it shows beside Always allow
- An admin can have the documents already in the Knowledge base read for facts (Settings → Facts)
- Web search is set up in Settings → Integrations → Web search. The key and choices saved before move there by themselves, and a key is
  checked when it is given
- A warning shows before Always allow for the Google tools that reach other people, such as sending mail or sharing a file
- With Knowledge facts on, Echo keeps facts from public channels too, such as who looks after a customer. A conversation is read once it has
  been quiet for 15 minutes, and each fact opens its message. Editing a message has it read again, and deleting one removes what only it
  said. Where chat and a document disagree, both are shown. Private channels and direct messages are never read for this
- "@echo remember this" in a public channel: Echo keeps whatever you ask it to, lists what it kept, and links to where you can correct it
- The Agents page lists Echo, the latest runs, and background work: what ran by itself, and which chats wait to be read. Each person
  still sees only their own runs of Echo, and nothing private is named
- Where a person works links to that customer, partner or competitor, whose page lists them
- Owners and admins can have a waiting chat read at once: Read now, under Background work
- Every member is told in each public channel. An owner or admin can turn it off in Settings → Facts from chat, which deletes what was kept
- The Rocketflare kit is 1.25.0, with the plugins google 0.4.0 and web-knowledge 5.0.0

## 0.16.1 (2026-12-28)

- An app store's reviewer is asked to agree to the terms each time they sign in with the password, not only the first time

## 0.16.0 (2026-12-28)

- Knowledge is in the main panel, for every member, and no longer in Settings. Its search opens from there
- A document sent in a message has "Add to Knowledge base". From a public channel the whole workspace can find it. From a private
  channel or a direct message only the people in that conversation can, and Echo uses it only for them; no owner or admin
  gets in, and it follows who joins and leaves. It goes when its message is deleted
- The Knowledge base takes files up to 25 MB, where it took 5
- Facts are read from documents by a better model, which finds them where the last one often found none
- Echo reads the Knowledge base's documents too, and links the ones an answer came from. In Ask Echo it reads what you may open.
  In a channel or direct message it reads only documents open to the whole workspace
- With Knowledge facts on, facts about customers, partners, projects, people and competitors are kept from documents added or
  changed from now on, and Echo can look them up. None are kept from messages. Their prompts are in Settings, Prompts again
- Reading facts from documents stops for the day at $5 a workspace, and goes on the next day
- Links to the privacy policy and terms of whoever runs the server, on the sign-in page and in the Android app. Where the server has terms,
  each person is asked once in a workspace to agree to them and, apart, to messages and documents being sent to the AI company used there
- An owner or admin can give their workspace its own policy links, or turn that question off, in Settings → General (`docs/app/policies.md`)
- Your account has its sections in a left nav, like Settings, with notification settings and My connections among them
- Report a message, one of Echo's answers or a person. Owners and admins see it in Settings, Reports, and whoever runs Echo in Admin,
  Reports, never when it is about themselves. It holds a copy of that one message and opens nothing else. Settled ones go after 90 days
- Block a person, from their profile. Their direct message with you closes, nothing they write notifies you, and their messages are
  covered until you show them. They are not told
- Delete your account, from your account page or the Android app. What you said to others stays with no name, unless you choose to
  delete it too. It cannot be undone
- An app store's reviewer can sign in with an address and a password that the server's owner sets, into a demo workspace and nothing else.
  Off unless both secrets are set (`docs/app/policies.md`)
- The Android app is 0.6.0, with all of that and a new icon. Its Update button opens Google Play

## 0.15.2 (2026-12-27)

- The Android app is 0.5.0. Echo's card shows a connected service's own question with its choices, as Google asks before it changes
  something, says why it asks where that is not plain, and offers Always allow
- In the Android app, tapping the workspace's name on Home switches to another, for someone in more than one
- The top of Home in the Android app is one row. Its search button opens the field under it
- When the Android app says there is a newer version, Update opens the releases page. Installed 0.4.0 apps have no such button, so
  install 0.5.0 by hand once

## 0.15.1 (2026-12-27)

- Rocketflare kit 1.23.0, and the published Google 0.3.0, web search 4.1.0 and global search 4.1.1 plugins. They hold what 0.15.0
  brought early, so nothing looks different
- Always allow on Echo's card checks that your role may change your connection

## 0.15.0 (2026-12-27)

- People can connect their own Google account, so Echo can read their calendar and change it for them. An admin turns Google on, and
  chooses its products (Calendar, Tasks, Contacts, Drive, Docs, Sheets, Slides, Gmail); only Calendar starts on
- Echo asks the person who asked before it changes anything in Google. Where Google has a question of its own, such as whether to send
  invitations, it comes next on the same card, with Google's choices. An admin can choose Always allow for a tool, to leave only Google's
- Echo can search the web and read a page, once an admin adds a search provider's key in Settings, Web search. Settings says for each
  of the two whether Echo may use it, asks first, or never does
- The menu in Settings is denser, with stronger headings. People, Joining, Groups and Domains have a heading of their own, People and
  access. Ask Echo is under AI, and API keys under Integrations
- An answer from the web, or from a service connected for the whole workspace, is shown to everyone in the channel. One from a person's
  own account is still theirs alone, and they can now choose Show to channel
- When Echo asks for approval, Always allow lets it use that tool for you from then on without asking. It is yours alone. Change
  it under My connections for a service you connected, or on your account page for the rest. An admin's Off, or having every tool ask
  first, still applies
- When Echo asks to open a page it found itself, the question now says why it asks each time
- The notification that Echo needs your approval opens the thread, where the question is
- Under My connections, a service you connected, such as Google, lists its tools, and you choose for
  each: Always allow, Needs approval or Off. What an admin chose is where it starts, and only what they turned Off is fixed
- While Echo works it says something new every few seconds, with an icon for each
- In Settings, Agents is under AI, whose first item is now Providers. AI tool connections and MCP server
  are first under Integrations, and the rest is in alphabetical order. Search there is now Re-ranking, under Knowledge
- An integration's page in Settings says plainly whether it is on, off or not set up yet, and what it still needs
- The next version of the Android app shows those choices. 0.4.0 keeps working: where there are several, it says to answer in a browser

## 0.14.0 (2026-12-26)

- Echo takes as many steps as a question needs, for up to about 8 minutes, instead of two. Then it answers from what it has
- While it works, the person who asked sees what it is doing, step by step, and can stop it. Nobody else sees the steps
- Version 0.4.0 of the Android app shows the steps and the Stop button. 0.3.0 keeps working without them

## 0.13.0 (2026-12-26)

- The row under a message with replies is only the faces and how many there are. Its frame, the time of the last one and the arrow
  show when the mouse is on it
- Echo's answers use the message formatting: bold, lists, quotes and code
- Code in a message has a darker background of its own, so it stands out in a thread too
- Echo can use the services the workspace has connected (AI tool connections and integrations), as the person asking, in Ask Echo and
  as @echo anywhere. It knows who asks, what time it is for them, and can look up the workspace's people by name
- Where others read, an answer that used one is shown to the person who asked and nobody else. Everyone else sees "Replied privately"
- A tool that needs approval shows what it would do, with Approve and Cancel, to the person who asked alone
- Version 0.3.0 of the Android app has all of this. Older ones must be updated: they cannot read every message sent from now on

## 0.12.0 (2026-12-26)

- The message box shows formatting as you type: `*bold*`, `_italic_`, `~strike~`, `` `code` ``, lists, quotes and blocks of code,
  by typing the marks, from the buttons or with keys. A mention is a chip. Messages are shown the same way, older ones too. It is
  the same in the Android app, from its version 0.2.0
- Version 0.2.0 of the Android app also has Echo's face among those who replied, channel pictures and Ask Echo about one message
- A message is edited in the message box, marked in the list, and what you were writing comes back afterwards
- A message's buttons are larger, show only for the message under the mouse, and no longer stay after a click
- `:tada:` becomes its emoji, `:ta` offers some, and the emoji picker finds every emoji by name
- Channels have a settings page: the name, a picture, and what Echo should know when it is asked there. A public channel's
  creator, owners and admins change them; in a private one, whoever may remove people. An owner in a private channel can change its
  picture too
- Owners and admins can make a public channel a starting channel: everyone new to the workspace joins it. People already here
  are not added
- Ask Echo about one message: the robot on any message opens its thread with the question started, and Echo knows which
  message you mean
- Owners can turn on reading what members ask in Ask Echo, in Settings, Ask Echo. It is off by default. Members get an email
  and see a line saying so, which owners can hide. Only questions from then on are kept, and turning it off deletes them. Each
  person opens as their own Ask Echo, read only
- Echo's face shows among those who replied, on the row under a message
- Text is a readable size in a phone's browser
- A new profile photo is made small when it is uploaded, so pages with many people load faster
- Settings no longer list prompts and agent models that Echo never uses
- The members list has everyone's picture and more room, and fits a phone
- There is a list of what is still missing next to Slack: `docs/design/slack-parity.md`
- The kit's example feature is gone, with its agent, its prompt and its empty table

## 0.11.0 (2026-12-26)

- Echo has a desktop app for Mac and Windows: a window of its own, with notifications for direct messages and mentions, the number
  waiting for you on its icon, and automatic updates. Neither is signed yet, so the first time you have to allow it: on
  a Mac in System Settings, Privacy & Security; on Windows with "More info", then "Run anyway"
- Built on Rocketflare 1.20.0

## 0.10.0 (2026-12-26)

- Lost a phone or a laptop? "Sign out everywhere" on your account page ends every session you have, in every browser
- Someone removed from a workspace cannot come back by their company address, even after their account was deleted
- Pages and answers from Echo are no longer kept on disk by the browser after you sign out. Pictures and files are checked
  again each time they are opened
- Echo has an Android app, to install by hand for now. Channels, direct messages, threads, reactions, mentions, pictures,
  files and Ask Echo, live. Recent conversations open with no signal, and a message that could not be sent waits for you.
  It does not send notifications yet
- A thread you read on one device is no longer marked new on your phone
- A new picture on the sign-in page
- Sending and opening conversations is faster
- Built on Rocketflare 1.19.0

## 0.9.0 (2026-12-25)

- Echo has its own logo: a dot with three waves spreading from each side. It is also the tab, phone and notification icon
- See who is typing in a channel, direct message or thread
- Conversations load a small copy of each picture, sharp enough for any screen. The original loads when you open or
  download it. A picture over 20 MB is shown as a file to download

## 0.8.0 (2026-12-25)

- The Threads page is gone. Threads themselves stay: open one from its message
- In a public channel, a new message reaches the people in it down the live connection, without each of them asking for it
- Busy channels: a new message no longer makes everyone online load their channel list again, and a channel takes about six
  times as many messages a second
- Threads are brought up to date in search by meaning about 30 seconds after they change, so a lively one is indexed once
- After a release, open tabs reconnect over five seconds and not all at once
- `pnpm load` measures Echo at 500 people a workspace, and draws `docs/app/performance/index.html`

## 0.7.2 (2026-12-25)

- Going back to a conversation shows it at once, and loads only what changed since. A private channel is still shown only
  after the server confirms you are in it
- Opening a channel for the first time loads its messages without waiting for the channel's own details
- Reading a conversation no longer loads the channel list and the mentions twice

## 0.7.1 (2026-12-25)

- In houston, each answer of Echo's is a trace of its own, named after the agent, with its searches and model calls inside
- In houston, a finished job's log line says which job, and the line that only said jobs were starting is gone

## 0.7.0 (2026-12-25)

- People's profiles: click a name, a picture or a mention to see who someone is, with their email and role, beside the
  conversation. Message opens your direct message with them. Over a thread, Back returns to it
- In houston, a request's log line says its method, route and status, and a refused one is a warning and not an error

## 0.6.0 (2026-12-25)

- Logs, traces and metrics go to houston when its key is set, without anything anybody said, searched for or named

## 0.5.2 (2026-12-25)

- Asking @echo in a channel opens the thread it answers in
- On a phone, opening a thread no longer brings up the keyboard over it

## 0.5.1 (2026-12-25)

- The app reaches its database through Hyperdrive, which keeps connections open between requests

## 0.5.0 (2026-12-25)

- Ask Echo: a direct message with Echo. Each question starts a thread, and the answer comes from the messages you can
  read, with links to them. Clear deletes the conversation
- @echo: mention it in a channel, thread or direct message and it replies in the thread. It uses only public channels and
  the conversation it was asked in. Settings, Domains turns both off for a workspace
- Settings, AI offers a thinking level for GLM 5.3, the model Echo uses unless a workspace picks another
- Fixed: a picture waiting to be sent shows its preview
- A test notification button in the notification settings, which tells you when your device is hiding notifications

## 0.4.0 (2026-12-25)

- Browser notifications for direct messages and mentions, even when Echo is closed. A click opens the message
- The bell in a conversation sets it to all messages, mentions only or muted. Quiet hours are in your account
- On an iPhone, add Echo to the home screen to get notifications
- Web addresses in messages are links that open in a new tab
- On a phone, messages sit close together, and a message's buttons show over it when you tap it

## 0.3.0 (2026-12-25)

- One navigation panel for everything: resizable, with sections that fold and unread conversations first
- Echo opens on your last conversation. New people get a welcome page with the public channels to join
- Agents, the Knowledge base and its search are in Settings, for owners and admins. The kit's Chat is off
- A new message box, with buttons for files, emoji and mentions
- Several pictures in a message show side by side, and a message with replies shows who replied
- Coloured headers for conversations and threads
- Fixed: a long list on the Mentions and Threads pages could not be scrolled

## 0.2.0 (2026-12-25)

- Files in messages, up to 100 MB each and ten to a message: pictures show inline, other files download
- One search box (⌘K) for channels, people, messages and files. A message opens where it was said
- Nobody finds a private conversation they are not in, owners and platform admins included
- Deleting a message removes its files for good
- Threads open in a panel of their own that can be resized
- More colour: an olive frame, a colour for each person, and tinted mentions and reactions

## 0.1.0 (2026-12-25)

The first release of Echo, at echo.rocketflare.dev.

- Public and private channels, and direct messages with up to nine people
- Threads, reactions, and mentions of a person or `@channel`
- Live updates, and failed messages kept with a safe retry
- Workspaces by company: once a company's first person is approved, colleagues with a proven address there join without waiting
- Sign-in with Google or an emailed link
