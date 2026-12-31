// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { createApp } from 'vue';
import { createPinia, disposePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import ProfilePage from '../src/pages/ProfilePage.vue';

const get = vi.hoisted(() => vi.fn());
vi.mock('../src/collection/ShareCard.vue', () => ({ default: { render: () => null } }));
vi.mock('../src/api/rest', () => ({ api: { get }, accountApi: vi.fn(), ApiError: class extends Error {} }));

it('keeps three pinned pieces above the mode stats and the full collection one click away', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/players/:username', component: ProfilePage },
      { path: '/:pathMatch(.*)*', component: { render: () => null } },
    ],
  });
  await router.push('/players/Player');
  const pinia = createPinia();
  const app = createApp(ProfilePage).use(pinia).use(router);
  const root = document.createElement('main');
  const user = { id: 8, username: 'Player', wins: 3, draws: 0, losses: 9, createdAt: '2025-01-03T11:00:00Z' };
  const pieces = [1, 2, 3, 6, 12].map((id) => ({ id, grade: id === 1 ? 2 : 1 }));
  get
    .mockResolvedValueOnce({ user, ratingHistory: [], recentGames: [] })
    .mockResolvedValueOnce({ userId: 8, pieces, pinned: [3, 12, 6] });
  app.mount(root);
  try {
    await vi.waitFor(() => expect(root.querySelectorAll('.cabinet .figure')).toHaveLength(3));
    const firstSection = root.querySelector('.profile > section');
    expect(firstSection?.querySelector('.profile-stats')).toBeTruthy();
    expect(root.querySelector('.overall dd')?.textContent).toBe('12');
    expect(root.querySelector('.profile-stats')?.textContent).not.toContain('Всего партий во всех режимах');
    const gallery = root.querySelector<HTMLDialogElement>('dialog.public')!;
    gallery.showModal = () => {
      gallery.open = true;
    };
    expect(gallery.open).toBe(false);
    root.querySelector<HTMLButtonElement>('.cabinet .all')!.click();
    await vi.waitFor(() => expect(gallery.open).toBe(true));
    expect(
      Array.from(gallery.querySelectorAll('button[data-id]')).map((b) => b.getAttribute('data-id')),
    ).toEqual(['3', '12', '6', '1', '2']);
    expect(gallery.querySelector('.guide-link')?.getAttribute('href')).toBe('/achievements');
  } finally {
    app.unmount();
    disposePinia(pinia);
    document.head.replaceChildren();
  }
});
