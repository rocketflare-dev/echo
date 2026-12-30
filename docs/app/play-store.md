# Google Play listing

The words and answers for Play Console, for the Android app 0.8.1. Change them when the app or the privacy policy does.

## App name (30)

```text name
Echo: Team Chat
```

## Short description (80)

```text short
Team chat with channels, threads and an assistant that finds what was said.
```

## Full description (4000)

```text full
Echo keeps your team's conversations in one place and helps you find them again.

Talk in channels or direct messages, keep side discussions in threads, and ask Echo when you can't remember what was decided. It answers from the messages you're allowed to read and links to where each answer came from.

CONVERSATIONS
• Public channels for the whole workspace, private channels for the people in them
• Direct messages with one person or a small group
• Threads, so a side discussion doesn't take over the channel
• Reactions, and mentions of a person or a whole channel
• Photos and files, from your camera, gallery or phone

ASK ECHO
• Ask a question in your own words and get an answer with links to the messages behind it
• Mention @echo in a conversation to bring it in
• If your workspace connects a service such as Google Calendar, Echo can use your account for what you ask. It checks with you before it changes something, unless you or your admin chose to always allow it
• Answers are written by AI and can be wrong. Open the links to check them

SEARCH
• Find messages by what they mean as well as the words they use
• See everything that mentions you in one list

ON YOUR PHONE
• Recent conversations open without a signal
• A message that couldn't be sent waits for you to try again
• Lock the app with your fingerprint, face or screen lock
• Switch between workspaces if you belong to more than one

PRIVATE CONVERSATIONS
• Workspace owners and admins can't open private channels or direct messages they aren't in
• Report a message, an answer from Echo or, on the web, a person
• Block someone, and their direct messages to you stop
• Delete your account in the app, under More
• No ads, and we don't sell your data

BEFORE YOU INSTALL
Echo is for teams, and you need an account to use it. Sign in with your work email. If your organisation already uses Echo, you may be let in straight away. If it doesn't, we look at your request first.

This version doesn't send notifications to your phone. You'll see new messages when you open the app.

Echo is made by Rocketflare. Its source code is public.
Privacy policy: https://rocketflare.dev/echo/privacy/
Terms: https://rocketflare.dev/echo/terms/
```

## Release notes (500)

```text notes
The first Echo app on Google Play.

• Channels, direct messages and threads, with photos, files, reactions and mentions
• Ask Echo about past conversations and see where each answer came from
• Read recent conversations without a signal
• Report messages, block people and delete your account in the app
```

## Pictures

Words for the feature graphic (1024 × 500): **Everything your team said, and where to find it.**

Phone screenshots, in this order, 1080 × 1920 (Google Play takes none taller than twice their width). Take them in Demo Kitchen, never in a real workspace.

| Screen | Caption |
|---|---|
| A channel | Your team's conversations, in one place |
| Ask Echo, with an answer and its links | Ask what was decided, and see where it was said |
| A thread | Keep side discussions out of the way |
| Search results | Find messages by what they mean |
| Home, with channels and direct messages | Pick up where you left off |
| More, with Lock the app | Lock Echo with your fingerprint, face or PIN |

## Store settings

- App or game: **App**. Category: **Business**. Free
- Tags: choose from Google's list the ones nearest to team chat, messaging and collaboration
- Email: `privacy@rocketflare.dev`, or a support address if there is one. Website: `https://rocketflare.dev`

## App access

Choose "All or some functionality is restricted", then add:

- Name: `Reviewer account`
- Username and password: the live server's `REVIEWER_EMAIL` and `REVIEWER_PASSWORD`. Never write them here

```text access
1. Open Echo and choose to sign in. A browser page opens.
2. Enter the email address above and press "Email me a sign-in link". No email is sent: a password box appears instead.
3. Enter the password, press Sign in, then Continue to return to the app.
4. Tick both boxes and press Continue. Open the channel "general".

To report or block, hold a message from Maya or Tom. To delete the account, go to More, "Delete my account". The account is made again at the next sign-in.
```

## App content

| Question | Answer |
|---|---|
| Privacy policy | `https://rocketflare.dev/echo/privacy/` |
| Ads | No |
| Target age | 18 and over. It is a work app; the terms allow 13 and up, but younger groups bring the Families rules |
| News, government, financial, health | No to each |
| Content rating | Category: social or communication. People write to each other and share pictures: yes. Blocking and reporting: yes. Location sharing, gambling, buying digital goods: no. Violence, sex, drugs in the app's own content: no |
| AI-generated content | Yes, text from a chat assistant. People report an answer in the app |

## Data safety

- Collects data: **yes**. Encrypted in transit: **yes**. People can ask for deletion: **yes**, `https://rocketflare.dev/echo/delete-account/`
- Some data deleted without the account (optional): **yes**, `https://rocketflare.dev/echo/delete-account/#some`
- Accounts are made with an email address and a link, or with Google
- **Shared: no**, for every type. Cloudflare, Neon and Expo (which sends the app its updates, and learns the phone's address and an ID of its own for each installed copy) handle data for us, which Google calls a service provider

| Collected | Required | Why |
|---|---|---|
| Name | yes | App functionality, account management |
| Email address | yes | App functionality, account management, security |
| User IDs | yes | App functionality, account management, security |
| Other in-app messages | yes | App functionality |
| Photos | no | App functionality |
| Files and docs | no | App functionality |
| App interactions (what was read) | yes | App functionality |
| Other user-generated content (reactions, reports, questions to Echo) | no | App functionality, security |
| Diagnostics (the server's errors and timings) | yes | Analytics |
| Device or other IDs (random ones for each installed copy, for updates and notifications; never an advertising ID) | yes | App functionality |
| Crash logs (of an update that failed as it started) | yes | App functionality |

Not collected: location, phone contacts, microphone, payment details, web history, advertising ID. The app locks with the phone's own
check, so no fingerprint or face reaches us.
