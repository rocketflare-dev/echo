/**
 * Slack's incoming-webhook payloads as Echo's posts (docs/design/apps-that-post.md, "The Slack-style door").
 *
 * Where the payloads come from:
 * - Houston: COPIED, the `slack` value that `formatNotices` and `formatIssueNotices` in Houston's worker made
 *   for a sample monitor and two issues, run on 30 December 2026
 * - Grafana, Sentry, the GitHub Actions Slack actions and Uptime Kuma: WRITTEN FROM MEMORY of their shapes,
 *   not recorded from the tools
 */
import { postSchema } from '@rocketflare/shared/apps/index'
import { newCardSchema } from '@rocketflare/shared/cards/index'
import { cardBody } from '@rocketflare/shared/cards/text'
import { splitMentions } from '@rocketflare/shared/mentions/index'
import { plainText } from '@rocketflare/shared/messages/format'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { describe, expect, it } from 'vitest'
import { readSlack, type SlackPost, slackPayload } from '@/messaging/server/apps/slack'

/** What the server does with it: it passes `postSchema`, and this is the body kept. */
function body(post: SlackPost): string {
  const parsed = postSchema.parse(post)
  return parsed.card
    ? cardBody({ ...parsed.card, above: parsed.text || undefined })
    : (parsed.text as string)
}

function read(payload: unknown): SlackPost {
  const post = readSlack(payload)
  if (typeof post === 'string') throw new Error(post)
  const said = body(post)
  expect(said.length).toBeLessThanOrEqual(MESSAGE_BODY_MAX)
  // Nobody is reached and Echo is not asked.
  expect(splitMentions(said).filter(part => part.kind !== 'text')).toEqual([])
  return post
}

const card = (payload: unknown) => newCardSchema.parse(read(payload).card)
const section = (text: string) => ({ type: 'section', text: { type: 'mrkdwn', text } })
const button = (text: string, url?: string) => ({
  type: 'button',
  text: { type: 'plain_text', text },
  ...(url && { url }),
})

const ORIGIN = 'https://houston.example.com'

/** Copied from Houston. */
const HOUSTON_MONITOR = {
  text: '[FIRING] API <errors> & *latency*: 2 groups changed',
  blocks: [
    section(
      `<${ORIGIN}/monitors/mon1?project=echo|API &lt;errors&gt; &amp; *latency*> · Echo\n*FIRING* \`web\` 12\n*RESOLVED* \`(none)\` 0\ncount &gt; 5 over 5m per service · 2026-12-30 09:00–09:05 UTC · <${ORIGIN}/explorer?project=echo&from=1798621200000&to=1798621500000&agg=count&by=service|Explorer>`
    ),
  ],
}

/** Copied from Houston. */
const HOUSTON_ISSUES = {
  text: '[REGRESSED] Echo: 1 regressed and 1 new issues',
  blocks: [
    `<${ORIGIN}/issues?env=production&project=echo|Echo> · 1 regressed and 1 new issues`,
    `*REGRESSED* <${ORIGIN}/issues/i1?project=echo|TypeError: &lt;x&gt; is not a function>\nweb · production · 0.27.0 · send (post.ts)`,
    `*NEW* <${ORIGIN}/issues/i2?project=echo|Timeout_waiting *for* db>\njobs · no environment`,
  ].map(text => ({ ...section(text), text: { type: 'mrkdwn', text, verbatim: true } })),
}

/** From memory. */
const GRAFANA = {
  channel: '#alerts',
  username: 'Grafana',
  attachments: [
    {
      color: '#D63232',
      title: '[FIRING:1] High CPU (web-1)',
      title_link: 'https://grafana.example.com/alerting/list',
      text: '**Firing**\n\nValue: B=93\nSource: <https://grafana.example.com/alerting/grafana/abc/view|view>',
      fallback: '[FIRING:1] High CPU (web-1)',
      footer: 'Grafana v11.2.0',
      footer_icon: 'https://grafana.com/static/assets/img/fav32.png',
      ts: 1798621200,
    },
  ],
}

/** From memory: the older Slack integration's attachment. */
const SENTRY = {
  attachments: [
    {
      fallback: '[web] TypeError: x is undefined',
      color: '#E03E2F',
      title: 'TypeError: x is undefined',
      title_link: 'https://sentry.io/organizations/acme/issues/1/',
      text: 'at send (post.ts)',
      fields: [
        { title: 'environment', value: 'production', short: true },
        { title: 'release', value: 'web@1.2.0', short: true },
      ],
      footer: 'WEB-1 via Alert rule',
    },
  ],
}

/** From memory: `8398a7/action-slack`. */
const GITHUB_ACTION = {
  text: ':white_check_mark: Succeeded GitHub Actions',
  attachments: [
    {
      color: 'good',
      fields: [
        { title: 'repo', value: '<https://github.com/acme/app|acme/app>', short: true },
        { title: 'commit', value: '<https://github.com/acme/app/commit/abc|abc1234>', short: true },
        { title: 'workflow', value: 'CI', short: true },
      ],
    },
  ],
}

/** From memory: `slackapi/slack-github-action` with the blocks a workflow commonly writes. */
const GITHUB_BLOCKS = {
  text: 'Deploy finished',
  blocks: [
    { type: 'header', text: { type: 'plain_text', text: 'Deploy finished' } },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: '*Repository:*\nacme/app' },
        { type: 'mrkdwn', text: '*Run:*\n<https://github.com/acme/app/actions/runs/1|#1>' },
      ],
    },
    { type: 'divider' },
    {
      type: 'actions',
      elements: [button('View run', 'https://github.com/acme/app/actions/runs/1')],
    },
  ],
}

/** From memory. */
const UPTIME_KUMA = {
  text: 'Uptime Kuma Alert',
  channel: '#alerts',
  username: 'Uptime Kuma',
  icon_emoji: ':robot_face:',
  attachments: [
    {
      color: '#e01e5a',
      blocks: [
        { type: 'header', text: { type: 'plain_text', text: 'Uptime Kuma Alert' } },
        {
          type: 'section',
          fields: [
            { type: 'mrkdwn', text: '*Message*\n[Site] [:red_circle: Down] timeout of 48000ms' },
            { type: 'mrkdwn', text: '*Time (UTC)*\n2026-12-30 09:00:00' },
          ],
        },
        { type: 'actions', elements: [button('Visit site', 'http://intranet.local')] },
      ],
    },
  ],
}

describe('what real tools send', () => {
  it("R2 Houston's monitor alert keeps its links, lines and marks", () => {
    const post = read(HOUSTON_MONITOR)
    expect(post.text).toBeUndefined()
    const said = plainText(body(post), [], true)
    expect(said.split('\n')[0]).toBe(
      `API <errors> & *latency* (${ORIGIN}/monitors/mon1?project=echo) · Echo`
    )
    expect(said).toContain('FIRING web 12\nRESOLVED (none) 0\ncount > 5 over 5m per service')
    expect(said).toContain('Explorer (https://houston.example.com/explorer?project=echo&from=')
    expect(said).not.toContain('2 groups changed')
  })

  it("R2 Houston's issue alert keeps each issue", () => {
    const said = plainText(body(read(HOUSTON_ISSUES)), [], true)
    expect(said).toContain(`TypeError: <x> is not a function (${ORIGIN}/issues/i1?project=echo)`)
    expect(said).toContain(`Timeout_waiting *for* db (${ORIGIN}/issues/i2?project=echo)`)
    expect(said).toContain('jobs · no environment')
  })

  it('R2 Grafana', () => {
    const made = card(GRAFANA)
    expect(made).toMatchObject({
      title: '[FIRING:1] High CPU (web-1)',
      url: 'https://grafana.example.com/alerting/list',
      status: { tone: 'bad' },
    })
    expect(made.text).toContain('Value: B=93')
    expect(made.text).toContain('[view](https://grafana.example.com/alerting/grafana/abc/view)')
    expect(made.text).toContain('Grafana v11.2.0')
    expect(made.text).not.toContain('[FIRING:1]')
  })

  it('R2 Sentry', () => {
    const made = card(SENTRY)
    expect(made.title).toBe('TypeError: x is undefined')
    expect(made.status?.tone).toBe('bad')
    expect(made.fields.map(f => [f.name, f.value])).toEqual([
      ['environment', 'production'],
      ['release', 'web@1.2.0'],
    ])
  })

  it('R2 GitHub Actions, as attachments: the text stands above', () => {
    expect(read(GITHUB_ACTION).text).toBe(':white_check_mark: Succeeded GitHub Actions')
    const made = card(GITHUB_ACTION)
    expect(made.status?.tone).toBe('good')
    expect(made.fields[0]).toEqual({
      name: 'repo',
      value: 'acme/app',
      url: 'https://github.com/acme/app',
    })
    expect(made.fields[2]).toEqual({ name: 'workflow', value: 'CI' })
  })

  it('R2 GitHub Actions, as blocks: the text is only the fallback', () => {
    expect(read(GITHUB_BLOCKS).text).toBeUndefined()
    const made = card(GITHUB_BLOCKS)
    expect(made.title).toBe('Deploy finished')
    expect(made.fields).toEqual([
      { name: 'Repository', value: 'acme/app' },
      { name: 'Run', value: '#1', url: 'https://github.com/acme/app/actions/runs/1' },
    ])
    expect(made.actions).toEqual([
      { label: 'View run', url: 'https://github.com/acme/app/actions/runs/1' },
    ])
  })

  it('R2 Uptime Kuma, its http button as words with the address', () => {
    const made = card(UPTIME_KUMA)
    expect(made.title).toBe('Uptime Kuma Alert')
    expect(made.status?.tone).toBe('bad')
    expect(made.fields[0]?.name).toBe('Message')
    expect(made.actions).toEqual([])
    expect(made.text).toBe('Visit site: http://intranet.local')
  })
})

describe("Slack's marks", () => {
  const said = (text: string) => read({ text }).text

  it.each([
    ['*bold* _it_ ~no~ `code`', '*bold* _it_ ~no~ `code`'],
    ['<https://a.example|the words>', '[the words](https://a.example)'],
    ['<https://a.example/x?a=1&amp;b=2>', 'https://a.example/x?a=1&b=2'],
    ['<mailto:a@b.co|Ann>', 'Ann (a@b.co)'],
    ['<mailto:a@b.co|a@b.co>', 'a@b.co'],
    ['a &lt; b &amp;&amp; c &gt; d', 'a < b && c > d'],
    ['&amp;lt;', '&lt;'],
    ['<!channel> <!here> <!everyone>', '@channel @here @everyone'],
    ['<@U123> in <#C1|general>', '@someone in #general'],
    ['due <!date^1798621200^{date}|30 Dec>', 'due 30 Dec'],
    ['<https://evil.example|https://bank.example>', 'https://bank.example (https://evil.example)'],
    ['see ```a &lt; b``` now', 'see \n```\na < b\n```\nnow'],
  ])('reads %s', (sent, kept) => expect(said(sent)).toBe(kept))

  it.each([
    '&lt;@channel&gt;',
    '&lt;@echo&gt;',
    '<@channel>',
    '<<@channel>>',
    '<<@<@channel>>>',
    '&lt;<@|x>channel&gt;',
    '```<@echo>```',
    '&lt;@ann@example.com&gt;',
  ])('lets %s reach nobody', sent => {
    for (const payload of [
      { text: sent },
      { blocks: [section(sent), { type: 'header', text: { type: 'plain_text', text: sent } }] },
      { attachments: [{ title: sent, fields: [{ title: sent, value: sent }] }] },
    ]) {
      const post = readSlack(payload)
      if (typeof post !== 'string') expect(body(post)).not.toMatch(/<@/)
    }
  })

  it('does not join a token out of two runs of rich text', () => {
    const elements = [
      { type: 'text', text: '<' },
      { type: 'text', text: '@channel>' },
    ]
    read({ blocks: [{ type: 'rich_text', elements: [{ type: 'rich_text_section', elements }] }] })
  })
})

describe('blocks and attachments', () => {
  it('reads rich_text with its links, marks and lists', () => {
    const made = card({
      blocks: [
        {
          type: 'rich_text',
          elements: [
            {
              type: 'rich_text_section',
              elements: [
                { type: 'text', text: 'Hello ' },
                { type: 'text', text: 'all', style: { bold: true } },
                { type: 'text', text: ' *as typed* ' },
                { type: 'link', url: 'https://a.example', text: 'here' },
                { type: 'broadcast', range: 'channel' },
              ],
            },
            {
              type: 'rich_text_list',
              style: 'bullet',
              elements: [{ type: 'rich_text_section', elements: [{ type: 'text', text: 'one' }] }],
            },
          ],
        },
      ],
    })
    expect(plainText(made.text as string, [], true)).toBe(
      'Hello all *as typed* here (https://a.example)@channel\n• one'
    )
  })

  it('keeps the text of what it cannot draw, and a picture as a link', () => {
    const made = card({
      blocks: [
        { type: 'mystery', text: { type: 'plain_text', text: 'kept' } },
        { type: 'input' },
        { type: 'image', alt_text: 'graph', image_url: 'https://a.example/g.png' },
        { type: 'context', elements: [{ type: 'mrkdwn', text: 'a' }, { type: 'image' }] },
      ],
    })
    expect(made.text).toBe('kept\n[graph](https://a.example/g.png)\na')
  })

  it('moves what does not fit: fields to the text, long values too, http links as words', () => {
    const made = card({
      attachments: [
        {
          title: 'T',
          title_link: 'http://a.example/t',
          fields: [
            ...Array.from({ length: 12 }, (_, i) => ({ title: `f${i}`, value: `v${i}` })),
            { title: 'long', value: 'x '.repeat(400) },
          ],
          actions: Array.from({ length: 7 }, (_, i) => ({
            type: 'button',
            text: `b${i}`,
            url: `https://a.example/${i}`,
          })),
        },
      ],
    })
    expect(made.url).toBeUndefined()
    expect(made.text).toContain('http://a.example/t')
    expect(made.fields).toHaveLength(10)
    expect(made.text).toContain('f11: v11')
    expect(made.text).toContain('long: x x')
    expect(made.actions).toHaveLength(5)
    expect(made.text).toContain('b6: https://a.example/6')
  })

  it('uses the fallback only when there is nothing else', () => {
    expect(card({ attachments: [{ fallback: 'said', color: 'warning' }] })).toMatchObject({
      text: 'said',
      status: { tone: 'warning' },
    })
    expect(card({ attachments: [{ text: 'a', fallback: 'b' }] }).text).toBe('a')
  })

  it.each([
    ['#2eb67d', 'good'],
    ['#36a64f', 'good'],
    ['#ECB22E', 'warning'],
    ['#f00', 'bad'],
    ['#439FE0', undefined],
    ['#cccccc', undefined],
    ['danger', 'bad'],
  ])('reads the colour %s as %s', (color, tone) =>
    expect(card({ attachments: [{ color, text: 'a' }] }).status?.tone).toBe(tone)
  )

  it('makes text of buttons alone, and falls back to the text when the blocks hold nothing', () => {
    expect(
      card({ blocks: [{ type: 'actions', elements: [button('Go', 'https://a.example')] }] })
    ).toMatchObject({ text: 'Go: https://a.example', actions: [] })
    expect(read({ text: 'plain', blocks: [{ type: 'divider' }] })).toEqual({ text: 'plain' })
  })

  it('sends a long card of only words as text, so that it is not cut at 3000', () => {
    const post = read({ blocks: [section('a line of words\n'.repeat(250)), section('the end')] })
    expect(post.card).toBeUndefined()
    expect(post.text).toContain('the end')
  })

  it('cuts at a line', () => {
    const line = `<https://a.example/${'p'.repeat(80)}|a link>`
    const made = card({ attachments: [{ title: 'T', text: `${line}\n`.repeat(100) }] })
    const lines = (made.text as string).split('\n')
    expect(lines.at(-1)).toBe('…')
    expect(lines.at(-2)).toMatch(/^\[a link\]\(https:\/\/a\.example\/p+\)$/)
  })
})

describe('refusals and hostile input', () => {
  it.each([null, undefined, 'text', 3, [], true])('%s is invalid', payload =>
    expect(readSlack(payload)).toBe('invalid_payload')
  )

  it.each([
    {},
    { text: '' },
    { text: '  \n ' },
    { text: '\u0000' },
    { blocks: [] },
    { blocks: 'no' },
    { attachments: [{ color: 'good' }] },
    { blocks: [null, 1, { type: 'section' }] },
    { channel: '#a', username: 'b' },
  ])('%j has no text', payload => expect(readSlack(payload)).toBe('no_text'))

  const nest = (depth: number) => {
    let value: unknown = 'deep'
    for (let i = 0; i < depth; i++)
      value = { type: 'rich_text_section', elements: [value], text: value, blocks: [value] }
    return value
  }
  const many = <T>(one: T) => Array.from({ length: 5000 }, () => one)

  it.each([
    ['angles', { text: '<'.repeat(1_000_000) }],
    ['ampersands', { text: '&amp'.repeat(200_000) }],
    ['one long line', { text: 'a'.repeat(1_000_000) }],
    ['lone signs', { blocks: many(section(`${'*a _b ~c `d [e ('.repeat(1000)}`)) }],
    ['brackets', { blocks: many(section(`<http://a.example/${')'.repeat(5000)}|[[[[>`)) }],
    ['spaces', { blocks: many(section(`a${' '.repeat(15_000)}b`)) }],
    [
      'plain signs',
      { blocks: many({ type: 'header', text: { type: 'plain_text', text: '*[_'.repeat(5000) } }) },
    ],
    [
      'huge fields',
      { attachments: many({ fields: many({ title: '['.repeat(100), value: '*'.repeat(500) }) }) },
    ],
    ['deep nesting', { blocks: [nest(5000)], attachments: [nest(5000)] }],
    [
      'odd types',
      { text: {}, blocks: [{ type: 1, text: [], fields: {}, elements: 'x' }, section('ok')] },
    ],
    [
      'bad characters',
      {
        blocks: [
          section('a\u0000b \ud800 \u202eback'),
          { type: 'header', text: { type: 'plain_text', text: '😀'.repeat(5000) } },
        ],
      },
    ],
    [
      'bad addresses',
      {
        attachments: [
          {
            title: 't',
            title_link: 'https://u:p@a.example',
            actions: [
              { text: 'x', url: 'javascript:alert(1)' },
              { text: 'y', url: 'https://a b' },
            ],
          },
        ],
      },
    ],
  ])('%s still makes a post, quickly', (_name, payload) => {
    const started = performance.now()
    const post = readSlack(payload)
    if (typeof post !== 'string') body(post)
    else expect(post).toBe('no_text')
    expect(performance.now() - started).toBeLessThan(5000)
  })
})

describe('the request', () => {
  const sent = (body: string, type: string) =>
    slackPayload(
      new Request('https://echo.example/x', {
        method: 'POST',
        body,
        headers: { 'content-type': type },
      })
    )
  const form = 'application/x-www-form-urlencoded'

  it('R2 takes JSON whatever its content type, and a form with payload=', async () => {
    const json = JSON.stringify({ text: 'a & b=c' })
    for (const type of ['application/json', form, 'text/plain'])
      expect(await sent(json, type)).toEqual({ text: 'a & b=c' })
    expect(await sent(new URLSearchParams({ payload: json }).toString(), form)).toEqual({
      text: 'a & b=c',
    })
  })

  it('is undefined when it cannot be read', async () => {
    for (const body of ['', 'nonsense', 'payload=nope', '{', 'a=1'])
      expect(await sent(body, form)).toBeUndefined()
  })
})
