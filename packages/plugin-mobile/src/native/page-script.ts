/** What a web screen runs in its page. */
import { SHELL_KEY, SHELL_READY_EVENT } from '../contracts/bridge'
import type { MobileConfig } from './config'
import { routePattern } from './links'

/** The app's own navigation stands in for the web shell's. */
const HIDE_SHELL = '.app-header,#app-drawer-side{display:none!important}'

/**
 * Hands the app every tapped link that leaves this page's web screen (one a native screen replaces,
 * and one to another site), and gives the page its half of the bridge. A page that navigates from
 * code is not seen here. `secret` marks what this script sends, and is given to no other site.
 */
export function pageScript(
  { origin, nativeRoutes }: Pick<MobileConfig, 'origin' | 'nativeRoutes'>,
  secret: string
): string {
  const patterns = JSON.stringify(Object.keys(nativeRoutes).map(routePattern))
  return `(function () {
  if (location.origin !== ${JSON.stringify(new URL(origin).origin)}) return;
  // The first run may come before the page has an <html>, or have its style parsed away.
  if (document.documentElement && !document.getElementById('mobile-app')) {
    var css = document.createElement('style');
    css.id = 'mobile-app';
    css.textContent = ${JSON.stringify(HIDE_SHELL)};
    document.documentElement.appendChild(css);
  }
  if (window.__mobileApp) return;
  window.__mobileApp = true;
  var send = function (message) {
    message.secret = ${JSON.stringify(secret)};
    window.ReactNativeWebView.postMessage(JSON.stringify(message));
  };
  window.${SHELL_KEY} = Object.freeze({ post: function (text) { send({ call: String(text) }) } });
  window.dispatchEvent(new CustomEvent(${JSON.stringify(SHELL_READY_EVENT)}));
  var native = ${patterns}.map(function (p) { return new RegExp(p) });
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || a.hasAttribute('download')) return;
    var u;
    try { u = new URL(a.href) } catch (_) { return }
    var mine = u.origin === location.origin;
    if (mine && !native.some(function (r) { return r.test(u.pathname) })) return;
    if (u.protocol === 'javascript:' || u.protocol === 'blob:') return;
    e.preventDefault();
    e.stopPropagation();
    send({ link: u.href });
  }, true);
})(); true;`
}
