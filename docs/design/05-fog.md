# Fog

| Open question | Who can answer | By stage |
|---|---|---|
| The company's legal name, for the licence | the owner | before sign-off, or left open |
| Echo's own Google client: someone must create it in Google's console | the owner | 2 |
| Who the platform admin is, who approves requests, and who owns the Rocketflare workspace | the owner | 2 |
| Is a separate staging copy wanted, or production only, as for rocketcrm? | the owner | 2 |
| Is browser push on phones enough, through an installed web page, or is a native app needed? | the owner, after using it | 4 |
| How long messages are kept, per workspace or for all, and whether a policy needs a limit | the owner, with advice | 3 |
| The largest file people need to share (100 MB assumed), and the R2 key pair for it | the owner | 3 |
| Which AI model, and whose key. With none, the kit uses Cloudflare Workers AI | the owner | 5 |
| Terms of use and a privacy notice: Echo will hold other companies' conversations | the owner, with advice | before the first outside workspace |
| Whether outside workspaces ever pay | the owner | after 7 |
| Daily AI spending limit per workspace | the owner | 5 |
| Which Slack plan, and does its export include private channels and direct messages? If so, import those too? Public only is assumed | the Slack workspace's owner | 6 |
| Which Slack people have no rocketflare.dev account, and how their messages are shown | the owner | 6 |
| How guests sign in: email links, or any Google account | the owner | 7 |
| What guests may do: upload files, start direct messages, use Ask Echo | the owner | 7 |

One known consequence for Stage 7: public threads are indexed as readable by the whole workspace. Before
the first guest joins, search, Ask Echo and @echo must limit guests to their own channels.
