// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia } from 'pinia';
import { accountApi, ApiError } from '../src/api/rest';
import FeedbackInbox from '../src/components/FeedbackInbox.vue';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const track = vi.hoisted(() => vi.fn());
vi.mock('../src/utils/feedbackUsage', () => ({ trackFeedback: track }));
vi.mock('../src/api/rest', async importActual => ({
  ...await importActual<typeof import('../src/api/rest')>(),
  accountApi: vi.fn(() => api),
}));
const date = '2026-12-15T16:00:00Z';
const thread = { id: 42, kind: 'idea', preview: 'Settings', lastPostedAt: date, waiting: false, unread: true, revision: 2 };
const detail = { thread, messages: [{ seq: 2, createdAt: date, text: '<b>Thanks</b>', fromAdmin: true }] };
let app: App;
let root: HTMLElement;
const flush = async () => { for (let i = 0; i < 6; i++) await nextTick(); };
const field = () => root.querySelector('textarea')!;
async function mount(admin = false, threads = [thread], open = true, compact = false) {
  api.get.mockResolvedValueOnce({ threads, next: null });
  root = document.createElement('div');
  document.body.append(root);
  app = createApp({ render: () => h(FeedbackInbox, { playerId: 7, admin, compact }) });
  app.use(createPinia()).mount(root);
  await flush();
  expect(accountApi).toHaveBeenCalledWith(7);
  if (threads.length && open) {
    api.get.mockResolvedValueOnce(detail);
    root.querySelector<HTMLButtonElement>('.thread')!.click();
    await flush();
  }
}
async function send(body: string) {
  field().value = body;
  field().dispatchEvent(new Event('input'));
  root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await flush();
}
afterEach(() => {
  app.unmount();
  root.remove();
  api.get.mockReset();
  api.post.mockReset();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('private player feedback', () => {
  it('opens the composer for a first-time author and clears private drafts on account mismatch', async () => {
    await mount(false, []);
    expect(track).toHaveBeenCalledWith(7, 'direct');
    expect(field().maxLength).toBe(2000);
    expect(root.querySelector('h1')?.textContent).toBe('Написать команде');
    expect(root.querySelector('h2')).toBeNull();
    await send('   ');
    expect(api.post).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledTimes(1);
    expect(field().getAttribute('aria-invalid')).toBe('true');
    api.post.mockRejectedValueOnce(new ApiError('Denied', 403));
    await send(' Draft ');
    expect(track).toHaveBeenLastCalledWith(7, 'attempt');
    expect(api.post).toHaveBeenCalledWith('/api/feedback', { kind: 'feedback', text: 'Draft' });
    expect(root.querySelector('[role=alert]')).not.toBeNull();
    expect(field()).toBeNull();
    expect(root.textContent).not.toContain('Draft');
  });

  it('keeps the compact editor labelled and focuses the selected topic without opening the keyboard', async () => {
    await mount(false, [thread], false, true);
    expect(track).not.toHaveBeenCalled();
    const write = () => root.querySelector<HTMLButtonElement>('.toolbar .primary')!.click();
    write();
    await flush();
    expect(track).toHaveBeenCalledWith(7, 'home');
    expect(document.activeElement).toBe(root.querySelector('input[value=feedback]'));
    expect(field().labels![0]?.textContent?.trim()).toBe('Сообщение');
    expect(field().getAttribute('aria-describedby')).toBe(root.querySelector('.count')!.id);
    root.querySelector<HTMLInputElement>('input[value=idea]')!.click();
    await flush();
    api.get.mockResolvedValueOnce({ threads: [thread], next: null });
    root.querySelector<HTMLButtonElement>('.compose-back')!.click();
    await flush();
    write();
    await flush();
    expect(document.activeElement).toBe(root.querySelector('input[value=idea]'));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('retains the message on topic change and submits it only once while pending', async () => {
    await mount(false, []);
    const message = 'Save table preferences';
    field().value = message;
    field().dispatchEvent(new Event('input'));
    await flush();
    const idea = root.querySelector<HTMLInputElement>('input[value=idea]')!;
    idea.labels![0]!.click();
    await flush();
    expect(idea.checked).toBe(true);
    expect(field().value).toBe(message);
    expect(api.post).not.toHaveBeenCalled();

    let finish!: (value: { id: number }) => void;
    api.post.mockReturnValueOnce(new Promise<{ id: number }>(resolve => { finish = resolve; }));
    api.get.mockResolvedValueOnce(detail);
    const submit = () => root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    submit();
    await flush();
    expect(root.querySelector('fieldset')!.disabled).toBe(true);
    expect(field().readOnly).toBe(true);
    submit();
    await flush();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(track.mock.calls).toEqual([[7, 'direct'], [7, 'attempt']]);
    expect(api.post).toHaveBeenCalledWith('/api/feedback', { kind: 'idea', text: message });
    finish({ id: 42 });
    await flush();
    expect(root.querySelector('.composer-new')).toBeNull();
  });

  it('keeps the draft and topic on returning from the inbox or a failed send', async () => {
    await mount(false, [thread], false);
    function write() {
      return [...root.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Написать')!;
    }
    write().click();
    await flush();
    expect(document.activeElement).toBe(root.querySelector('h1'));
    root.querySelector<HTMLInputElement>('input[value=bug]')!.click();
    await flush();
    expect(field().placeholder).toBe('Где и что пошло не так?');
    expect(api.post).not.toHaveBeenCalled();
    api.post.mockRejectedValueOnce(new ApiError('Offline'));
    await send('My draft');
    expect(root.querySelector('form [role=alert]')).not.toBeNull();
    expect(field().value).toBe('My draft');
    api.get.mockResolvedValueOnce({ threads: [thread], next: null });
    root.querySelector<HTMLButtonElement>('.compose-back')!.click();
    await flush();
    expect(document.activeElement).toBe(write());
    write().click();
    await flush();
    expect(root.querySelector<HTMLInputElement>('input[value=bug]')!.checked).toBe(true);
    expect(field().value).toBe('My draft');
    expect(root.querySelector('.count')?.textContent?.trim()).toBe('8 / 2000');
  });

  it('renders plain text, focuses the latest reply and acknowledges only when visible', async () => {
    let show!: () => void;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: Function) { show = () => cb([{ isIntersecting: true }]); }
      observe() {} disconnect() {}
    });
    await mount();
    expect(document.activeElement).toBe(root.querySelector('.post'));
    expect(root.querySelector('.team')?.textContent).toContain('Команда DuoChess');
    expect(root.querySelector('.team p')?.textContent).toBe('<b>Thanks</b>');
    expect(root.querySelector('.team b')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
    api.post.mockResolvedValueOnce({});
    show();
    expect(api.post).toHaveBeenCalledWith('/api/feedback/42/read', { revision: 2 });
  });

  it('defaults to the pending admin queue and keeps a stale reply for review', async () => {
    await mount(true);
    expect(api.get).toHaveBeenNthCalledWith(1, '/api/admin/feedback?waiting=1');
    expect(api.post).not.toHaveBeenCalled();
    api.post.mockRejectedValueOnce(new ApiError('Stale', 409));
    await send('Reply');
    expect(track).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledWith('/api/admin/feedback/42/messages', { text: 'Reply', revision: 2 });
    api.get.mockResolvedValueOnce({ ...detail, thread: { ...thread, revision: 3 } });
    root.querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    await flush();
    expect(field().value).toBe('Reply');
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});
