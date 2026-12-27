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
        <h1 id="login-title">{{ auth.user?.isGuest && mode === 'register' ? (i18n.locale === 'en' ? 'Save your account' : 'Сохраните аккаунт') : i18n.t.nav.brand }}</h1>
        <p>{{ i18n.t.footer.brandDesc }}</p>
      </div>
      <GuestReward v-if="auth.user?.isGuest && mode === 'register' && route.query.piece === '1'" place="claim" />
      <p v-if="!auth.user && route.query.piece === '1' && mode === 'register'" role="status" class="dim">
        {{ i18n.locale === 'en' ? 'This browser has no active guest session. A new account will start without the previous games or piece.' : 'В этом браузере нет активной гостевой сессии. Новый аккаунт будет без прежних партий и фигурки.' }}
      </p>
      <p v-if="auth.user?.isGuest" class="dim">{{ i18n.locale === 'en' ? 'Choose a name and password to keep this guest’s games. Signing into another account does not merge histories.' : 'Ник и пароль сохранят партии этого гостя. Вход в другой аккаунт не объединяет истории.' }}</p>
      <p v-if="route.query.redirect === '/history'" class="dim">{{ i18n.locale === 'en' ? 'Sign in or save your guest account to open the game archive.' : 'Войдите или сохраните гостевой аккаунт, чтобы открыть архив партий.' }}</p>
      <form @submit.prevent="submit">
        <div v-if="mode === 'register'" class="signup-language-row">
          <span>{{ i18n.locale === 'en' ? 'Interface language' : 'Язык интерфейса' }}</span>
          <button type="button" class="ghost signup-language" :disabled="busy"
            :aria-label="i18n.locale === 'en' ? 'Interface language: English. Switch to Russian' : 'Язык интерфейса: русский. Переключить на английский'"
            @click="i18n.setLocale(i18n.locale === 'en' ? 'ru' : 'en')">{{ i18n.locale.toUpperCase() }}</button>
        </div>
        <div class="form-row">
          <label class="field-label" for="username">{{ auth.user?.isGuest && mode === 'register' ? (i18n.locale === 'en' ? 'Choose a new username' : 'Выберите новый ник') : i18n.t.login.usernameLabel }}</label>
          <input id="username" v-model="username" autocomplete="username" :placeholder="i18n.locale === 'en' ? 'e.g. fischer' : 'например, kasparov'" required />
        </div>
        <div class="form-row">
          <label class="field-label" for="password">{{ i18n.t.login.passwordLabel }}</label>
          <input id="password" v-model="password" :minlength="mode === 'register' ? 8 : undefined" type="password" :autocomplete="mode === 'register' ? 'new-password' : 'current-password'" required />
        </div>
        <p v-if="error" class="error-text">{{ error }}</p>
        <button class="primary block" type="submit" :disabled="busy">
          {{ busy ? (i18n.locale === 'en' ? 'Please wait…' : 'Секунду…') : mode === 'login' ? i18n.t.login.loginSubmit : auth.user?.isGuest ? (i18n.locale === 'en' ? 'Register and save' : 'Зарегистрироваться и сохранить') : i18n.t.login.registerSubmit }}
        </button>
      </form>
      <button v-if="!auth.user" class="block ghost" :disabled="busy" @click="playAsGuest">{{ i18n.locale === 'en' ? 'Play as guest' : 'Играть гостем без регистрации' }}</button>
      <p class="switch-mode">
        <template v-if="mode === 'login'">
          {{ i18n.locale === 'en' ? "Don't have an account?" : 'Нет аккаунта?' }}
          <a href="#" @click.prevent="mode = 'register'">{{ i18n.locale === 'en' ? 'Register now' : 'Зарегистрируйтесь' }}</a>
        </template>
        <template v-else>
          {{ i18n.locale === 'en' ? 'Already have an account?' : 'Уже есть аккаунт?' }}
          <a href="#" @click.prevent="mode = 'login'">{{ i18n.locale === 'en' ? 'Sign In' : 'Войти' }}</a>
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

.block { min-height: var(--control-size); white-space: normal; }
.login-panel > .block { margin-top: var(--gap-xs); }
@media (max-width: 640px) {
  .login-wrap { padding-block: 0; }
}
.signup-language-row {display:flex;justify-content:space-between;align-items:center;gap:6px 10px;flex-wrap:wrap;color:var(--ink-2);font-weight:600;margin-bottom:var(--gap-m);}
.signup-language {min-width:44px;min-height:44px;display:grid;place-items:center;border:1px solid var(--line);}
</style>
