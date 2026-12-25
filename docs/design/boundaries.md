# Boundaries

## messaging

- **Decision:** a domain of this app, in a new copy of the kit
- **Reason:** no listed reason. The owner's words: "build our own cloudflare hostable version of slack". It is a
  separate product from rocketcrm, with its own address and its own audience (many teams, each in a workspace)
- **Depends on:** the kit's knowledge base, groups, files and chat; `global-search`, by declaring results to it
- **Rejected:** a domain of rocketcrm, because rocketcrm is one internal workspace and Echo hosts other teams;
  a plugin, because no other app will install it
- **Heavy code:** reading a Slack export (a zip). Loaded only by the import job
