# @rocketflare/plugin-mobile

A phone app for a Rocketflare app, built with Expo and React Native. Screens are the web app's own
pages by default; the inbox, approvals and chat are native. One project builds for Android and iOS. It is
tried on a real Android phone, and on iOS in the simulator only.

Installing it creates `apps/mobile/`, the app itself, which is yours to edit. The engine stays here.
**Any page can become native**: write its screen in `apps/mobile/src/app/`, and name the page it replaces in
`nativeRoutes`. The three here are a start. Not in it yet: push notifications, sharing into the app.

## Where it sits

Three parts that never import each other. `src/server.ts` and `src/cli/` run in the app's Worker and
CLI: they tell a phone which versions the server takes, and pair the Preview app.

`src/native/` imports `@rocketflare/kit-contracts`, React Native and Expo, and only `apps/mobile/`
imports it. It never imports `kit-ui` or `kit-sdk`, which carry browser and Worker code, and the web
app and the Worker never import it.

`src/web/` is for the app's web pages: no React Native, and nothing but the contract behind it.

## Folders

| Folder | What lives there |
|---|---|
| `src/contracts/` | the version the app and the server agree on, the routes and bridge calls it covers, and their recorded shapes |
| `src/native/` | the engine of the phone app; `lock/` is its lock, `saved/` what it keeps for offline, `live/` its live connection |
| `src/web/` | what web pages may ask of the phone app |
| `src/expo/` | what `expo prebuild` runs |
| `src/doctor/`, `src/cli/` | `mobile doctor`, `mobile links` and `mobile preview` |
| `src/preview.ts` | pairing the Preview app, in development only |
| `src/testing/` | the check that a recorded shape changes only with its version: the plugin's, and the app's own |
| `scaffold/apps/mobile/` | the app, laid into yours: its config, icons, tabs and screens |
| `scaffold/apps/web/`, `scaffold/apps/cli/` | the compat route, its tests, and the command |
| `tests/config/` | the logic that needs no phone |

## Public and private

Public is what `package.json` `exports` lists; every other module is private.

- `./contracts`: `./src/contracts/index.ts`
- `./server`: `./src/server.ts`
- `./cli`: `./src/cli/index.ts`
- `./testing`: `./src/testing.ts`
- `./native`: `./src/native/index.ts`, what the app's own files import
- `./web`: `./src/web/index.ts`, what the app's web pages import
- `./release-build`: `./src/expo/release-build.ts`, for `app.config.ts`

| From `./native` | Use it to |
|---|---|
| `MobileRoot`, `MobileConfig` | wrap the navigation: update gate, sign-in, then your screens. `underSignIn` (App edit, Echo) draws under the Sign in button: links to policies |
| `WebScreen` | show a page of the web app; `tab` when nothing is above it |
| `InboxScreen`, `ApprovalScreen`, `ConversationsScreen`, `ChatScreen` | the native screens |
| `openWeb`, `openDecision`, `openConversation`, `openLink` | go to one |
| `useSession`, `useUnreadCount` | who is signed in, `signOut`, `selectTenant`; the inbox badge |
| `useMobile().api` | call the server from a screen of your own: `api.call(route, { params, query, body })`, or `api.ask`, which does not read the answer |
| `useLive`, `useLiveEvents` | whether changes arrive by themselves, and take one in without a request |
| `loadSaved` | show what was saved of a screen when there is no connection |
| `useMobile().api.download` | load a file with the session, a part at a time. It follows no redirect and leaves nothing in the phone's own HTTP cache. React Native's `Image` keeps what it loads from an address on the disk, past sign-out: give it a file you downloaded |
| `useMobile().saved.folder` | keep files of the app's own: `files`, or `cache`, which the phone may empty. Both go with the records, on sign-out too. Nothing in them is encrypted, counted or tidied for you |
| `useDraft`, `useCovered` | keep what is being written on the phone; the height the keyboard covers, for a box above it |
| `useMobile().offline`, `OfflineNote` | say that nothing can be sent, and turn off what sends |
| `LockSetting`, `useLock` | the lock's switch, and whether the app is covered now |
| `askPerson('Pay Sam')` | ask for the fingerprint, face or PIN once, for one action |
| `useQuery`, `useMutation`, `useInfiniteQuery`, `useQueryClient` | load data. Take them from here: a copy of your own has no provider |
| `openedBy` | say which screen a link that opened the app goes to, and keep the sign-in link from the router |
| `Button`, `Message`, `ScreenHeader`, `useColors`… | match the engine's screens |

## See it on a phone without building

The Preview app is one Android app for every project. With `pnpm dev` or `pnpm dev:tunnel` running:

```bash
pnpm cli mobile preview
```

It prints a QR code that works once, for 60 seconds. Preview then opens this app with the name, colours,
`nativeRoutes` and `pages` of `mobile.config.ts`. Your own native screens and tabs are not in it: links to
them open the web page instead.

- **While the tunnel runs, anyone who has the address can sign in as anyone.** The code does not protect it.
- It works on a development server only: `APP_ENV` must be set to `development`, or the routes answer 404 and
  the server signs nobody in to Preview.
- Only this machine can ask for a code. The command signs its request with `OAUTH_ENCRYPTION_KEY` from
  `apps/web/.dev.vars`.

## Set up

Needs kit 1.18 or later. For Android, a JDK 17 and the Android SDK; for iOS, a Mac with Xcode and
CocoaPods, then `pnpm --dir apps/mobile ios`. `mobile doctor` checks the Android side only.

1. Set the name and the scheme in `apps/mobile/identity.ts`. The server reads that file too, and signs people in
   to an app that returns to `<scheme>://auth`: there is nothing else to allow.
2. Set the origin, ids, colours and pages in `apps/mobile/mobile.config.ts`, and replace the two icons in
   `apps/mobile/assets/`.
3. Against a local server, with `<port>` its dev port:

```bash
echo 'EXPO_PUBLIC_ORIGIN=http://localhost:<port>' > apps/mobile/.env
adb reverse tcp:<port> tcp:<port>
pnpm --dir apps/mobile android
```

The name, ids, scheme, origin and icons are built in: rebuild after changing one. After changing the
scheme, deploy the server first. A phone with the old scheme can then no longer sign in.

`pnpm cli mobile doctor` checks the kit's version, the library versions, the machine, the ids, that the app
and the server have the same scheme, the verified link and the signing key, and says how to fix each. Run it before a native build.

## Open the app with a link

`<scheme>://<path>` opens that page of the web app in the phone app, or the native screen in its place:
`acme://documents`, `acme://chat/42`. `appLinks` in `mobile.config.ts` adds shorter ones: with
`'/t/:id': '/tickets/:id'`, `acme:t/7` opens ticket 7. Anyone can send such a link, so it only ever opens a page,
with what the person may see there. Many mail apps do not make such an address clickable: send the web address there.

## Let no other app take the sign-in

Any app on a phone can claim `acme://`, so before a release have sign-in return to an https link, which the phone
gives only to the app your server names:

1. In `ids` in `mobile.config.ts`, set `androidCertificates` and `appleTeam`. The first is the SHA-256 of every key that signs
   the app: yours (`keytool -list -v -keystore <file>`), and the one Google Play signs with (Play Console, App integrity).
2. Run `pnpm cli mobile links`, commit the files it writes, and deploy.
3. Set `verifiedOrigins` in `identity.ts` to every https origin the app is deployed at, staging included, and deploy.
   `pnpm cli mobile links --check` asks those servers for the files, as a phone would.
4. Build the app again. It then needs iOS 17.4.

**From step 3 on, a build made before it can no longer sign in** outside development: hand out the new one at the same time.
A phone checks the link when it installs the app. `adb shell pm get-app-links <id>` says `verified`.

## Sign a release

Put these in `~/.gradle/gradle.properties`, never in the repository:

```properties
MOBILE_UPLOAD_STORE_FILE=/full/path/to/upload.keystore
MOBILE_UPLOAD_STORE_PASSWORD=
MOBILE_UPLOAD_KEY_ALIAS=
MOBILE_UPLOAD_KEY_PASSWORD=
```

With none set, a release build is signed with the debug key and says so: fine on your own phone,
refused by the store. With only some set, it stops.

## Keep installed apps working

An installed app stays on a phone long after the server has changed. Declare what your own native screens use in
`apps/mobile/contract.ts`: the routes they call and the live events they read. Then record it, from the root of the app:

```bash
pnpm exec tsx packages/plugin-mobile/scripts/record-shapes.ts --app
```

That writes `apps/mobile/contract.shapes.json`, to be committed. `app-contract.test.ts`, among the app's tests, compares
the two at each gate:

- **A new optional field, route or event passes**, with a line that says to record it. Before you build an app that uses
  it, raise `api` in `apps/mobile/identity.ts` by a minor and run the command.
- **What an installed app would not understand fails**: a field that is gone or renamed, one that may now be null, a new
  value in a list, a new field a request must have. Keep the old one beside the new, or raise `api` by a major and run
  the command. The message lists each one, and the steps.

The test sees only what is declared. The plugin's own routes and bridge are recorded in the plugin.

**On the phone,** `api.call` throws when an answer does not match its schema. To read a list one item at a time, so that
one the app does not know leaves the others, take the answer unread with `api.ask`. A route an older server does not have is
an `ApiError` with `unknownRoute`, and its message says so. A plain 404 is a record that is not there. A live event the app cannot
read makes it ask again for everything on screen, at most every 10 seconds.

## Stop an old app

Two versions are checked, and an app too old for either shows only "Update":

| Setting, in both `wrangler` files | The oldest it lets in |
|---|---|
| `MOBILE_MIN_CLIENT_VERSION` | of the plugin's client API |
| `MOBILE_MIN_APP_API_VERSION` | of your own, the `api` in `apps/mobile/identity.ts` |

Raise one only in an emergency, and once the new app can be installed. Unset, mistyped or above the server's own version,
the server takes its own major version and the one before, and logs why.

## Ask the phone app from a web page

```ts
import { badge, capabilities, openExternal, share } from '@rocketflare/plugin-mobile/web'

const done = await share({ title: 'Order 12', url: location.href })
if (!done.ok && done.why === 'unavailable') showCopyLink()
```

The same call works in a browser: it uses the browser's own way, or answers `unavailable`. No call
throws, and none is sent twice: `failed` may mean it happened, so ask the person before trying again.

- `share` answers `ok` once the share sheet is open. Android does not say whether anything was sent.
- `badge(count)` says the person's unread notifications changed. The Inbox tab then reads its number
  from the server, so the two cannot disagree; `count` itself shows only on an installed web app's icon.
- Only the app's own page, at the top level and on screen, is answered. A frame gets `unavailable`.
- A call this build of the phone app does not have is `unavailable` too, so a page can use a new one
  before every phone has it.

A tapped link is not part of this contract. The engine sends it to itself, so it has no version to keep.

## Offline, and the lock

**Offline** shows the first page of the inbox and of the chat list, and the chats opened before, each
with the time it was saved. Unsent messages are kept too. Nothing is sent until the server answers.
What an agent asked, and its approval request, are not kept.

- Files are encrypted, and their key is in the phone's secure store. Each server, person and organisation
  has its own folder.
- The server is asked who is signed in before anything is saved. All of it goes on sign-out, when the
  session ends and when another person signs in; an organisation's goes when the person leaves it. The
  web screens' cache is emptied at the same moments.
- It lasts `savedForDays` (7) and takes at most 10 MB, oldest out first, drafts last.
- Signing out offline empties the phone and drops the session cookie, but the server's session runs until
  it expires.

**The lock** is off until a person turns it on in the More tab. It asks at every start, and after
`lockAfterSeconds` (60) away. While it is on, Android blocks screenshots and shows a blank card in recent
apps. If the phone's PIN is removed, the person signs in again. It hides the app and encrypts nothing.
A React Native `Modal` of your own draws above it: close it when `useLock().covered` is true.

## How it works

- **One session.** The system browser signs the person in and hands the app a one-time code (PKCE).
  The app redeems it for the ordinary session cookie, which its own requests and every web screen
  share.
- **A sign-in may end long after it began.** The link in a mail opens another browser tab, maybe after the
  app was stopped. The app takes the answer for an hour.
- **Signing out of the app leaves the browser signed in.** The next sign-in names that account and offers
  "Use a different account".
- **Links.** `nativeRoutes` in the config names the web paths a native screen replaces. A tapped link
  opens that screen, another page of the app stays in its web screen, and any other site opens in the
  browser. A page that navigates from code is not caught.
- **A link's query reaches the native screen.** With `'/orders/:id': '/order/:id'`, `/orders/7?line=3` opens
  `src/app/order/[id].tsx`, where `useLocalSearchParams<{ id: string; line?: string }>()` reads both. Anyone can write a
  link, so check what it holds as you would any input. A name the path gives (`id`), or the target's own query sets,
  cannot be replaced by the link. A repeated name counts once, the first, and names that start with `__` are dropped.
  The hash is dropped too; a web screen keeps it. A short link (`appLinks`) adds its query to the page's in the same way,
  and there only a name the target's query sets is refused.
- **The web app's header and menu are hidden**, so `pages` in the config must name every page people
  need: the More tab lists them.
- **Notifications.** The kit's own open by themselves. A unit's types need the same function here
  (`notificationLinks`) as in its web half.
- **Live.** While the app is in front it holds the web app's `/ws` connection. An event names what changed, and the
  queries whose key starts with that name are asked for again. In the background there is none, so everything on
  screen is asked for again when the app comes back.
- **Versions.** The app asks `/api/hooks/mobile/compat` for the plugin's version and the app's own, and the stricter
  answer counts. A server that does not answer stops nobody.

## One React, two versions

The workspace holds two: the web app's React, and the one Expo pins for `apps/mobile/`. The engine
resolves its own copies of React and the native libraries, and Expo's autolinking resolution
(`experiments.autolinkingModuleResolution` in `app.config.ts`) makes the build take the app's
instead. Without it the bundle holds two Reacts. It covers React and native libraries only, which is
why the query library is exported from here.

Every native library in `apps/mobile/package.json` is pinned to Expo's list, the ones nothing
imports included: pnpm installs those anyway, at versions Expo does not support. Move them together,
with `expo install --check`, and in this package's `package.json` too.

## Where a new thing goes

A screen or tab of your own: `apps/mobile/src/app/`. Something every phone app needs: `src/native/`,
its logic in a file with no React Native import, so `tests/config/` can run it.

## Tests

`pnpm test --kit plugin-mobile config` runs the logic. The screens are checked on a phone or an
emulator.

## Known gaps

- Web screens show nothing offline. Files and pictures they load stay in the web view's own cache, not
  encrypted, until sign-out, or until the person leaves an organisation. API answers are never kept there.
- iOS is tested in the simulator (iOS 27), not on an iPhone: sign-in and out, offline, the lock with Face ID, web pages,
  chat and approvals. The bridge (`share`, `badge`), returning from an emailed link and the verified link are not tested
  there: the last needs an Apple team.
- Removing the plugin leaves what git ignores in `apps/mobile/` (`android/`, `node_modules/`). Delete
  the folder before you install it again.
- An approval whose tool allows edits opens the web page for the edit, as does a tool call the chat
  asks about.
- A web screen in an emulator sometimes leaves a strip of the page unpainted until it is resized. Not
  checked on a phone.
- Location, NFC, widgets: the app's own, in `apps/mobile/`.
