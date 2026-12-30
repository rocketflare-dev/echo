# Glossary

| On screen | Meaning | Replaces the kit's word | Code name |
|---|---|---|---|
| Workspace | one company or team in Echo, apart from every other | Organisation | `tenant` |
| Channel | a named place to talk; public or private | none | `channel` |
| Direct message | a private conversation between two or more people | none | `channel`, kind `dm` |
| Message | one post | none | `message` |
| Thread | a message and its replies | none | `message` with a parent |
| Mention | naming a person or the channel so they are told | none | `mention` |
| Ask Echo | the assistant's own screen | Chat | `conversation` |
| @echo | the assistant, called from a channel | none | `messaging` agent |
| App | another system that posts messages, with a name, a picture and a key; never a person | none | `app` |
| Card | a message drawn with a title, status, fields and links | none | `card` |

The organisation's word is set once, in `words` in `apps/web/src/brand.ts`. Kit screens to reword: the "Chat" entry and page title. "Members" stays.
