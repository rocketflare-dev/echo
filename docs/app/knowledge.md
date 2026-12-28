# Documents and facts

The Knowledge base is the kit's. It is in the main panel, for every member; Re-ranking alone stays in Settings. This is what Echo does with it: `apps/web/src/messaging/server/echo/documents.ts`,
pinned in `apps/web/tests/messaging/api/echo-documents.test.ts`.

## Whose documents

| Asked in | Echo reads |
|---|---|
| Ask Echo | what the asker may open: open to the workspace, their own, or shared with a group of theirs |
| A private channel or direct message | documents open to the whole workspace, and the files added from that conversation |
| A public channel | only documents open to the whole workspace, whoever asks |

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
- **Never from messages, nor from a private conversation's files**: `facts/internal/extract.ts` in kit-ai refuses them
  (`docs/design/02-shape.md`). Showing facts from a private channel to its members only is not built. It needs names first seen there hidden too, admins' review lists included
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
