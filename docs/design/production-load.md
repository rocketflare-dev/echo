# What loads the database in production, and what to change

Status: **direction agreed**, 29 December 2026. Nothing here is built. Measured with houston on the live site (0.17.0, and earlier versions in the 7-day figures).

Two things send 61% of all SQL, and neither is a person using Echo:

| Last 24 hours | Statements | Share |
|---|---|---|
| The notification bell asking for its count | about 5,040 | 27% |
| The hourly check of connected services | 6,290 | 34% |
| Everything else | about 7,100 | 39% |
| **All** | **18,432** | |

No common statement is slow by itself: the busiest have a median of 11 to 28 ms, most of it probably the trip to the database. So the gains are in
sending fewer statements, and fewer one after another. No new index is needed for speed today.

## In order

| | Change | Saves | Size | Status |
|---|---|---|---|---|
| 1 | The bell stops polling and relies on the live connection | About 2,500 requests and 5,000 statements a day; lets the database sleep | Small | Decided: kit |
| 2 | The hourly check reads each credential once | Most of 6,290 statements a day | Medium | Decided: kit, in `tools-at-scale.md` |
| 3 | Rate limits move from KV to Cloudflare's rate limiting binding | 300 to 500 ms on sign-in and app start; ends a 500 error | Medium | Decided: kit |
| 4 | The agreement check: 8 statements to 5, 3 steps to 2 | Also helps search and Echo's answers | Small | Decided: the AI query in the kit, the rest in Echo |
| 5 | Channel routes: one or two steps fewer on three of them | An estimated 15 to 30 ms each | Small | Echo |
| 6 | Slow live connections | Nothing worth the cost today | None | Leave; the span goes in the kit |

## Fixed in the kit first

Echo runs kit 1.25.0 and has edited none of the files below; 1.26.0 has the same problems. So they are fixed in the kit, and Echo takes them by upgrading.
No `App edit (Echo)` is made for any of them.

| Package | File | Change |
|---|---|---|
| kit-platform-cloudflare | `src/internal/rate-limits.ts` | A failed KV write lets the request through. **First, and small enough for a patch release** |
| kit-ui | `src/streams/internal/websocketClient.ts` | Notice a connection that no longer answers pings, and reconnect |
| kit-core, and the kit's `routes/notifications.ts` | `src/notifications/notifications.ts` | Marking read sends `notification.read` to that person |
| kit-ui | `src/hooks/useNotifications.ts`, `NotificationsBell.tsx` | No polling; one request in place of two |
| kit-platform-cloudflare, kit-tools | the limiter, and the provisioning of its bindings | Use the rate limiting binding where there is one, and KV where there is not, so an app that upgrades without the bindings still works |
| kit-ai | `src/models/internal/resolve.ts` | Read the four AI defaults in one statement |
| kit-platform-cloudflare | `src/realtime.ts` | A span around calls to the hub |
| mobile plugin | `src/native/InboxScreen.tsx`, the live socket | No polling, and the same check for a dead connection |
| kit-integrations | see `tools-at-scale.md`, "Asking for the lists less often" | Ships in the same release if it is ready, and does not hold the others up |

Two rules on order: the bell must not stop polling in a release without the two rows above it, and a kit release is tried in Echo before the next is started.

**Echo's own, needing no kit release:** the rest of section 4 and all of section 5.

**After the upgrade, in Echo:** add the rate limiting bindings to both tomls, and run the houston commands at the end of this page to compare.

## 1. The bell

**Seen.** `GET /api/notifications/unread-count` is 2,519 of the day's 4,477 server spans (56%), and 7,450 in 7 days. The next busiest route has 150 a day. Each
call runs two statements, the session and a count, and takes about 36 ms. Overnight it arrived every 60 seconds, from what looks like one or two
windows left open. With 500 people, each with one window open, it would be 8 requests and 17 statements a second to say that nothing changed.

**It also keeps the database awake.** The hourly job is hourly "so an idle Neon compute can suspend" (`docs/DEPLOY.md`). In 24 hours the longest gap
between two polls was 61 seconds. In about 21 hours of the same day, the other requests left some 15 hours of idle time beyond 5-minute gaps. houston
shows 53 reads over 300 ms on 25 and 26 December, the pattern of a database waking up, and none since 16:41 on the 26th. Neon's own suspend setting
and bill were not looked at.

**Decided:** no polling at all, not even a slow one. `refetchInterval` goes from `useNotifications.ts:41`. The count is already read again on
`notification.created`, on `notification.read`, and whenever the live connection opens.

The poll hides two gaps today. Close both in the same change:

1. **Reading a notification tells nobody.** `markMyNotificationsRead` sends no event, so only the poll clears the bell in the person's other windows
   and on their phone. It should send `notification.read` to that person when it marked something.
2. **A dead connection can look open.** The browser sends a ping every 30 seconds and ignores whether an answer comes (`websocketClient.ts`). After a
   laptop sleeps or changes network, the connection can be gone while the page still thinks it is open. If no answer comes within 10 seconds, close it
   and reconnect, which also reads everything again. Do the same check when the window becomes visible or the network returns. The hub answers pings
   without waking, so this costs nothing there. **New messages have this gap too**, so it is worth having whatever happens to the bell.

Also:

- **Drop the second request.** The bell also asks for its five newest unread, and that answer already holds the unread total (`pagination.total`).
- **Phones.** `InboxScreen.tsx:35` polls too, only while the app is in front. The phone already refreshes its inbox from live events and when it
  reconnects, so its poll can go in the next phone release, with the same check for a dead connection. Keep the route: installed phones call it.

**Done when** an idle window sends no count requests for an hour; reading a notification in one window clears it in another; and a connection cut
without a close is noticed within 40 seconds.

## 2. The hourly check of connected services

**Designed in `tools-at-scale.md`, "Asking for the lists less often", and fixed in the kit.** Only the measurements are kept here, to compare with. `cron 16 * * * *` sends a median of 240 statements a tick, at most 485,
and takes about 8 seconds. Before 0.15 it took 0.6 to 1.8 seconds. In the 06:16 tick it read credentials 174 times, set `last_used_at` 74 times,
claimed, released and cleared token refreshes 62 times, and saved tool lists 26 times.

## 3. Rate limits wait for KV

**Found.** The limiter (`kit-platform-cloudflare/src/internal/rate-limits.ts`) waits for a KV read and then a KV write before the route starts.

| Route | Rate limit | Median |
|---|---|---|
| `/auth/:provider` (start of sign-in) | KV | 509 ms |
| `/api/hooks/mobile/compat` (each phone start) | KV | 479 ms, never under 314 in 123 calls |
| `/api/hooks/desktop/signed-in` | KV | 386 ms |
| `/auth/methods`, `/api/policies` | none | 0 ms |

It is not a cold start: calls seconds apart are just as slow. The traces show no SQL. KV has no span of its own, so this rests on the code and the
comparison above, which leave little else.

**It also fails.** KV refuses a second write to the same key within a second, by throwing, and nothing catches it. The four 500s on `/auth/:provider` in
the week were all thrown inside the limiter, each in a burst of about nine requests in two seconds. The bursts look like bots trying addresses, but
people behind one office address share a key too. Requests that arrive together also overwrite each other's count, so the limit is weakest in the
burst it is there for.

**Recommended: Cloudflare's rate limiting binding.** It counts in the memory of the location and updates in the background, so it should add almost no
wait, and it has no limit on writes to one key.

- **Periods are 10 or 60 seconds only.** Nearly all of ours are 60. The limit on sign-in emails to one address is longer, so it stays on KV.
- **Each limit value needs its own binding**, in both tomls. Ours are 10, 30, 60, 120, 300, 600 and 3,000 a minute, plus whatever MCP is set to.
- **It counts per Cloudflare location.** The Worker is placed in London, so in practice that should be one count. Check it after release.
- **It does not say when to try again.** `Retry-After` becomes the whole period, 60 seconds.
- **Locks stay on KV.** They use the same namespace for something else.

**Not recommended:** finishing the KV write after the response. It is a smaller change and removes only part of the wait, and the burst problem stays.

**Until then**, in the first kit patch, catch a failed KV write and let the request through. It has already been counted as allowed, and it ends the 500s. That is a few lines.

**Done when** `/auth/:provider` and `compat` have a median under 50 ms, and 20 sign-in starts at once give some 429s and no 500.

## 4. The agreement check

**Seen.** `GET /api/messaging/agreement` sends 8 statements in 3 steps, usually to answer "nothing to agree to". It runs again at every window focus.

| Step | Now | Proposed |
|---|---|---|
| 1 | session | session |
| 2 | membership | membership, setting, AI defaults (all four in one), agent models |
| 3 | setting, `ai_configs` × 4, `agent_models` | |
| **Statements** | **8** | **5** |

1. **Read the four AI defaults in one statement.** `findDefaultConfig` runs once for each of chat, embeddings, decisions and rerank, and differs only in
   `scope`. Read every default of the workspace at once and remember it for the request, as each is now:

   ```sql
   select … from ai_configs where tenant_id = $1 and is_default
   ```

   A partial unique index already allows only one default for each scope, so this returns at most one row a scope and is served by that index. It is one
   function in kit-ai, so everything that resolves a model gains: search (`/api/global-search`) and Echo's answers read these rows as well. It fetches
   sealed keys for scopes nobody asked for, on the server only, as today's four reads do.
2. **Start the membership check with the rest** and answer only if it passes. What is read alongside it is settings, not anyone's messages.
3. **In the browser**, change `refetchOnWindowFocus: 'always'` to `true`, so its 5-minute freshness counts. Someone who agreed on their phone may see the
   question here for up to 5 minutes more. Agreeing twice does no harm.

The AI company's name cannot simply be skipped when nothing is asked: installed phones refuse an answer without it.

## 5. The channel routes

Measured over 14 recent requests each. A step is a wait for the database, about 15 ms; statements in one step run together.

| Route | Median | Steps | Statements | Steps after | Statements after |
|---|---|---|---|---|---|
| `GET /channels` | 90 ms | 5 | 6 | 3 | 5 |
| `GET /channels/:id` | 74 ms | 4 | 5 | 3 | 4 |
| `GET …/thread` | 93 ms | 5 | 9 | 4 | 9 |
| `GET /channels/:id/messages` | 75 ms | 4 | 8 | 4 | 8 |
| `GET /channels/:id/changes` | 63 ms | 3, or 4 with something new | 3 or more | the same | the same |

**A. Stop asking for the person's role twice** (`/channels`, `/channels/:id`). `mentionableChannels` reads the role from `tenant_users`, waits, and then
counts people. The check before it has just read that same row: `readableChannel` selects the role and drops it, and `requireWorkspaceMember` could
select it too. Return the role from both and pass it in. It is still the database's answer in the same request, so no rule changes. The other callers of
`mentionableChannels` keep reading it themselves.

**B. Check membership and read the channels together** (`/channels`). Start `requireWorkspaceMember` and the channel query at once. Return nothing unless the
check passes; its refusal wins over any other error. The channel query already returns only channels the person is in. Someone not placed yet is
placed first and then read again, as now, which happens once for each person.

**C. Read the thread's first message and its replies together** (`…/thread`). Both need only the ids in the address. `readableChannel` still finishes before
either starts, and `findRoot` still answers 404 when the first message is not in that channel.

**Left as they are:** `messages` and `changes`. The channel check has to finish before any text is read (`docs/design/02-shape.md`), and the details need
the messages. Joining the check into the message query would save a step, but would put the rule for private conversations in a second place.

**Done when** the steps match the table in a trace, the access tests pass unchanged, including guests and visiting admins, and `pnpm load` is no worse.

## 6. Slow live connections

**Found.** Over a week, connections fall into two groups with nothing between 200 and 300 ms: 77% open in under 200 ms, and 23% take 300 ms to 1 second.
What separates them is how long since the last one:

| Since the previous connection | Slow |
|---|---|
| Under 10 seconds | 5 of 116 |
| 10 to 60 seconds | 11 of 89 |
| 1 to 10 minutes | 29 of 100 |
| 10 to 60 minutes | 29 of 53 |
| Over an hour | 11 of 15 |

SQL is about 45 ms in both groups. This fits the workspace's hub, a Durable Object, being asleep: Cloudflare puts one to sleep after about 10 idle seconds
and may later move it out of memory. The gaps are counted across all workspaces, and the hub has no span, so this is a strong pattern and not proof.

**Who notices: hardly anyone.** The page does not wait for the connection. When it opens, anything missed is read again. Sending does not wait either,
since events go out after the response. The first event after a quiet spell may arrive about a third of a second late. It gets rarer as a workspace gets busier.

**Recommended: leave it.** Keeping hubs awake means paying for them all day to save that third of a second. Add a span around the call to the hub, in
`accept` and in the sends, so that houston can prove this. Look again if the slow share stays above 20% in a busy workspace.

## Looked at, and left alone

- **The session read** is the largest statement by total time (over 20%), but about half its calls are the bell's. Change 1 deals with those. Caching
  sessions would delay blocking a person or removing them from a workspace, so it is not worth it now.
- **An index for unread notifications.** The count uses `(tenant_id, user_id, created_at)` and takes as long as any other statement. Add one on unread
  rows only if people come to have thousands of notifications.
- **Agent run events and AI usage** are written one row at a time, up to 20 in a trace. They are few, and each is a record that should survive a crash.

## Measuring it again

```bash
export HOUSTON_PROJECT=echo
houston db candidates --since 24h
houston db queries --since 24h --limit 30
houston agg count kind=SERVER --signal spans --by http_route --since 24h
houston agg p50:duration_ns 'name^cron 16' --signal spans --by service_version --since 7d
```

Compare weekdays with weekdays: this was a quiet holiday week with few people, so shares will shift as use grows. After changes 1 and 2, expect the day's
statements to fall by about half for the same use.

A monitor on requests to one route would have caught the bell. Worth adding once it is fixed.
