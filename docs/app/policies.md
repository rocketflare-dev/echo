# Policies, reports, blocking and deleting an account

What Google Play and the App Store ask of a chat app. The rules are in the headers of
`packages/shared/src/{policies,reports,blocking,delete-account}/index.ts`; this says how to run it, and why.

## Settings

All in both tomls, all blank by default. Echo is open source: a copy that someone else runs shows its own policies or
none, and never ours. The phone app reads them from the server it is connected to.

| Var | What it does |
|---|---|
| `PRIVACY_POLICY_URL`, `TERMS_URL` | linked from the sign-in page and the phone app, and from the account page where the workspace has no links of its own |
| `DELETE_ACCOUNT_URL` | where someone without the app asks for deletion; sent to the apps, shown nowhere yet |
| `TERMS_VERSION` | the date of those terms. Changing it asks again in each workspace whose terms link is `TERMS_URL` |
| `REPORTS_EMAIL` | told of each report. Blank: nobody outside the workspace is |

Ours are pages of the website (`rocketflare-www`, `/echo/…`). **When the terms change, change `TERMS_VERSION` too.**

## Agreeing

- Every workspace starts with the server's links. **Where there is a terms link each person is asked, once**, so on our server a new
  workspace asks from the start, and a copy that sets no `TERMS_URL` asks nobody. An owner or admin may give the workspace its own links, or
  turn the asking off, in Settings → General (`messaging_agreement_settings`). What was agreed is kept
- Asked are the terms, and apart from them that messages and documents go to the AI company. The company is the one this workspace uses
  (`aiDestinations`), so choosing another provider asks again. So does another terms link
- Cloudflare is named beside another company wherever its small model Clef is there, since it reads for Home (`docs/app/noticing.md`). So is the company of the workspace's decision
  model, TypeSafe where it is set, since it judges what is said in public channels, and of the model that words an earlier answer
- **Not asked, people's words still go to the AI company, which Apple's 5.1.2 wants agreed first.** Leave it on in a workspace that a
  store's reviewer signs in to
- The server records it and does not refuse a message without it: phones with an app older than 0.6.0 have no such
  screen. A request that fails covers nothing
- A reranker or another provider beside those two is not named

## Reports

- In Settings, Reports, for owners and admins; in Admin, Reports, over every workspace, for platform admins. Nobody sees one about
  themselves
- The copy of the one message is what the person reporting chose to send. It is the only way an admin reads anything from
  a private conversation, and it opens nothing else. Remove message works there by the report alone
- Apple expects an answer within 24 hours
- A settled report, and its copy, is deleted after 90 days (`REPORT_KEPT_DAYS`)

## Blocking

Decided by the server for the direct message of the two, notifications, mentions and search. Covering a message is the
screens' work, from `GET /blocks`, so an app older than 0.6.0 covers nothing. Echo reads a blocked person's messages as
anyone's.

## Deleting an account

`DELETE /api/me` blocks the account and signs it out everywhere; the job `messaging.delete-account` does the rest and may stop
anywhere. `users.blocked_source` (`account_deletion`, or `account_deletion:messages` when their messages go too) is the
record that one is under way: an hourly task takes up any older than an hour, and an admin cannot unblock it.

- **Goes:** the account, their conversation with Echo, answers only they could read, photo, unsent files, connections, devices
- **Stays, with no name:** what they said to others, unless they ticked the box; reports, by and about them
- **Passes on:** files others were sent and the Knowledge base's originals, to the longest-standing other owner, else an
  admin, else staff. Holding a file opens nothing
- **A workspace they are alone in is deleted.** People from outside and blocked people count as in it; people only invited do not
- The last owner must hand over first. Should the other owner go meanwhile, the longest-standing admin becomes owner
- **Is still there afterwards:** their name where others typed it, in Echo's public answers and in a workspace's name; their
  bare id in mentions, direct message keys and logs; a keyed hash of the address in each workspace left, so signing up again
  does not walk back in

**Asked for by email** (`/echo/delete-account/` promises it within 30 days): check the request came from the address they sign in with, then
Admin → Users → the person → Delete this account. The same rules and job, and it works for a blocked person and one whose only
workspace is suspended. Tick the box if they asked for their messages to go too. Then answer their email: Echo sends none. Blocking is
not deleting, and Google says so. Pinned in `apps/web/tests/messaging/api/delete-account.test.ts`.

Links: `/profile?delete=1` opens it, and `/delete-account` does so for someone in no workspace. Someone whose only workspace is
suspended is refused before either, and has to write to us.

## The stores' reviewers

A reviewer at Google or Apple has no mailbox of ours, so one address signs in with a password. Two secrets, `REVIEWER_EMAIL` and
`REVIEWER_PASSWORD` (16 characters or more; a shorter one leaves it off). Both blank, there is no trace of it. The rules are in
the header of `packages/shared/src/reviewer/index.ts`.

- They enter the address and press "Email me a sign-in link"; a password is asked for in place of "Check your email", and nothing
  is mailed. In the phone app this is the same page. Somebody who types that exact address learns that it has a password
- It opens the workspace Demo Kitchen, as a member, with two made-up people to report and block, and no other. An account that is in
  another workspace, or is a platform admin's, is refused, so use an address nobody signs in with, and **never invite it anywhere**
- Demo Kitchen is made at the first sign-in. A reviewer may delete the account: the next sign-in makes it again, after the few seconds the
  deletion takes
- They are asked to agree at every sign-in with the password, since one account serves every reviewer
- What a reviewer writes stays there for the next one. Reports from it reach `REPORTS_EMAIL` and Admin → Reports
- **Set them on the live server:** in `apps/web`, `wrangler secret put REVIEWER_EMAIL`, then `wrangler secret put REVIEWER_PASSWORD`. Then give both to
  Google Play (App content → App access) and Apple (App Review Information). Keep them the same: each later update is reviewed too

## Not built

- **A filter for what is posted.** Apple's 1.2 names one. Echo is by invitation, and its admins remove messages and people. Say so in
  the review notes; a list of words an admin sets is the next step if they insist
- **Sign in with Apple.** 4.8 exempts a business app signed in to with a work account
