<script setup lang="ts">
import GuestReward from '../collection/GuestReward.vue';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { usePageSeo } from '../composables/useSeo';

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
const error = ref(route.query.guestError ? (i18n.locale === 'en' ? 'Could not start a guest session. Please try again.' : 'Не удалось открыть гостевую сессию. Попробуйте ещё раз.') : '');
const busy = ref(false);

async function submit() {
  error.value = '';
  busy.value = true;
  try {
    if (mode.value === 'login') {
      await auth.login(username.value.trim(), password.value);
    } else {
      const guestId = auth.user?.isGuest ? auth.user.id : null;
      await auth.register(username.value.trim(), password.value);
      if (guestId && guestId === auth.user?.id && route.query.piece === '1') {
        await router.replace(i18n.localizedDestination('/players/' + encodeURIComponent(auth.user.username) + '?piece=1'));
        return;
      }
    }
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
    router.push(i18n.localizedDestination(redirect));
  } catch (e) {
    error.value = e instanceof Error ? e.message : (i18n.locale === 'en' ? 'Authentication error' : 'Ошибка');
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
    <section class="login-panel panel" aria-labelledby="login-title">
      <div class="login-head">
        <h1 id="login-title">{{ title }}</h1>
        <p v-if="!auth.user?.isGuest && route.query.piece !== '1'">{{ i18n.t.footer.brandDesc }}</p>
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
      <form @submit.prevent="submit">
        <div v-if="mode === 'register'" class="signup-language-row">
          <span>{{ i18n.locale === 'en' ? 'Interface language' : 'Язык интерфейса' }}</span>
          <button type="button" class="ghost signup-language" :disabled="busy"
            :aria-label="i18n.locale === 'en' ? 'Interface language: English. Switch to Russian' : 'Язык интерфейса: русский. Переключить на английский'"
            @click="i18n.setLocale(i18n.locale === 'en' ? 'ru' : 'en')">{{ i18n.locale.toUpperCase() }}</button>
        </div>
        <div class="form-row">
          <label class="field-label" for="username">{{ savingGuest ? (en ? 'Choose a username' : 'Выберите ник') : i18n.t.login.usernameLabel }}</label>
          <input id="username" v-model="username" autocomplete="username" :placeholder="i18n.locale === 'en' ? 'e.g. fischer' : 'например, kasparov'" required />
        </div>
        <div class="form-row">
          <label class="field-label" for="password">
            {{ i18n.t.login.passwordLabel }}
            <span v-if="savingGuest" class="dim">{{ en ? '(at least 8 characters)' : '(не менее 8 символов)' }}</span>
          </label>
          <input id="password" v-model="password" :minlength="mode === 'register' ? 8 : undefined" type="password" :autocomplete="mode === 'register' ? 'new-password' : 'current-password'" required />
        </div>
        <p v-if="error" role="alert" class="error-text">{{ error }}</p>
        <button class="primary block" type="submit" :disabled="busy">
          {{ busy ? (en ? 'Please wait…' : 'Секунду…') : mode === 'login' ? i18n.t.login.loginSubmit : savingGuest ? (en ? 'Create account and save' : 'Создать аккаунт и сохранить') : i18n.t.login.registerSubmit }}
        </button>
      </form>
      <button v-if="!auth.user" class="block ghost" :disabled="busy" @click="playAsGuest">{{ i18n.locale === 'en' ? 'Play as guest' : 'Играть гостем без регистрации' }}</button>
      <p class="switch-mode">
        <template v-if="mode === 'login'">
          {{ i18n.locale === 'en' ? "Don't have an account?" : 'Нет аккаунта?' }}
          <a href="#" @click.prevent="mode = 'register'">{{ en ? 'Register' : 'Зарегистрироваться' }}</a>
        </template>
        <template v-else>
          {{ i18n.locale === 'en' ? 'Already have an account?' : 'Уже есть аккаунт?' }}
          <a href="#" :aria-describedby="savingGuest ? 'guest-transfer' : undefined" @click.prevent="mode = 'login'">{{ en ? 'Sign in' : 'Войти' }}</a>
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
.login-panel > .block { margin-top: var(--gap-xs); }
@media (max-width: 640px) {
  .login-wrap { padding-block: 0; }
}
.signup-language-row {display:flex;justify-content:space-between;align-items:center;gap:6px 10px;flex-wrap:wrap;color:var(--ink-2);font-weight:600;margin-bottom:var(--gap-m);}
.signup-language {min-width:44px;min-height:44px;display:grid;place-items:center;border:1px solid var(--line);}
</style>
