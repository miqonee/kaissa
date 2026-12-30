// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createPinia, disposePinia } from 'pinia';
import { createApp, nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import LoginPage from '../src/pages/LoginPage.vue';
import AccountEmailPanel from '../src/components/AccountEmailPanel.vue';
import { useAuthStore } from '../src/stores/auth';
import { useI18n } from '../src/stores/i18n';

const requests = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../src/api/rest', () => ({ api: requests, accountApi: () => requests, ApiError: class extends Error {} }));
vi.mock('../src/api/socket', () => ({ resetSocket: vi.fn() }));
vi.mock('../src/composables/useSeo', () => ({ usePageSeo: vi.fn() }));
vi.mock('../src/utils/analytics', () => ({ trackGoal: vi.fn() }));
let cleanup: () => void;
afterEach(() => { cleanup?.(); vi.resetAllMocks(); });
const username = 'RookMate', password = 'example-password', email = 'rook@example.com';
const user = { id: 8, username };
async function mount(path = '/login?claim=1', profile = false) {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/login', component: LoginPage }, { path: '/', component: { render: () => null } },
  ] });
  await router.push(path);
  const pinia = createPinia();
  const app = (profile ? createApp(AccountEmailPanel, { playerId: user.id }) : createApp(LoginPage)).use(pinia).use(router);
  useAuthStore(pinia).checked = true;
  const root = document.createElement('main');
  document.body.appendChild(root);
  app.mount(root);
  cleanup = () => { app.unmount(); disposePinia(pinia); root.remove(); };
  const input = (id: string) => root.querySelector<HTMLInputElement>('#' + id)!;
  function fill(id: string, value: string) {
    input(id).value = value;
    input(id).dispatchEvent(new Event('input'));
  }
  async function submit() {
    await nextTick();
    root.querySelector('form')!.requestSubmit();
    await nextTick();
  }
  return { root, input, fill, submit, router, pinia };
}

it('only requires nickname and password and omits blank email from the request', async () => {
  const { root, input, fill, submit, router, pinia } = await mount();
  expect(input('username').required && input('password').required).toBe(true);
  expect(input('signup-email').required).toBe(false);
  expect(root.textContent).toContain('необязательно');
  expect(root.textContent).toContain('входить по почте и восстанавливать пароль');
  useI18n(pinia).setLocale('en', false);
  await nextTick();
  expect(root.textContent).toContain('sign in and reset your password');
  fill('username', username); fill('password', password);
  requests.post.mockResolvedValueOnce({ user });
  await submit();
  await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'));
  expect(requests.post).toHaveBeenCalledWith('/api/auth/register', { username, password }, undefined);
});

it('can verify on signup, preserving a leading zero and never sending a code in the URL', async () => {
  const { root, fill, submit, router } = await mount();
  requests.post.mockResolvedValueOnce({ user, verification: 'sent' });
  fill('username', username); fill('password', password); fill('signup-email', email);
  await submit();
  await vi.waitFor(() => expect(root.querySelector('#email-code')).toBeTruthy());
  expect(requests.post).toHaveBeenCalledWith('/api/auth/register', { username, password, email, locale: 'ru' }, undefined);
  expect(root.textContent).toContain('Подтвердить позже');
  expect(root.querySelector('.password-row')).toBeNull();
  expect(root.querySelector('#password')).toBeNull();
  requests.post.mockResolvedValueOnce({ masked: 'r•••@example.com', pending: null });
  fill('email-code', '012 345');
  await submit();
  await vi.waitFor(() => expect(root.textContent).toContain('Почта подтверждена'));
  expect(requests.post).toHaveBeenLastCalledWith('/api/auth/email/verify', { email, code: '012345', locale: 'ru' });
  expect(router.currentRoute.value.fullPath).not.toContain(email);
  expect(router.currentRoute.value.fullPath).not.toContain('012345');
});

it('lets the player continue if delivery fails, without registering twice', async () => {
  const { root, fill, submit, router } = await mount();
  requests.post.mockResolvedValueOnce({ user, verification: 'unavailable' });
  fill('username', username); fill('password', password); fill('signup-email', email);
  await submit();
  await vi.waitFor(() => expect(root.textContent).toContain('Аккаунт создан'));
  root.querySelector<HTMLButtonElement>('.finish')!.click();
  await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'));
  expect(requests.post).toHaveBeenCalledTimes(1);
});

it('uses the verified email for recovery and returns to sign in with no password retained', async () => {
  const { root, fill, input, submit } = await mount('/login');
  expect(root.textContent).toContain('Ник или почта');
  fill('username', email); fill('password', 'old password');
  root.querySelector<HTMLButtonElement>('.forgot')!.click();
  await nextTick();
  expect(input('recovery-email').value).toBe(email);
  requests.post.mockResolvedValue({ ok: true });
  await submit();
  await vi.waitFor(() => expect(input('email-code')).toBeTruthy());
  expect(requests.post).toHaveBeenCalledWith('/api/auth/password/request', { email, locale: 'ru' });
  fill('email-code', '012345'); fill('new-password', password); fill('repeat-password', 'not-matching');
  await submit();
  expect(requests.post).toHaveBeenCalledTimes(1);
  fill('repeat-password', password);
  await submit();
  await vi.waitFor(() => expect(root.textContent).toContain('Пароль изменён'));
  expect(requests.post).toHaveBeenLastCalledWith('/api/auth/password/reset', { email, password, code: '012345', locale: 'ru' });
  expect(input('username').value).toBe(email);
  expect(input('password').value).toBe('');
});

it('changes a password from the profile without email or navigation, clearing the old code prompt', async () => {
  requests.get.mockResolvedValueOnce({ pending: { email, retryAfter: 3 } }).mockResolvedValue({ pending: null });
  const { root, fill, input, submit, router, pinia } = await mount('/login', true);
  await vi.waitFor(() => expect(root.textContent).toContain('Ввести код'));
  root.querySelector<HTMLButtonElement>('.password-row button')!.click();
  await nextTick();
  expect(input('current-password').autocomplete).toBe('current-password');
  expect(input('new-password').autocomplete).toBe('new-password');
  fill('current-password', password);
  fill('new-password', 'new password'); fill('repeat-password', 'different');
  await submit();
  expect(root.textContent).toContain('Пароли не совпадают');
  for (const invalid of [password, 'я'.repeat(37)]) {
    fill('new-password', invalid); fill('repeat-password', invalid);
    await submit();
  }
  expect(requests.post).not.toHaveBeenCalled();
  useI18n(pinia).setLocale('en', false);
  fill('new-password', 'new password'); fill('repeat-password', 'new password');
  requests.post.mockResolvedValueOnce({ ok: true });
  await submit();
  await vi.waitFor(() => expect(root.textContent).toContain('Password changed'));
  expect(requests.post).toHaveBeenCalledWith('/api/auth/password/change', {
    currentPassword: password, newPassword: 'new password', locale: 'en',
  });
  expect(root.textContent).not.toContain(email);
  expect(root.querySelector('input[type="password"]')).toBeNull();
  expect(router.currentRoute.value.fullPath).toBe('/login');
});

it('allows changing the password after email lookup fails and clears credentials on cancellation', async () => {
  requests.get.mockRejectedValue(new Error('offline'));
  const { root, fill, input, submit } = await mount('/login', true);
  const open = async () => {
    await vi.waitFor(() => expect(root.textContent).toContain('Сменить пароль'));
    root.querySelector<HTMLButtonElement>('.password-row button')!.click();
    await nextTick();
  };
  await open();
  fill('current-password', password);
  fill('new-password', 'different'); fill('repeat-password', 'different');
  requests.post.mockRejectedValueOnce(new Error('offline'));
  await submit();
  await vi.waitFor(() => expect(input('current-password').value).toBe(''));
  expect(root.querySelector('[role=alert]')).toBeTruthy();
  root.querySelector<HTMLButtonElement>('.password-form .ghost')!.click();
  await open();
  expect(input('new-password').value).toBe('');
  expect(input('repeat-password').value).toBe('');
});
