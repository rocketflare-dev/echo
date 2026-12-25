/**
 * The `joining` domain, shared half: which company's people join which workspace when they sign in.
 *
 *   GET     /api/joining/domain   → `workspaceDomainSchema`
 *   DELETE  /api/joining/domain   → 204: colleagues wait for approval again; nobody loses access
 *
 * Both for the workspace's owners and admins.
 *
 * - Approving a request into a NEW workspace ties the person's company domain to it. Approving someone
 *   into an existing one ties nothing. A domain belongs to one workspace, the first to have it
 * - A platform admin on `BOOTSTRAP_ADMIN_EMAILS` who signs in with no workspace, and whose domain has
 *   none, gets it: created, owned by them, and tied
 * - A person joins as a member, only on proof that the address is theirs now: a sign-in link, or a
 *   Google account whose Workspace (`hd`) is that domain. A personal Google account made with a work
 *   address, and Microsoft, prove less: those people wait for approval
 * - Someone removed from the workspace, or who left it, is not added back
 */
import type { SharedDomain } from '@rocketflare/kit-contracts/plugins/types'
import { z } from 'zod'

export const JOINING_ID = 'joining'
/** `manage`: owners and admins. */
export const WORKSPACE_DOMAIN_SUBJECT = 'WorkspaceDomain'
export const JOINING_DOMAIN_ENTITY = 'joining:domain'

export const joiningShared = {
  id: JOINING_ID,
  label: 'Joining',
  subjects: [WORKSPACE_DOMAIN_SUBJECT],
} as const satisfies SharedDomain

/** Mailboxes anyone can have, so they say nothing about where a person works. */
const PUBLIC_EMAIL_DOMAINS: ReadonlySet<string> = new Set(
  `gmail.com googlemail.com outlook.com outlook.co.uk outlook.fr outlook.de outlook.es hotmail.com
  hotmail.co.uk hotmail.fr hotmail.de hotmail.es hotmail.it live.com live.co.uk live.fr live.nl msn.com
  yahoo.com yahoo.co.uk yahoo.co.in yahoo.co.jp yahoo.fr yahoo.de yahoo.es yahoo.it yahoo.ca
  yahoo.com.au yahoo.com.br ymail.com rocketmail.com aol.com icloud.com me.com mac.com proton.me
  protonmail.com protonmail.ch pm.me gmx.com gmx.net gmx.de gmx.at gmx.ch web.de mail.com email.com
  t-online.de freenet.de zoho.com zohomail.com yandex.com yandex.ru mail.ru bk.ru inbox.ru list.ru
  fastmail.com fastmail.fm hey.com tutanota.com tutanota.de tuta.io tuta.com mailbox.org posteo.de
  hushmail.com duck.com qq.com foxmail.com 163.com 126.com sina.com naver.com daum.net hanmail.net
  rediffmail.com comcast.net verizon.net att.net sbcglobal.net bellsouth.net cox.net charter.net
  earthlink.net optonline.net btinternet.com btopenworld.com sky.com virginmedia.com ntlworld.com
  talktalk.net blueyonder.co.uk tiscali.co.uk orange.fr wanadoo.fr free.fr laposte.net sfr.fr neuf.fr
  libero.it virgilio.it alice.it tin.it telefonica.net terra.com.br uol.com.br bol.com.br bigpond.com
  optusnet.com.au rogers.com shaw.ca sympatico.ca telus.net eircom.net ziggo.nl kpnmail.nl planet.nl
  telenet.be skynet.be bluewin.ch wp.pl o2.pl onet.pl interia.pl seznam.cz mailinator.com
  guerrillamail.com yopmail.com 10minutemail.com temp-mail.org`.split(/\s+/)
)

/** The company domain of an address, lower-cased, or `null` for a public mailbox. Exact: never a parent. */
export function companyDomainOf(email: string): string | null {
  const address = email.trim().toLowerCase()
  const at = address.lastIndexOf('@')
  const domain = at > 0 ? address.slice(at + 1) : ''
  return domain.includes('.') && !PUBLIC_EMAIL_DOMAINS.has(domain) ? domain : null
}

export const workspaceDomainSchema = z.object({ domain: z.string().nullable() })
export type WorkspaceDomain = z.infer<typeof workspaceDomainSchema>
