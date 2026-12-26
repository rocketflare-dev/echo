import { describe, expect, it } from 'vitest'
import { claimReturnLink, isOwnPage, openedBy, routeLink, safePath } from '../../src/native/links'
import { pageScript } from '../../src/native/page-script'

const app = {
  origin: 'https://app.example.com',
  nativeRoutes: { '/notifications': '/inbox', '/chat/:id': '/conversation/:id' },
}

describe('routeLink', () => {
  it.each([
    ['/documents?q=a#top', { to: 'web', path: '/documents?q=a#top' }],
    ['https://app.example.com/documents', { to: 'web', path: '/documents' }],
    ['/notifications', { to: 'native', href: '/inbox' }],
    ['/notifications/', { to: 'native', href: '/inbox' }],
    ['/chat/42', { to: 'native', href: '/conversation/42' }],
    ['/chat/42/more', { to: 'web', path: '/chat/42/more' }],
    [
      'https://other.test/notifications',
      { to: 'browser', url: 'https://other.test/notifications' },
    ],
    ['mailto:a@b.test', { to: 'browser', url: 'mailto:a@b.test' }],
  ])('sends %s where it belongs', (link, target) => {
    expect(routeLink(link, app)).toEqual(target)
  })

  it.each([
    'https://app.example.com.evil.test/documents',
    'https://app.example.com@evil.test/documents',
    'http://app.example.com/documents',
    'https://app.example.com:8443/documents',
    '//evil.test/documents',
  ])('keeps %s out of the app', link => {
    expect(routeLink(link, app).to).toBe('browser')
  })

  it.each(['intent://x#Intent;end', 'javascript:alert(1)', 'file:///etc/hosts', 'other-app://x'])(
    'follows %s nowhere',
    link => expect(routeLink(link, app)).toEqual({ to: 'nowhere' })
  )
})

describe('the query of a link to a native screen', () => {
  const nativeRoutes = {
    '/chat/:id': '/conversation/:id',
    '/orders': '/(tabs)/orders',
    '/teams/:team/late': '/(tabs)/orders?team=:team&show=late',
    '/help': '/about#help',
  }
  it.each([
    ['is kept', '/chat/42?message=7&thread=3', '/conversation/42?message=7&thread=3'],
    ['is kept after a last slash', '/chat/42/?message=7', '/conversation/42?message=7'],
    ['keeps its encoding', '/chat/42?q=a%26b+c%23d', '/conversation/42?q=a%26b+c%23d'],
    ['loses the hash', '/chat/42?message=7#top', '/conversation/42?message=7'],
    ['may be empty', '/chat/42?', '/conversation/42'],
    ['reaches a tab', '/orders?page=2', '/(tabs)/orders?page=2'],
    ['goes before a hash of the target', '/help?q=a', '/about?q=a#help'],
    ['is not the path', '/documents?to=/chat/42', null],
    // Anyone can write a link.
    ['cannot replace what the path says', '/chat/42?id=9&message=7', '/conversation/42?message=7'],
    ['cannot do so encoded', '/chat/42?%69d=9&i%64=8', '/conversation/42'],
    ['cannot do so by repeating it', '/chat/42?id=9&id=8', '/conversation/42'],
    ['gives a repeated name once, the first', '/chat/42?m=1&n=2&m=3', '/conversation/42?m=1&n=2'],
    [
      'joins the query of the target, which wins',
      '/teams/a/late?show=all&team=b&page=2',
      '/(tabs)/orders?team=a&show=late&page=2',
    ],
    [
      'gets no name out of the path',
      '/teams/a&show=all+b/late',
      '/(tabs)/orders?team=a%26show=all%2Bb&show=late',
    ],
    [
      'cannot set what the router keeps for itself',
      '/chat/42?__internal_expo_router_no_animation=1&__proto__=1&%23=x&=y&message=7',
      '/conversation/42?message=7',
    ],
    [
      'cannot name another screen',
      '/chat/42?/../../approval/9',
      '/conversation/42?/../../approval/9',
    ],
  ])('%s', (_, link, href) => {
    const target = routeLink(link, { ...app, nativeRoutes })
    expect(target).toEqual(href ? { to: 'native', href } : { to: 'web', path: link })
  })
})

describe('paths and pages from outside', () => {
  it('opens a path only on this origin', () => {
    expect(safePath('/documents?q=1')).toBe('/documents?q=1')
    for (const bad of ['//evil.test', 'https://evil.test', '/\\evil.test', '@evil.test', undefined])
      expect(safePath(bad)).toBe('/')
  })

  it('compares origins, not prefixes', () => {
    expect(isOwnPage('https://app.example.com/x', app.origin)).toBe(true)
    expect(isOwnPage('https://app.example.com.evil.test/', app.origin)).toBe(false)
    expect(isOwnPage('about:blank', app.origin)).toBe(false)
  })
})

describe('claimReturnLink', () => {
  it.each(['acme://auth?code=x&state=y', 'acme:///auth?code=x', '/auth?code=x', 'acme://auth/'])(
    'keeps %s from the router',
    link => expect(claimReturnLink(link, 'acme')).toBeNull()
  )
  it.each(['acme://web?path=/documents', '/inbox', 'acme://authors', '/authors'])(
    'leaves %s to the router',
    link => expect(claimReturnLink(link, 'acme')).toBe(link)
  )
})

describe('openedBy', () => {
  const links = {
    ...app,
    scheme: 'acme',
    appLinks: { '/t/:id': '/tickets/:id?from=link', '/c/:id': '/chat/:id?from=short' },
  }
  const web = (path: string) => `/web?path=${encodeURIComponent(path)}`
  it.each([
    ['acme://documents/7?tab=a#b', web('/documents/7?tab=a#b')],
    ['acme:documents/7', web('/documents/7')],
    ['acme:///documents/7', web('/documents/7')],
    ['ACME://documents/7', web('/documents/7')],
    ['/documents/7', web('/documents/7')],
    ['acme:t/7', web('/tickets/7?from=link')],
    // The page reads its own query, so only a name the short link sets itself is refused.
    ['acme:t/7?tab=a&tab=b&id=9#c', web('/tickets/7?from=link&tab=a&tab=b&id=9#c')],
    ['acme:t/7?from=evil', web('/tickets/7?from=link')],
    ['acme:c/42?message=7&id=9', '/conversation/42?from=short&message=7'],
    ['acme://chat/42', '/conversation/42'],
    ['acme://chat/42?message=7&id=9#top', '/conversation/42?message=7'],
    ['acme://notifications', '/inbox'],
    ['acme://', '/'],
    ['/', '/'],
    ['', '/'],
    // A screen's own address is not a link: it would skip the checks its web page has.
    ['acme://approval/9', web('/approval/9')],
    ['acme://web?path=https://evil.test', web('/web?path=https://evil.test')],
    ['acme:////evil.test/x', web('/evil.test/x')],
    ['acme:\\\\evil.test', '/'],
    ['https://evil.test/x', '/'],
  ])('%s', (link, screen) => expect(openedBy(link, links)).toBe(screen))

  it.each(['acme://auth?code=x', 'https://app.example.com/api/hooks/mobile/return?code=x'])(
    'keeps the sign-in link %s from the router',
    link => expect(openedBy(link, links)).toBeNull()
  )
})

describe('the page script', () => {
  /** Clicks a link on `https://app.example.com/` and answers what the app is told, if anything. */
  function click(href: string, download = false) {
    const posted: string[] = []
    const onClick: ((e: unknown) => void)[] = []
    const styles: { id?: string }[] = []
    const document = {
      createElement: () => ({}),
      // Android's first run can come before there is an <html>.
      documentElement: null as null | { appendChild: (el: { id?: string }) => void },
      getElementById: (id: string) => styles.find(el => el.id === id) ?? null,
      addEventListener: (_: string, fn: (e: unknown) => void) => {
        onClick.push(fn)
      },
    }
    const window = {
      ReactNativeWebView: { postMessage: (m: string) => posted.push(m) },
      dispatchEvent: () => true,
    }
    const run = new Function('document', 'window', 'location', pageScript(app, 'mine'))
    // It is injected more than once, and must hide and listen once.
    for (let i = 0; i < 3; i++) {
      run(document, window, { origin: app.origin, protocol: 'https:' })
      document.documentElement ??= { appendChild: el => void styles.push(el) }
    }
    expect(styles).toHaveLength(1)
    const link = { href: new URL(href, app.origin).href, hasAttribute: () => download }
    let stopped = false
    expect(onClick).toHaveLength(1)
    onClick[0]?.({
      target: { closest: () => link },
      preventDefault: () => {
        stopped = true
      },
      stopPropagation: () => {},
    })
    expect(stopped).toBe(posted.length > 0)
    return posted.map(m => JSON.parse(m).link)
  }

  it('hands over native routes and other sites, and nothing else', () => {
    expect(click('/chat/42')).toEqual(['https://app.example.com/chat/42'])
    expect(click('/chat/42?message=7#top')).toEqual([
      'https://app.example.com/chat/42?message=7#top',
    ])
    expect(click('/documents?to=/chat/42')).toEqual([])
    expect(click('https://other.test/')).toEqual(['https://other.test/'])
    expect(click('/documents')).toEqual([])
    expect(click('/notifications', true)).toEqual([])
  })
})
