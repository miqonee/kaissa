// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const origin = 'https://duochess.ru';
const invite = 'QA-CODE-ONLY';
const privatePaths = [
  '/lobby/' + invite,
  '/login?redirect=%2Flobby%2F' + invite,
  '/game/234',
  '/players/qa-fixture',
  '/history',
  '/admin',
  '/feedback',
  '/feedback?lang=en',
  '/feedback/home',
  '/feedback/home?lang=en',
  '/?invite=' + invite,
  '/#' + invite,
  '/?action=' + invite,
  '/?mode=' + invite,
  '/?lang=en&lang=ru',
  '/missing/' + invite,
];

async function boot(path: string, referrer = '', base = origin) {
  vi.resetModules();
  const location = new URL(path, base);
  const fakeWindow = { location, ym: undefined as undefined | ((...args: unknown[]) => void) };
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', {
    referrer,
    title: 'Private fixture title ' + invite,
    createElement: () => ({}),
    head: { appendChild: vi.fn() },
  });
  return { ...(await import('../src/utils/analytics')), fakeWindow };
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('Metrica privacy boundary', () => {
  it('only adds collection attribution for eligible sessions and routes without loading a profile SDK', async () => {
    const key = 'duochess.metrica.public-session';
    const marker = JSON.stringify({ id: '12345', until: Date.now() + 60000 });
    const { collectionHeaders, fakeWindow } = await boot('/players/fixture?lang=en');
    expect(collectionHeaders()).toEqual({});
    sessionStorage.setItem(key, marker);
    expect(collectionHeaders()).toEqual({ 'X-DuoChess-Metrica': '12345' });
    expect(fakeWindow.ym).toBeUndefined();
    expect(document.head.appendChild).not.toHaveBeenCalled();
    for (const path of ['/players/fixture?token=secret', '/invite/SECRET', '/login', '/admin', '/game/123']) {
      fakeWindow.location = new URL(path, origin);
      expect(collectionHeaders()).toEqual({});
    }
    expect(collectionHeaders(123)).toEqual({ 'X-DuoChess-Metrica': '12345', 'X-DuoChess-Award-Game': '123' });
    expect(collectionHeaders(124)).toEqual({});
    const home = await boot('/');
    sessionStorage.setItem(key, marker);
    expect(home.collectionHeaders()).toEqual({ 'X-DuoChess-Metrica': '12345' });
    vi.stubGlobal('navigator', { doNotTrack: '1' });
    expect(home.collectionHeaders()).toEqual({});
  });

  it.each(privatePaths)('never initializes or calls the SDK on %s', async (path) => {
    const { fakeWindow, needsAnalyticsDocumentNavigation, trackPage, trackGoal } = await boot(path);
    trackPage(path);
    trackPage('/', path); // No early tag during a failed/cancelled public navigation.
    trackGoal('lobby_joined', { mode: 'team' }, invite);
    expect(needsAnalyticsDocumentNavigation('/login?redirect=%2Flobby%2F' + invite)).toBe(false);
    expect(needsAnalyticsDocumentNavigation('/')).toBe(true);
    expect(fakeWindow.ym).toBeUndefined();
    expect(document.head.appendChild).not.toHaveBeenCalled();
  });

  it.each([
    ['/', 'DuoChess'],
    ['/about', 'About | DuoChess'],
    ['/leaderboard', 'Leaderboard | DuoChess'],
    ['/rules/duo', '2v2 rules | DuoChess'],
    ['/rules/double', 'Double Chess rules | DuoChess'],
    ['/rules/bughouse', 'Bughouse rules | DuoChess'],
    ['/rules/crazyhouse', 'Crazyhouse rules | DuoChess'],
    ['/rules/multiplayer', 'Multiplayer rules | DuoChess'],
    ['/play/three-player', 'Three-player chess | DuoChess'],
    ['/play/four-player', 'Four-player chess | DuoChess'],
    ['/play/shuffled-chess', 'Shuffled chess | DuoChess'],
  ])('uses the same fixed DuoChess title for %s in both languages', async (path, title) => {
    const { publicAnalyticsPage } = await boot(path);
    for (const query of ['', '?lang=ru', '?lang=en']) {
      expect(publicAnalyticsPage(new URL(path + query, origin))?.title).toBe(title);
    }
  });

  it('tracks known public views with fixed titles, sanitized referrers, and no automatic replay', async () => {
    const { fakeWindow, needsAnalyticsDocumentNavigation, trackPage, trackGoal } = await boot('/?action=quick&mode=team&lang=en', 'https://example.test/');
    expect(needsAnalyticsDocumentNavigation('/play/four-player?lang=en')).toBe(false);
    expect(needsAnalyticsDocumentNavigation('/lobby/' + invite)).toBe(true);
    trackPage('/?action=quick&mode=team&lang=en');
    trackPage('/rules/duo?lang=en', '/?action=quick&mode=team&lang=en');
    trackPage('/rules/double', '/lobby/' + invite);
    trackPage('/lobby/' + invite, '/');
    trackGoal('quick_play_clicked', { mode: 'team' });
    expect(document.head.appendChild).toHaveBeenCalledTimes(1);
    const queue = (fakeWindow.ym as unknown as { a: IArguments[] }).a.map(args => Array.from(args));
    expect(queue.map(call => call.slice(1))).toEqual([
      ['init', {
        ssr: true, defer: true, webvisor: false, clickmap: false, trackLinks: false, accurateTrackBounce: true,
      }],
      ['hit', origin + '/?lang=en', { title: 'DuoChess', referer: 'https://example.test/' }],
      ['getClientID', expect.any(Function)],
      ['hit', origin + '/rules/duo?lang=en', { title: '2v2 rules | DuoChess', referer: origin + '/?lang=en' }],
      ['hit', origin + '/rules/double', { title: 'Double Chess rules | DuoChess', referer: 'https://example.test/' }],
      ['reachGoal', 'quick_play_clicked', { mode: 'team' }],
    ]);
    expect(JSON.stringify(queue)).not.toContain(invite);
  });

  it.each(['/', '/?lang=ru', '/?lang=en'])('enables only the click map on the clean production home %s', async path => {
    const { fakeWindow, needsAnalyticsDocumentNavigation, trackPage } = await boot(path);
    trackPage(path);
    const calls = (fakeWindow.ym as unknown as { a: IArguments[] }).a;
    expect(Array.from(calls[0]).slice(1)).toEqual(['init', {
      ssr: true, defer: true, webvisor: false, clickmap: true, trackLinks: false, accurateTrackBounce: true,
    }]);
    expect(needsAnalyticsDocumentNavigation('/?lang=en')).toBe(false);
    expect(needsAnalyticsDocumentNavigation('/about?lang=en')).toBe(true);
    expect(needsAnalyticsDocumentNavigation('/?action=create&mode=team')).toBe(true);
    expect(needsAnalyticsDocumentNavigation('/lobby/' + invite)).toBe(true);
  });

  it('never upgrades a pageviews-only document to click collection', async () => {
    const { fakeWindow, trackPage, needsAnalyticsDocumentNavigation } = await boot('/rules/duo');
    trackPage('/rules/duo');
    const calls = (fakeWindow.ym as unknown as { a: IArguments[] }).a;
    expect(calls[0][2]).toMatchObject({ clickmap: false, webvisor: false });
    expect(needsAnalyticsDocumentNavigation('/about')).toBe(false);
    expect(needsAnalyticsDocumentNavigation('/')).toBe(true);
  });

  it.each(['http://duochess.ru', 'https://duochess.ru:8443'])('does not enable click collection at %s', async base => {
    const { fakeWindow, trackPage } = await boot('/', '', base);
    trackPage('/');
    const calls = (fakeWindow.ym as unknown as { a: IArguments[] }).a;
    expect(calls[0][2]).toMatchObject({ clickmap: false, webvisor: false });
  });

  it.each([
    origin + '/lobby/' + invite,
    origin + '/about?token=' + invite,
    'https://example.test/?token=' + invite,
    'https://example.test/#' + invite,
  ])('fails closed on a raw document referrer: %s', async (referrer) => {
    const { fakeWindow, trackPage, trackGoal } = await boot('/', referrer);
    trackPage('/');
    trackGoal('quick_play_clicked', { mode: 'team' });
    expect(fakeWindow.ym).toBeUndefined();
    expect(document.head.appendChild).not.toHaveBeenCalled();
  });

  async function establishPublicSession() {
    const home = await boot('/');
    home.trackPage('/');
    const queue = (home.fakeWindow.ym as unknown as { a: IArguments[] }).a;
    const callback = Array.from(queue.find(args => args[1] === 'getClientID')!)[2] as (id: string) => void;
    callback('1234567890123456789');
  }

  it('uses only a same-origin bridge for a verified public game and never loads the SDK', async () => {
    await establishPublicSession();
    const game = await boot('/game/42', origin + '/');
    const send = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal('fetch', send);
    game.trackPage('/game/42');
    game.trackPublicGameView(42, true);
    game.trackPublicGameGoal('game_first_move', 42, true);
    game.trackPublicGameGoal('game_first_move', 42, true);
    expect(game.fakeWindow.ym).toBeUndefined();
    expect(document.head.appendChild).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(2);
    const calls = send.mock.calls as unknown as [string, RequestInit][];
    for (const [url, options] of calls) {
      expect(url).toBe('/api/analytics/public-event');
      expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin', referrerPolicy: 'strict-origin' });
      expect(JSON.parse(String(options.body))).toMatchObject({ area: 'game', id: 42, clientId: '1234567890123456789', internal: true });
    }
  });

  it('does not send private or unknown games/lobbies, even with an established public session', async () => {
    await establishPublicSession();
    const game = await boot('/game/42');
    const send = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal('fetch', send);
    game.trackPublicGameView(42, false);
    game.trackPublicGameView(42, undefined);
    game.trackPublicGameGoal('game_first_move', 42, false);
    game.trackPublicGameGoal('game_finished', 42, undefined);
    const lobby = await boot('/lobby/L42');
    lobby.trackPublicLobby({ id: 'L42', code: 'ABCDEF', analyticsPublic: false });
    lobby.trackPublicLobby({ id: 'L42', code: 'ABCDEF' });
    expect(send).not.toHaveBeenCalled();
    expect(lobby.fakeWindow.ym).toBeUndefined();
  });

  it('requires a live public SDK callback, matching route, and a clean game URL', async () => {
    const game = await boot('/game/42');
    const send = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal('fetch', send);
    game.trackPublicGameView(42, true);
    expect(send).not.toHaveBeenCalled();
    await establishPublicSession();
    const unsafe = await boot('/game/42?invite=PRIVATE');
    unsafe.trackPublicGameView(42, true);
    const other = await boot('/game/43');
    other.trackPublicGameView(42, true);
    expect(send).not.toHaveBeenCalled();
    const publicLobby = await boot('/lobby/L42?lang=en');
    publicLobby.trackPublicLobby({ id: 'L42', code: 'ABCDEF', analyticsPublic: true });
    expect(send).toHaveBeenCalledTimes(1);
    expect(publicLobby.fakeWindow.ym).toBeUndefined();
  });

  it('does not load the production SDK or force navigation on test hosts', async () => {
    const { fakeWindow, needsAnalyticsDocumentNavigation, trackPage } = await boot('/', '', 'http://localhost:5173');
    trackPage('/');
    expect(fakeWindow.ym).toBeUndefined();
    expect(needsAnalyticsDocumentNavigation('/lobby/' + invite)).toBe(false);
  });
});
