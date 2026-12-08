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
        ssr: true, defer: true, webvisor: false, clickmap: false, trackLinks: false, accurateTrackBounce: false,
      }],
      ['hit', origin + '/?lang=en', { title: 'Kaissa', referer: 'https://example.test/' }],
      ['hit', origin + '/rules/duo?lang=en', { title: '2v2 rules | Kaissa', referer: origin + '/?lang=en' }],
      ['hit', origin + '/rules/double', { title: 'Double Chess rules | Kaissa', referer: 'https://example.test/' }],
      ['reachGoal', 'quick_play_clicked', { mode: 'team' }],
    ]);
    expect(JSON.stringify(queue)).not.toContain(invite);
  });

  it.each(['/', '/?lang=ru', '/?lang=en'])('enables only the click map on the clean production home %s', async path => {
    const { fakeWindow, needsAnalyticsDocumentNavigation, trackPage } = await boot(path);
    trackPage(path);
    const calls = (fakeWindow.ym as unknown as { a: IArguments[] }).a;
    expect(Array.from(calls[0]).slice(1)).toEqual(['init', {
      ssr: true, defer: true, webvisor: false, clickmap: true, trackLinks: false, accurateTrackBounce: false,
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

  it('does not load the production SDK or force navigation on test hosts', async () => {
    const { fakeWindow, needsAnalyticsDocumentNavigation, trackPage } = await boot('/', '', 'http://localhost:5173');
    trackPage('/');
    expect(fakeWindow.ym).toBeUndefined();
    expect(needsAnalyticsDocumentNavigation('/lobby/' + invite)).toBe(false);
  });
});
