import { GAME_MODES } from 'shared';

const YANDEX_METRIKA_ID = 113120948;
const METRIKA_HOSTS = new Set(['duochess.ru', 'www.duochess.ru']);
const PUBLIC_TITLES = new Map([
  ['/', 'Kaissa'],
  ['/about', 'About | Kaissa'],
  ['/leaderboard', 'Leaderboard | Kaissa'],
  ['/rules/duo', '2v2 rules | Kaissa'],
  ['/rules/double', 'Double Chess rules | Kaissa'],
  ['/rules/bughouse', 'Bughouse rules | Kaissa'],
  ['/rules/crazyhouse', 'Crazyhouse rules | Kaissa'],
  ['/rules/multiplayer', 'Multiplayer rules | Kaissa'],
  ['/play/three-player', 'Three-player chess | Kaissa'],
  ['/play/four-player', 'Four-player chess | Kaissa'],
  ['/play/shuffled-chess', 'Shuffled chess | Kaissa'],
]);
const ACTIONS = new Set(['quick', 'create', 'lobbies']);
const MODES = new Set<string>(GAME_MODES);

type Metrica = (...args: unknown[]) => void;
type AnalyticsWindow = Window & { ym?: Metrica };
type Page = { path: string; title: string };

/** Allow only static public pages and known, non-user-supplied parameters. */
export function publicAnalyticsPage(url: URL): Page | null {
  const title = PUBLIC_TITLES.get(url.pathname);
  if (!title || url.hash) return null;
  const seen = new Set<string>();
  for (const [key, value] of url.searchParams) {
    if (seen.has(key)) return null;
    seen.add(key);
    if (key === 'lang' && (value === 'en' || value === 'ru')) continue;
    if (url.pathname === '/' && key === 'action' && ACTIONS.has(value)) continue;
    if (url.pathname === '/' && key === 'mode' && MODES.has(value)) continue;
    return null;
  }
  // Preserve the language variant, not CTA/action or any free-form input.
  return { path: url.pathname + (url.searchParams.get('lang') === 'en' ? '?lang=en' : ''), title };
}

function relativePublicPage(path: string, origin: string): Page | null {
  try {
    const url = new URL(path, origin);
    return url.origin === origin ? publicAnalyticsPage(url) : null;
  } catch {
    return null;
  }
}

function isClickMapHome(url: URL): boolean {
  return url.protocol === 'https:' && !url.port &&
    url.pathname === '/' && publicAnalyticsPage(url) !== null &&
    [...url.searchParams.keys()].every(key => key === 'lang');
}

function safeReferrer(referrer: string): string | null {
  if (!referrer) return '';
  try {
    const url = new URL(referrer);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return url.origin + '/';
  } catch {
    return null;
  }
}

/** The SDK can inspect this document independently of explicit hit options.
 * Never move this document's SPA history between the two trust boundaries. */
export function createAnalyticsBoundary({ href, hostname, origin }: Pick<Location, 'href' | 'hostname' | 'origin'>) {
  const enabled = METRIKA_HOSTS.has(hostname);
  function scope(path: string): 'none' | 'pageviews' | 'home-clickmap' {
    if (!enabled || !relativePublicPage(path, origin)) return 'none';
    return isClickMapHome(new URL(path, origin)) ? 'home-clickmap' : 'pageviews';
  }
  const documentScope = scope(href);
  return {
    publicDocument: documentScope !== 'none',
    homeClickMap: documentScope === 'home-clickmap',
    needsDocumentNavigation(path: string): boolean {
      return documentScope !== scope(path);
    },
  };
}

const initialBoundary = typeof window === 'undefined' ? null : createAnalyticsBoundary(window.location);
export function needsAnalyticsDocumentNavigation(path: string): boolean {
  return initialBoundary?.needsDocumentNavigation(path) ?? false;
}

let initialized = false;
function publicMetrica(): Metrica | undefined {
  if (!initialBoundary?.publicDocument || !publicAnalyticsPage(new URL(window.location.href))) return;
  if (initialBoundary.needsDocumentNavigation(window.location.href)) return;
  if (safeReferrer(document.referrer) === null) return;
  const win = window as AnalyticsWindow;
  if (!initialized) {
    const queue: IArguments[] = [];
    const tag = Object.assign(function (..._args: unknown[]) { queue.push(arguments); }, { a: queue, l: Date.now() });
    win.ym = tag;
    tag(YANDEX_METRIKA_ID, 'init', {
      defer: true,
      ssr: true,
      webvisor: false,
      clickmap: initialBoundary.homeClickMap,
      trackLinks: false,
      accurateTrackBounce: true,
    });
    const script = document.createElement('script');
    script.async = true;
    script.referrerPolicy = 'strict-origin';
    script.src = 'https://mc.yandex.ru/metrika/tag.js?id=' + YANDEX_METRIKA_ID;
    document.head.appendChild(script);
    initialized = true;
  }
  return win.ym;
}

export function trackPage(to: string, from?: string): void {
  if (typeof window === 'undefined') return;
  const origin = window.location.origin;
  const page = relativePublicPage(to, origin);
  if (!page) return;
  const previous = from && relativePublicPage(from, origin);
  const referrer = previous ? origin + previous.path : (safeReferrer(document.referrer) ?? '');
  try {
    publicMetrica()?.(YANDEX_METRIKA_ID, 'hit', origin + page.path, { title: page.title, referer: referrer });
  } catch { /* Analytics must never interrupt navigation. */ }
}

/** Goal values are product context only. Never call the SDK from a private document,
 * even though the caller's deduplication key is not passed to the SDK. */
export function trackGoal(goal: string, params: Record<string, string | number | boolean> = {}, onceKey?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const ym = publicMetrica();
    if (!ym) return;
    const key = onceKey ? `kaissa.goal.${goal}.${onceKey}` : null;
    if (key && sessionStorage.getItem(key)) return;
    ym(YANDEX_METRIKA_ID, 'reachGoal', goal, params);
    if (key) sessionStorage.setItem(key, '1');
  } catch { /* Analytics must never interrupt a game. */ }
}
