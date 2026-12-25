# Security Policy

## Reporting a vulnerability

Please **do not** open a public issue for anything exploitable in Echo. Report it
privately, through the repository's private vulnerability reporting or to
`security@rocketflare.dev`, with the affected area, reproduction steps and the impact you
believe it has. You will get an acknowledgement, and a fix or a reasoned response, before anything
is made public.

A vulnerability in the starter kit this app was built from (Rocketflare) can also be reported
upstream: https://github.com/rocketflare-dev/rocketflare/security/advisories/new

## Taking fixes from the kit

The kit's security fixes arrive in its releases. Port them into this app with `/rf-upgrade`
(or `pnpm kit:upgrade`).

## Auditing this app

`/rf-security` reviews this codebase against `docs/THREAT-MODEL.md`; how to run it, what it
costs and how to read it are in `.claude/skills/rf-security/guide.md`.
