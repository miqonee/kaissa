// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { GameSummary } from 'shared';
import MatchCard from '../src/components/MatchCard.vue';
import GuestNotice from '../src/components/GuestNotice.vue';
import { useAuthStore } from '../src/stores/auth';
import { useI18n } from '../src/stores/i18n';

const hosts: HTMLDivElement[] = [];
const apps: App[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
  for (const host of hosts.splice(0)) host.remove();
  localStorage.clear();
});
const scores = [1216, 1205, 1195, 1184];
const game: GameSummary = {
  id: 7,
  mode: 'four-player',
  status: 'finished',
  result: 'ffa',
  reason: 'last-standing',
  ratingKind: 'guest',
  timeControl: { kind: 'none', baseMin: 0, incSec: 0 },
  startedAt: '2026-12-01T00:00:00Z',
  endedAt: '2026-12-01T00:10:00Z',
  participants: scores.map((after, idx) => ({
    userId: idx + 1,
    username: 'SomeGuest' + (idx + 1),
    team: (idx + 1) as 1 | 2 | 3 | 4,
    color: 'w',
    boardIndex: 0,
    moveSlot: 0,
    ratingBefore: 1200,
    ratingAfter: 1200,
    guestRatingBefore: 1200,
    guestRatingAfter: after,
    place: idx + 1,
    isGuest: true,
  })),
};

async function mount({ match = game, guest = true, saveGuestRating = true } = {}) {
  const el = document.createElement('div');
  document.body.append(el);
  hosts.push(el);
  const page = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/game/:id', component: page },
      { path: '/login', component: page, name: 'login' },
      { path: '/players/:name', component: page },
    ],
  });
  await router.push('/game/7');
  const pinia = createPinia();
  setActivePinia(pinia);
  const auth = useAuthStore();
  auth.user = {
    id: 1, username: 'SomeGuest1', isGuest: guest, rating: 1200,
    wins: 0, draws: 0, losses: 0, isAdmin: false, createdAt: '2026-12-01T00:00:00Z',
  };
  useI18n().setLocale('ru', false);
  const app = createApp({ render: () => h('div', [
    h(MatchCard, { game: match, viewerId: auth.user?.id, compact: true }),
    h(GuestNotice, { saveGuestRating }),
  ]) }).use(router).use(pinia);
  apps.push(app);
  app.mount(el);
  return el;
}
it.each(['team', 'four-player'] as const)('shows deleted seats without a profile link in %s', async mode => {
  const el = await mount({ match: {
    ...game, mode, result: mode === 'team' ? '1-0' : 'ffa',
    participants: game.participants.map((p, i) => ({
      ...p, team: mode === 'team' ? (i % 2 ? 2 : 1) : p.team,
      ...(i === 0 ? { isArchived: true, username: 'Deleted player' } : {}),
    })),
  } });
  expect(el.querySelector('.match-card')?.textContent).toContain('Удалённый игрок');
  expect(el.querySelectorAll('.player-identity a')).toHaveLength(3);
  expect(el.querySelector('a[href*="Deleted"]')).toBeNull();
  useI18n().setLocale('en', false);
  await vi.waitFor(() => expect(el.querySelector('.match-card')?.textContent).toContain('Deleted player'));
});

it('shows early resignation without public accusations or a fabricated Elo change', async () => {
  const match: GameSummary = { ...game, ratingKind: 'early-resign',
    participants: game.participants.map(({ guestRatingBefore, guestRatingAfter, ...p }) => ({ ...p, isGuest: false })),
  };
  const el = await mount({ match, guest: false });
  expect(el.textContent).toContain('Ранняя сдача · без рейтинга');
  expect(el.textContent).not.toMatch(/Подозрительная|1200 →/);
  useI18n().setLocale('en', false);
  await vi.waitFor(() => expect(el.textContent).toContain('Early resignation · unrated'));
  expect(el.textContent).not.toMatch(/Suspicious|1200 →/);
});

describe('Guest Elo standings and claim', () => {
  it('shows real positive and negative changes for all guests and a claim link back to the game', async () => {
    const el = await mount();
    expect(el.textContent).toContain('Гостевой Elo · предварительный');
    expect(el.textContent?.replace(/\s+/g, ' ')).toContain('1200 → 1216 (+16)');
    expect(el.textContent?.replace(/\s+/g, ' ')).toContain('1200 → 1205 (+5)');
    expect(el.textContent?.replace(/\s+/g, ' ')).toContain('1200 → 1195 (-5)');
    expect(el.textContent?.replace(/\s+/g, ' ')).toContain('1200 → 1184 (-16)');
    expect(el.querySelector('aside a')?.textContent).toContain('Сохранить рейтинг и партии');
    const url = new URL(el.querySelector('aside a')!.getAttribute('href')!, 'https://example.invalid');
    expect(url.searchParams.get('claim')).toBe('1');
    expect(url.searchParams.get('redirect')).toBe('/game/7');
  });
  it('does not fabricate a delta for regular guest practice or show a claim to registered players', async () => {
    const practice = { ...game, participants: game.participants.map(({ guestRatingBefore, guestRatingAfter, ...p }) => p) };
    const a = await mount({ match: practice, guest: true, saveGuestRating: false });
    expect(a.textContent).toContain('Сохранить аккаунт');
    expect(a.textContent).not.toContain('Гостевой Elo');
    expect(a.textContent).not.toContain('1200 →');
    const b = await mount({ guest: false });
    expect(b.querySelector('aside')).toBeNull();
  });
});
