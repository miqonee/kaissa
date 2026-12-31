import { GAME_MODES, type LobbySummary } from 'shared';
import site from '../content/site.json' with { type: 'json' };

const YANDEX_METRIKA_ID = 113120948;
const METRIKA_HOSTS = new Set(['duochess.ru', 'www.duochess.ru']);
const pageTitle = (label: string) => `${label} | ${site.name}`;
const PUBLIC_TITLES = new Map([
  ['/', site.name],
  ['/about', pageTitle('About')],
  ['/achievements', pageTitle('Chess achievements')],
  ['/leaderboard', pageTitle('Leaderboard')],
  ['/rules/duo', pageTitle('2v2 rules')],
  ['/rules/duo-clash', pageTitle('Duo Clash rules')],
  ['/rules/double', pageTitle('Double Chess rules')],
  ['/rules/bughouse', pageTitle('Bughouse rules')],
  ['/rules/crazyhouse', pageTitle('Crazyhouse rules')],
  ['/rules/multiplayer', pageTitle('Multiplayer rules')],
  ['/play/three-player', pageTitle('Three-player chess')],
  ['/play/four-player', pageTitle('Four-player chess')],
  ['/play/shuffled-chess', pageTitle('Shuffled chess')],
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
export function isAnalyticsDocument(): boolean { return initialBoundary?.publicDocument === true; }

export function needsAnalyticsDocumentNavigation(path: string): boolean {
  return initialBoundary?.needsDocumentNavigation(path) ?? false;
}

const BRIDGE_SESSION = 'duochess.metrica.public-session';
const BRIDGE_TTL = 2 * 60 * 60 * 1000;
const validClientId = (id: unknown): id is string => typeof id === 'string' && /^[0-9]{1,20}$/.test(id);
// Only an actual SDK callback from a safe public document establishes eligibility.
// A blocked SDK, missing cookie, or closed tab must not create a new tracking ID.
if (initialBoundary?.publicDocument) {
  try { sessionStorage.removeItem(BRIDGE_SESSION); } catch { /* Storage may be disabled. */ }
}

type BridgeTarget = { area: 'lobby'; id: string; code: string } | { area: 'game'; id: number };
type GameGoal = 'game_first_move' | 'game_finished' | 'bughouse_first_drop' | 'crazyhouse_first_drop';
type BridgeEvent = 'lobby_view' | 'rematch_started' | 'game_view' | GameGoal;
let internalNavigation = false;

function cleanGameArea(): URL | null {
  if (typeof window === 'undefined' || initialBoundary?.publicDocument !== false) return null;
  const url = new URL(window.location.href);
  if (!METRIKA_HOSTS.has(url.hostname) || url.protocol !== 'https:' || url.port || url.hash) return null;
  const entries = [...url.searchParams.entries()];
  if (entries.length > 1 || entries.some(([key, value]) => key !== 'lang' || !['ru', 'en'].includes(value))) return null;
  return url;
}

function rememberClientId(value: unknown): void {
  if (!validClientId(value) || !initialBoundary?.publicDocument ||
      !publicAnalyticsPage(new URL(window.location.href)) ||
      initialBoundary.needsDocumentNavigation(window.location.href) ||
      safeReferrer(document.referrer) === null) return;
  try {
    sessionStorage.setItem(BRIDGE_SESSION, JSON.stringify({ id: value, until: Date.now() + BRIDGE_TTL }));
  } catch { /* Analytics must not interrupt navigation. */ }
}

function bridgeClientId(): string | null {
  try {
    if (navigator.doNotTrack === '1' ||
        (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true) return null;
    const value = JSON.parse(sessionStorage.getItem(BRIDGE_SESSION) ?? 'null');
    if (!value || !validClientId(value.id) || typeof value.until !== 'number' ||
        value.until <= Date.now() || value.until > Date.now() + BRIDGE_TTL) return null;
    return value.id;
  } catch { return null; }
}

/** Only for first-party collection writes. No SDK on profiles or game results. */
export function collectionHeaders(publicGameId?: number): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const cid = bridgeClientId();
  if (!cid) return {};
  const url = new URL(window.location.href);
  if (!METRIKA_HOSTS.has(url.hostname) || url.protocol !== 'https:' || url.port || url.hash) return {};
  const headers = { 'X-DuoChess-Metrica': cid };
  if (publicGameId && cleanGameArea()?.pathname === '/game/' + publicGameId) {
    return { ...headers, 'X-DuoChess-Award-Game': String(publicGameId) };
  }
  if (initialBoundary?.publicDocument && publicAnalyticsPage(url) && safeReferrer(document.referrer) !== null)
    return headers;
  if (initialBoundary?.publicDocument !== false || !/^\/players\/[^/]+$/.test(url.pathname)) return {};
  for (const [key, value] of url.searchParams) {
    if (url.searchParams.getAll(key).length !== 1) return {};
    if (key === 'lang' && ['ru', 'en'].includes(value)) continue;
    if (key === 'piece' && /^(?:[1-9]|1[0-6])$/.test(value)) continue;
    if (key === 'mode' && MODES.has(value)) continue;
    return {};
  }
  return headers;
}

function sendPublicEvent(target: BridgeTarget, event: BridgeEvent): boolean {
  const url = cleanGameArea();
  if (!url || url.pathname !== '/' + target.area + '/' + target.id) return false;
  if (target.area === 'lobby' && (!/^(?:L|AUTO_)[1-9][0-9]{0,9}$/.test(target.id) ||
      !/^[A-Z2-9]{6}$/.test(target.code))) return false;
  if (target.area === 'game' && (!Number.isInteger(target.id) || target.id <= 0 || target.id > 2147483647)) return false;
  const clientId = bridgeClientId();
  if (!clientId) return false;
  // Real IDs/codes are sent only to our own server to verify the server-owned privacy flag.
  // The server emits fixed virtual URLs and goals, never these identifiers.
  try {
    void fetch('/api/analytics/public-event', {
      method: 'POST', credentials: 'same-origin', keepalive: true, referrerPolicy: 'strict-origin',
      headers: { 'Content-Type': 'application/json', 'X-Duochess-Analytics': '1' },
      body: JSON.stringify({ ...target, event, clientId, internal: internalNavigation ||
        safeReferrer(document.referrer) === url.origin + '/' }),
    }).catch(() => {});
    return true;
  } catch { return false; }
}

export function trackPublicLobby(lobby: Pick<LobbySummary, 'id' | 'code' | 'analyticsPublic'>,
  event: 'lobby_view' | 'rematch_started' = 'lobby_view'): void {
  if (lobby.analyticsPublic === true) sendPublicEvent({ area: 'lobby', id: lobby.id, code: lobby.code }, event);
}

export function trackPublicGameView(gameId: number, publicGame: boolean | undefined): void {
  if (publicGame === true) sendPublicEvent({ area: 'game', id: gameId }, 'game_view');
}

const sentGameGoals = new Set<string>();
export function trackPublicGameGoal(goal: GameGoal, gameId: number, publicGame: boolean | undefined): void {
  if (publicGame !== true) return;
  const key = gameId + ':' + goal;
  if (sentGameGoals.has(key)) return;
  // Avoid a request on every move. IDs exist only in this SDK-free document's memory.
  if (sendPublicEvent({ area: 'game', id: gameId }, goal)) {
    if (sentGameGoals.size >= 1024) sentGameGoals.clear();
    sentGameGoals.add(key);
  }
}

let initialized = false;
let clientIdRequested = false;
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
  if (!page) {
    // Only the fact of an internal transition survives; never its route or referrer path.
    internalNavigation = Boolean(from);
    return;
  }
  const previous = from && relativePublicPage(from, origin);
  const referrer = previous ? origin + previous.path : (safeReferrer(document.referrer) ?? '');
  try {
    const ym = publicMetrica();
    if (!ym) return;
    ym(YANDEX_METRIKA_ID, 'hit', origin + page.path, { title: page.title, referer: referrer });
    if (!clientIdRequested) {
      clientIdRequested = true;
      ym(YANDEX_METRIKA_ID, 'getClientID', rememberClientId);
    }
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
