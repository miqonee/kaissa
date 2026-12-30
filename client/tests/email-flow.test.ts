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
afterEach(() => { cleanup?.(); vi.resetAllMocks(); vi.unstubAllGlobals(); });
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

it('accepts a single code from pasted email text and keeps leading zeros without automatic submission', async () => {
  requests.get.mockResolvedValue({ pending: { email, retryAfter: 30 } });
  const { root, input, submit } = await mount('/login', true);
  await vi.waitFor(() => expect(root.querySelector('.summary .primary')).toBeTruthy());
  root.querySelector<HTMLButtonElement>('.summary .primary')!.click();
  await vi.waitFor(() => expect(input('email-code')).toBeTruthy());
  const field = input('email-code');
  expect(field.autocomplete).toBe('one-time-code');
  expect(field.inputMode).toBe('numeric');
  expect(field.maxLength).toBe(6);
  async function paste(value: string) {
    const event = new Event('paste', { cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { getData: () => value } });
    field.dispatchEvent(event);
    await nextTick();
    expect(event.defaultPrevented).toBe(true);
  }
  for (const invalid of ['1234567', 'Код 123456 или 654321', '10 минут']) {
    await paste(invalid);
    expect(field.value).toBe('');
    expect(root.querySelector('[role=alert]')).toBeTruthy();
  }
  await paste('010-203');
  expect(field.value).toBe('010203');
  await paste('Код подтверждения\n004271\nКод действует 10 минут');
  expect(field.value).toBe('004271');
  expect(root.querySelector('[role=alert]')).toBeNull();
  expect(requests.post).not.toHaveBeenCalled();
  requests.post.mockResolvedValueOnce({ masked: 'r•••@example.com', pending: null });
  await submit();
  expect(requests.post).toHaveBeenCalledWith('/api/auth/email/verify', { email, code: '004271', locale: 'ru' });
});

it('asks for clipboard access only on click and supports manual entry if the browser blocks it', async () => {
  const readText = vi.fn();
  vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { readText } } }));
  const { root, input, fill, submit, pinia } = await mount('/login');
  root.querySelector<HTMLButtonElement>('.forgot')!.click();
  await nextTick();
  fill('recovery-email', email);
  requests.post.mockResolvedValue({ ok: true });
  await submit();
  await vi.waitFor(() => expect(input('email-code')).toBeTruthy());
  const field = input('email-code');
  const paste = root.querySelector<HTMLButtonElement>('.paste-code')!;
  expect(paste.textContent).toContain('Вставить');
  expect(readText).not.toHaveBeenCalled();
  readText.mockRejectedValueOnce(new Error('Denied'));
  paste.click();
  await vi.waitFor(() => expect(root.querySelector('#paste-help')?.textContent).toContain('Ctrl+V'));
  expect(document.activeElement).toBe(field);
  fill('email-code', '012345');
  useI18n(pinia).setLocale('en', false);
  await nextTick();
  expect(root.querySelector('#paste-help')).toBeNull();
  expect(paste.textContent).toContain('Paste');
  readText.mockResolvedValueOnce('Your verification code\n001203\n10 minutes');
  paste.click();
  await vi.waitFor(() => expect(field.value).toBe('001203'));
  let resolve!: (value: string) => void;
  readText.mockReturnValueOnce(new Promise<string>(r => { resolve = r; }));
  paste.click();
  fill('email-code', '123456');
  resolve('000000');
  await vi.waitFor(() => expect(paste.disabled).toBe(false));
  expect(field.value).toBe('123456');
  expect(readText).toHaveBeenCalledTimes(3);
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
