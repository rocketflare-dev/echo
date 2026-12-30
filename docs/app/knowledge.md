# Documents and facts

The Knowledge base is the kit's. It is in the main panel, for every member. This is what Echo does with it: `apps/web/src/messaging/server/echo/documents.ts`,
pinned in `apps/web/tests/messaging/api/echo-documents.test.ts`.

## Whose documents

| Asked in | Echo reads |
|---|---|
| Ask Echo | what the asker may open: open to the workspace, their own, or shared with a group of theirs |
| A private channel or direct message | documents open to the whole workspace, and the files added from that conversation |
| A public channel | only documents open to the whole workspace, whoever asks; none while a guest is in it |

- So an answer others read never holds a document they could not open, and a document alone never makes an answer private
- An admin gets no more than anyone else, though the Documents page shows them every document
- It is the kit's own four tools over a scope of ours (`documentReach`). The ones the kit hands every run are left out: they would
  read as the asker everywhere, and find threads as documents
- With no document to read, Echo has none of these tools
- What an answer cites is kept with its source messages (`echo_source_ids`) and looked up for each reader. A document closed to the
  asker while Echo was working ends the reply with no answer
- The phone app shows the answer without the links to documents

## Files sent in messages

A document in a message has "Add to Knowledge base" (`server/files/knowledge.ts`), for whoever may read the file. A person
presses it: nothing is added by itself. The copy is a document of its own, keyed by the file, so a file is there once.

| Sent in | Becomes | Found by |
|---|---|---|
| A public channel | an ordinary document of the workspace | everyone |
| A private channel or direct message | a document of `messaging`'s own collection, shared with the conversation's hidden group (`access-group.ts`) | the people in it now |

- The second is guarded by the rule that guards threads (`02-shape.md`): not an owner's or admin's role, nor having added it, opens it.
  Nobody can share it from the Knowledge page. The kit edit is `AccessScope.conversationFiles`, which lets these through where threads
  are left out: the Knowledge page, its search, and Echo's tools
- Its `source` is `messaging:shared-file:<channel>`. A thread's is `messaging:<channel>`, and message search asks for those alone
- Whoever added it or sent the file may take it out. Deleting the message, or clearing a conversation with Echo, takes it too
- Up to 25 MB (`DOCUMENT_UPLOAD_MAX_BYTES`, the kit's 5 raised): the Worker holds the file while it is converted. Its text may be
  500,000 characters. A longer one is marked Failed on the Knowledge page, with the reason
- Pictures are never offered, nor a type the kit cannot read
- Pinned in `apps/web/tests/messaging/api/file-knowledge.test.ts`. The phone app has no button for it yet

## Facts

While the `knowledge-facts` flag is on (Admin, Feature flags), each document whose text is new or changed is read for facts about the
types in `apps/web/src/ask-echo/server/facts.ts`: customers, partners, projects, people and competitors.

- **A fact is as private as its document**: every read goes through the document's own access
- **Never from a private conversation, its files included**: `facts/internal/extract.ts` in kit-ai refuses them
  (`docs/design/02-shape.md`). Public channels are below. Showing facts from a private channel to its members only is not built. It needs names first seen there hidden too, admins' review lists included
- The kit's lists, counts, search box and Settings → Facts leave conversations out too: `libraryScope` (kit-ai's
  `documents/document-visibility.ts`) and `readable` (`facts/unread.ts`), pinned in `private-index.test.ts`
- A document from before the flag was on is read when an admin asks, in Settings → Facts. So is one read by another model or with
  other types
- A document has a day it was written, and its facts are dated by it. One that follows a conversation keeps its own
- A type's name is stored with its facts. Renaming one leaves them behind
- **Read by DeepSeek V4.1 Flash with the least thinking**, unless the workspace has its own provider or picks a model for "Extract
  knowledge facts" in Settings, Agent models (the kit's own choice since 1.25.0). On one real 11 KB
  file, 2026-12-27: 7 and 9 facts, all quoted right, in 12 and 16 s. With no thinking, 1 to 5 s, but it missed people and took
  where a person comes from for where they work. The chat default, GLM 4.7 Flash, found none, or did not answer in a minute. GLM
  5.3 on low made the same mistake about places, at about four times the price. Cloudflare retires models: check the id
- `KNOWLEDGE_TENANT_DAILY_COST_USD` caps a workspace's day. What is left goes on the next day

## Finding facts by meaning

Each fact that may answer something has a vector (`knowledge_fact_vectors`, kit edit; kit-ai's `knowledge/facts/nearest.ts`), of its words as a sentence:
"Tessel (partner), chief executive: Nora Field. Nora Field is the CEO of Tessel". So "who runs Tessel?" finds it. Pinned in
`apps/web/tests/messaging/api/facts-by-meaning.test.ts` and `apps/web/tests/ui/settings-facts.test.tsx`.

- **Used by** Echo's `search_knowledge` (beside the facts about whatever the question names), earlier answers (`docs/app/noticing.md`), and the Facts
  list in search, from three words on. `lookup_facts` still goes by name
- **Made** as soon as a reading ends. A search first does up to 100 that have none: a value a person typed, a renamed customer, facts from before this
- **Again**: Settings → Facts → Finding facts by meaning says how many are not indexed, and has those or all of them indexed (`knowledge.reindex-facts`).
  Changing the embeddings model does it too, as for documents. An old vector goes on finding its fact until the new one is there
- Every read goes through the fact's document, as any read of facts does
- The kit's own tests run on a database of the test kit: `packages/kit-testkit/migrations/0040_echo_fact_vectors.sql` gives it the table. A later kit release
  with a migration of that number conflicts in `meta/_journal.json`: put ours after it
- Measured on 22 invented facts and 36 questions (`apps/evals/scripts/chat-signals/run.ts facts`): `docs/design/signals-from-chat.md`

## Facts from chat

Facts are kept from public channels too, from the words of the workspace's own people and never a guest's, where the flag is on: `apps/web/src/messaging/server/facts/`, pinned in
`apps/web/tests/messaging/api/chat-facts.test.ts`. Why it works this way, and the trial: `docs/design/facts-from-chat.md`.

- **By itself**: a thread, or what is said outside threads, is read once it has been quiet for 15 minutes, or at 50 unread messages. Each
  message counts itself as it is sent (`messaging_fact_reading`), and one delayed job looks. The hourly run finds one that was lost,
  and for three days a stretch whose facts were not read, through a fault or the day's spending limit
- **When asked**: "@echo remember this" (`docs/app/at-echo.md`), which may keep anything. What is read by itself keeps only the declared
  types and keys
- **A stretch is a document nobody can open** (`messaging_fact_stretches`): one message a line, with its time and name. It has no
  chunks, so no search finds it, and `visibleDocuments` leaves it out of everything but the readers of facts (kit edit
  `AccessScope.chatFacts`). Every member may read its facts; a platform admin visiting may not
- **Seeing it work**: the Agents page's Background work tab, for owners and admins (`messaging/server/background/`, extension `agents.sections`),
  lists the chats that wait, how much is unread and when it is read, and what ran, each with its steps. Read now skips the pause.
  A job says that it suggested a decision, or that it read nothing yet (`JobOutcome`). It reads the trace store, where `recordJob` notes a job's channel by id
- **Where somebody works** links to the customer, partner or competitor with exactly that name (`linksTo`, kit edit), whose page then lists
  them. With none, or two, it stays text, and is linked once there is one
- A fact opens its message (`/said/<fact>`), not a document
- **Editing** a message has its stretch read again after the pause. **Deleting** one removes at once what only it said, and its words
  from the stretch
- **Chat is trusted least.** It never replaces or confirms what a document says: the two are shown as a disagreement. Of two things said,
  the later one replaces the earlier (kit edit in `facts/state.ts`)
- Never read: private channels, direct messages, Ask Echo, Echo's own answers, and an answer private to one person
- What was said before this was on is not read
- **Owners and admins turn it off** in Settings → Ask Echo, which deletes what was kept from chat. Members are told in each public
  channel until they press Got it, and in its settings for as long as it is on. The phone app does not say it yet
- Someone who deletes their account leaves no name in the stretches. A fact others know about them, such as whose customer it is, stays
