<script setup lang="ts">
import GuestReward from '../collection/GuestReward.vue';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { usePageSeo } from '../composables/useSeo';
import type { VerificationStatus } from 'shared';
import { api, ApiError } from '../api/rest';
import AccountEmailPanel from '../components/AccountEmailPanel.vue';
import EmailCodeForm from '../components/EmailCodeForm.vue';
import { emailError } from '../utils/emailError';

const auth = useAuthStore();
const router = useRouter();
const route = useRoute();
const i18n = useI18n();

usePageSeo({ canonical: '/login' });

const mode = ref<'login' | 'register'>(route.query.claim === '1' ? 'register' : 'login');
const en = computed(() => i18n.locale === 'en');
const savingGuest = computed(() => auth.user?.isGuest && mode.value === 'register');
const title = computed(() => {
  if (!auth.user?.isGuest) return i18n.t.nav.brand;
  if (savingGuest.value) return en.value ? 'Create your account' : 'Регистрация';
  return en.value ? 'Sign in' : 'Вход в аккаунт';
});
const saveGames = computed(() => en.value
  ? 'Choose a username and password to keep your game history.'
  : 'Выберите ник и пароль, чтобы сохранить историю партий.');
const transferNotice = computed(() => en.value
  ? 'Your guest games and awards won’t transfer to another account.'
  : 'Гостевые партии и награды не переносятся в другой аккаунт.');
const username = ref('');
const password = ref('');
const email = ref('');
const signup = ref<{ playerId: number; email: string; verification: VerificationStatus }>();
const recovery = ref<'address' | 'code' | null>(null);
const changed = ref(false);
let claimedPiece = false;
const error = ref(route.query.guestError ? (i18n.locale === 'en' ? 'Could not start a guest session. Please try again.' : 'Не удалось открыть гостевую сессию. Попробуйте ещё раз.') : '');
const busy = ref(false);

function finish() {
  if (claimedPiece && auth.user) {
    return router.replace(i18n.localizedDestination('/players/' + encodeURIComponent(auth.user.username) + '?piece=1'));
  }
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
  return router.push(i18n.localizedDestination(redirect));
}
function switchMode(next: 'register' | 'login') {
  if (busy.value) return;
  mode.value = next;
  password.value = error.value = '';
  changed.value = false;
  if (next === 'register' && username.value.includes('@')) {
    email.value = username.value;
    username.value = '';
  }
}
function forgot() {
  password.value = error.value = '';
  changed.value = false;
  email.value = username.value.includes('@') ? username.value.trim() : '';
  recovery.value = 'address';
}
async function requestReset() {
  if (busy.value) return;
  error.value = '';
  busy.value = true;
  try {
    await api.post('/api/auth/password/request', { email: email.value, locale: i18n.locale });
    recovery.value = 'code';
  } catch (e) { error.value = emailError(e, en.value); }
  finally { busy.value = false; }
}
function backToLogin(success = false) {
  if (success) username.value = email.value;
  email.value = error.value = '';
  changed.value = success;
  recovery.value = null;
}
async function submit() {
  if (busy.value) return;
  error.value = '';
  changed.value = false;
  busy.value = true;
  try {
    if (mode.value === 'login') {
      await auth.login(username.value.trim(), password.value);
    } else {
      const guestId = auth.user?.isGuest ? auth.user.id : null;
      const verification = await auth.register(username.value.trim(), password.value, email.value, i18n.locale);
      password.value = '';
      claimedPiece = !!guestId && guestId === auth.user?.id && route.query.piece === '1';
      if (email.value && auth.user) {
        signup.value = { playerId: auth.user.id, email: email.value, verification: verification ?? 'unavailable' };
        return;
      }
    }
    await finish();
  } catch (e) {
    error.value = e instanceof ApiError && en.value && e.status === 401 ? 'Incorrect username, email or password.'
      : e instanceof Error ? e.message : (en.value ? 'Authentication error' : 'Ошибка');
  } finally {
    busy.value = false;
  }
}
async function playAsGuest() {
  busy.value = true; error.value = '';
  try {
    await auth.ensureGuest();
    const target = typeof route.query.redirect === 'string' ? route.query.redirect : '/?action=quick';
    router.push(i18n.localizedDestination(target));
  } catch (e) { error.value = e instanceof Error ? e.message : 'Ошибка'; }
  finally { busy.value = false; }
}
</script>

<template>
  <div class="login-wrap">
    <AccountEmailPanel v-if="signup && signup.playerId === auth.user?.id" :player-id="signup.playerId" :signup="signup" @continue="finish" />
    <section v-else-if="recovery" class="login-panel panel" aria-labelledby="reset-title">
      <div class="login-head">
        <h1 id="reset-title">{{ en ? 'Reset password' : 'Восстановление пароля' }}</h1>
      </div>
      <form v-if="recovery === 'address'" @submit.prevent="requestReset">
        <div class="form-row">
          <label class="field-label" for="recovery-email">{{ en ? 'Verified email' : 'Подтверждённая почта' }}</label>
          <input id="recovery-email" v-model.trim="email" type="email" autocomplete="email" maxlength="254" required />
        </div>
        <p v-if="error" role="alert" class="error-text">{{ error }}</p>
        <button type="submit" class="primary block" :disabled="busy">{{ en ? 'Send code' : 'Отправить код' }}</button>
      </form>
      <EmailCodeForm v-else :email="email" @edit="recovery = 'address'" @reset="backToLogin(true)" />
      <button class="block ghost" type="button" :disabled="busy" @click="backToLogin()">{{ en ? 'Back to sign in' : 'Вернуться ко входу' }}</button>
    </section>
    <section v-else class="login-panel panel" aria-labelledby="login-title">
      <div class="login-head">
        <h1 id="login-title">{{ mode === 'register' ? (en ? 'Create account' : 'Регистрация') : title }}</h1>
        <p v-if="!auth.user?.isGuest && mode === 'login' && route.query.piece !== '1'">{{ i18n.t.footer.brandDesc }}</p>
        <p v-else-if="auth.user?.isGuest && !savingGuest">{{ transferNotice }}</p>
      </div>
      <GuestReward v-if="savingGuest && route.query.piece === '1'" place="claim">
        <p class="dim">{{ saveGames }}</p>
      </GuestReward>
      <p v-else-if="savingGuest" class="dim">{{ saveGames }}</p>
      <p v-else-if="!auth.user && route.query.piece === '1' && mode === 'register'" role="status" class="dim">
        {{ en ? 'No guest session is active in this browser. A new account won’t include the previous games or pawn.' : 'В этом браузере нет активной гостевой сессии. Прежние партии и пешка не попадут в новый аккаунт.' }}
      </p>
      <p v-if="route.query.redirect === '/history'" class="dim">{{ i18n.locale === 'en' ? 'Sign in or save your guest account to open the game archive.' : 'Войдите или сохраните гостевой аккаунт, чтобы открыть архив партий.' }}</p>
      <p v-if="changed" class="success" role="status">{{ en ? 'Password changed. Sign in with your new password.' : 'Пароль изменён. Войдите с новым паролем.' }}</p>
      <form @submit.prevent="submit">
        <div v-if="mode === 'register'" class="signup-language-row">
          <span>{{ i18n.locale === 'en' ? 'Interface language' : 'Язык интерфейса' }}</span>
          <button type="button" class="ghost signup-language" :disabled="busy"
            :aria-label="i18n.locale === 'en' ? 'Interface language: English. Switch to Russian' : 'Язык интерфейса: русский. Переключить на английский'"
            @click="i18n.setLocale(i18n.locale === 'en' ? 'ru' : 'en')">{{ i18n.locale.toUpperCase() }}</button>
        </div>
        <div class="form-row">
          <label class="field-label" for="username">{{ mode === 'login' ? (en ? 'Username or email' : 'Ник или почта') : (en ? 'Username' : 'Ник') }}</label>
          <input id="username" v-model="username" autocomplete="username" autocapitalize="none" spellcheck="false"
            :placeholder="mode === 'register' ? (en ? 'e.g. fischer' : 'например, kasparov') : undefined"
            :minlength="mode === 'register' ? 3 : undefined" :maxlength="mode === 'register' ? 30 : 254" required />
        </div>
        <div class="form-row">
          <label class="field-label" for="password">
            {{ i18n.t.login.passwordLabel }}
            <span v-if="mode === 'register'" class="dim">{{ en ? '(at least 8 characters)' : '(от 8 символов)' }}</span>
          </label>
          <input id="password" v-model="password" :minlength="mode === 'register' ? 8 : undefined" type="password" :autocomplete="mode === 'register' ? 'new-password' : 'current-password'" required />
        </div>
        <div v-if="mode === 'register'" class="form-row">
          <label class="field-label" for="signup-email">{{ en ? 'Email' : 'Почта' }} <span class="dim">{{ en ? '(optional)' : '(необязательно)' }}</span></label>
          <input id="signup-email" v-model.trim="email" type="email" autocomplete="email" placeholder="player@example.com" maxlength="254" aria-describedby="email-benefits" :disabled="busy" />
          <p id="email-benefits">{{ en ? 'Once verified, you can use your email to sign in and reset your password.' : 'После подтверждения вы сможете входить по почте и восстанавливать пароль.' }}</p>
        </div>
        <button v-else class="forgot ghost" type="button" :disabled="busy" @click="forgot">{{ en ? 'Forgot password?' : 'Забыли пароль?' }}</button>
        <p v-if="error" role="alert" class="error-text">{{ error }}</p>
        <button class="primary block" type="submit" :disabled="busy">
          {{ busy ? (en ? 'Please wait…' : 'Секунду…') : mode === 'login' ? i18n.t.login.loginSubmit : savingGuest ? (en ? 'Create account and save' : 'Создать аккаунт и сохранить') : i18n.t.login.registerSubmit }}
        </button>
      </form>
      <button v-if="!auth.user" class="block ghost" :disabled="busy" @click="playAsGuest">{{ i18n.locale === 'en' ? 'Play as guest' : 'Играть гостем без регистрации' }}</button>
      <p class="switch-mode">
        <template v-if="mode === 'login'">
          {{ i18n.locale === 'en' ? "Don't have an account?" : 'Нет аккаунта?' }}
          <a href="#" @click.prevent="switchMode('register')">{{ en ? 'Register' : 'Зарегистрироваться' }}</a>
        </template>
        <template v-else>
          {{ i18n.locale === 'en' ? 'Already have an account?' : 'Уже есть аккаунт?' }}
          <a href="#" :aria-describedby="savingGuest ? 'guest-transfer' : undefined" @click.prevent="switchMode('login')">{{ en ? 'Sign in' : 'Войти' }}</a>
          <span v-if="savingGuest" id="guest-transfer" class="dim">{{ transferNotice }}</span>
        </template>
      </p>
    </section>
  </div>
</template>

<style scoped>
.login-wrap {
  display: flex;
  justify-content: center;
  padding-block: clamp(var(--gap-m), 6vh, 64px);
}

.login-panel {
  width: min(100%, 380px);
  padding: var(--modal-pad);
}

.login-head {
  text-align: center;
  margin-bottom: var(--gap-l);
}

.login-head p {
  color: var(--ink-3);
  margin: var(--gap-xs) 0 0;
  font-size: 14px;
}

.switch-mode {
  text-align: center;
  font-size: 13px;
  color: var(--ink-2);
  margin: var(--gap-m) 0 0;
}
#guest-transfer {
  display: block;
  margin-top: var(--gap-xs);
}

.block { min-height: var(--control-size); white-space: normal; }
input { font-size:16px; }
.field-label { font-size:14px; }
.field-label .dim { color:var(--ink-2); font-weight:400; }
.forgot { display:block; margin:-10px 0 8px auto; padding:6px 0; }
.forgot, .switch-mode a { text-decoration:underline; text-underline-offset:3px; }
#email-benefits { color:var(--ink-2); font-size:13px; margin-top:6px; }
.success { padding:var(--gap-s); border-radius:var(--r-s); color:var(--ok); background:var(--ok-soft); }
.login-panel > .block { margin-top: var(--gap-xs); }
@media (max-width: 640px) {
  .login-wrap { padding-block: 0; }
}
.signup-language-row {display:flex;justify-content:space-between;align-items:center;gap:6px 10px;flex-wrap:wrap;color:var(--ink-2);font-weight:600;margin-bottom:var(--gap-m);}
.signup-language {min-width:44px;min-height:44px;display:grid;place-items:center;border:1px solid var(--line);}
</style>
