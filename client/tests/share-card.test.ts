// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, disposePinia, type Pinia } from 'pinia';
import { useI18n } from '../src/stores/i18n';
import ShareCard from '../src/collection/ShareCard.vue';
import ProfileShowcase from '../src/collection/ProfileShowcase.vue';
import { pieceInfo } from '../src/collection/catalog';
import type { Cabinet } from '../src/collection/cabinet';
import type { PublicUser } from 'shared';

const render = vi.hoisted(() => vi.fn());
vi.mock('../src/collection/poster', () => ({ renderPoster: render }));
vi.mock('../src/components/FeedbackLink.vue', () => ({ default: { render: () => null } }));
const write = vi.fn(),
  send = vi.fn(),
  supports = vi.fn(),
  revoke = vi.fn();
const pawn = pieceInfo({ id: 1, grade: 2 }, false);
const file = new File(['pawn'], 'pawn.png', { type: 'image/png' });
const ready = async () => {
  await nextTick();
  await vi.waitFor(() => expect(document.querySelector('.poster img')).not.toBeNull());
};
const get = (selector: string) => document.querySelector<HTMLElement>(selector)!;
function click(selector: string) {
  get(selector).click();
}
let app: App, pinia: Pinia;
function mount(content: () => ReturnType<typeof h>) {
  const root = document.createElement('main');
  document.body.appendChild(root);
  app = createApp({ render: content }).use(pinia);
  app.mount(root);
  const dialog = document.querySelector<HTMLDialogElement>('.poster')!;
  dialog.showModal = () => {
    dialog.open = true;
  };
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new Event('close'));
  };
}
beforeEach(() => {
  pinia = createPinia();
  render.mockResolvedValue(file);
  write.mockResolvedValue(undefined);
  send.mockResolvedValue(undefined);
  supports.mockReturnValue(true);
  vi.stubGlobal('navigator', { share: send, canShare: supports, clipboard: { writeText: write } });
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL(blob: File) {
        return 'blob:' + blob.name;
      }
      static revokeObjectURL = revoke;
    },
  );
});
afterEach(() => {
  app?.unmount();
  disposePinia(pinia);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it('uses only public showcase fields for the profile card and a clean, localized profile URL', async () => {
  const user = {
    username: 'WhiteKnight',
    id: 10,
    wins: 0,
    losses: 1,
    draws: 0,
    createdAt: '2026-01-02T00:00:00Z',
  } as PublicUser;
  const record = {
    mine: true,
    pieces: [pawn],
    display: [pawn],
    remaining: [],
    pinned: [1],
    total: 16,
    count: 1,
    games: 59,
    wins: 24,
    moves: 817,
  } as Cabinet;
  mount(() => h(ProfileShowcase, { user, record }));
  useI18n().setLocale('en', false);
  await nextTick();
  expect(get('.overall dd').textContent).toBe('59');
  expect(get('.overall div:nth-child(2) dd').textContent).toBe('24');
  expect(render).not.toHaveBeenCalled();
  click('.profile-share');
  await ready();
  const safe = { username: 'WhiteKnight', games: 59, wins: 24, earned: 1, display: [{ id: 1, grade: 2 }] };
  expect(render).toHaveBeenLastCalledWith(true, '4:5', safe);
  for (const [index, ratio] of [
    [2, '1:1'],
    [3, '9:16'],
  ] as const) {
    click(`.formats button:nth-child(${index})`);
    await ready();
    expect(render).toHaveBeenLastCalledWith(true, ratio, safe);
  }
  click('.send');
  const url = 'https://duochess.ru/players/WhiteKnight?lang=en';
  expect(send).toHaveBeenCalledWith({ url, files: [file], title: expect.stringContaining('WhiteKnight') });
  expect(supports).toHaveBeenLastCalledWith(send.mock.calls[0][0]);
  click('.actions button:last-of-type');
  expect(write).toHaveBeenCalledWith(url);
});

it('keeps the name off by default and discards a late named image after opting out', async () => {
  mount(() => h(ShareCard, { piece: pawn, player: 'WhiteKnight' }));
  click('.share');
  await ready();
  click('.send');
  expect(send.mock.calls[0][0].url).toBe('https://duochess.ru/achievements#piece-1-2');
  let done!: (file: File) => void;
  render.mockReturnValueOnce(
    new Promise<File>((resolve) => {
      done = resolve;
    }),
  );
  click('.poster input');
  await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(2));
  expect(revoke).toHaveBeenCalledWith('blob:pawn.png');
  expect(document.querySelector('.poster a[download]')).toBeNull();
  click('.poster input');
  await ready();
  done(new File(['name'], 'named.png'));
  await nextTick();
  expect(get('.poster a[download]').getAttribute('download')).toBe('pawn.png');
  expect(render.mock.calls.at(-1)?.[2].player).toBeUndefined();
  click('.poster input');
  await ready();
  click('.send');
  expect(send.mock.calls.at(-1)?.[0].url).toBe('https://duochess.ru/players/WhiteKnight?piece=1');
  click('.poster header button');
  click('.share');
  await ready();
  expect(document.querySelector<HTMLInputElement>('.poster input')?.checked).toBe(false);
  expect(render.mock.calls.at(-1)?.[2].player).toBeUndefined();
});

it('offers only a link when the exact file payload cannot be shared, and provides a copy fallback', async () => {
  supports.mockImplementation((payload: ShareData) => !payload.files);
  write.mockRejectedValue(new Error('clipboard disabled'));
  mount(() => h(ShareCard));
  click('.share');
  await ready();
  expect(document.querySelector('.formats')).toBeNull();
  click('.send');
  expect(send.mock.calls[0][0]).toEqual({
    title: expect.any(String),
    url: 'https://duochess.ru/rules/bughouse#pocket-mate',
  });
  click('.actions button:last-of-type');
  await vi.waitFor(() =>
    expect(document.querySelector<HTMLInputElement>('.poster input[readonly]')?.value).toBe(
      'https://duochess.ru/rules/bughouse#pocket-mate',
    ),
  );
});

it('still copies the public profile link if the browser cannot generate an image or share natively', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: write } });
  render.mockRejectedValue(new Error('no canvas'));
  mount(() =>
    h(ShareCard, { profile: { username: 'NewPlayer', games: 0, wins: 0, earned: 0, display: [] } }),
  );
  click('.profile-share');
  await vi.waitFor(() => expect(get('.paper button')).toBeTruthy());
  expect(document.querySelector('.send')).toBeNull();
  click('.actions button');
  expect(write).toHaveBeenCalledWith('https://duochess.ru/players/NewPlayer');
});
