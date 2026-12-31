<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { EMAIL_RESEND_SECONDS, type PrivateEmail, type VerificationStatus } from 'shared';
import { accountApi } from '../api/rest';
import { useI18n } from '../stores/i18n';
import { emailError } from '../utils/emailError';
import EmailCodeForm from './EmailCodeForm.vue';
import PasswordChangeForm from './PasswordChangeForm.vue';

const props = defineProps<{
  playerId: number;
  signup?: { email: string; verification: VerificationStatus };
}>();
const emit = defineEmits<{ continue: [] }>();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const api = accountApi(props.playerId);
const state = ref<PrivateEmail>({ masked: null, pending: null });
const step = ref<'loading' | 'failed' | 'summary' | 'address' | 'code' | 'password'>(props.signup ? 'code' : 'loading');
const passwordChanged = ref(false);
const address = ref(props.signup?.email ?? '');
const password = ref('');
const busy = ref(false);
const error = ref('');
const retryAfter = ref(EMAIL_RESEND_SECONDS);
const verified = computed(() => !!state.value.masked);
const title = computed(() => {
  if (props.signup) {
    if (verified.value) return en.value ? 'Email verified' : 'Почта подтверждена';
    return en.value ? 'Account created' : 'Аккаунт создан';
  }
  return en.value ? 'Email and security' : 'Почта и безопасность';
});

if (props.signup && props.signup.verification !== 'sent') {
  step.value = 'address';
  error.value = props.signup.verification === 'limited'
    ? (en.value ? 'Too many requests. Try again later in your profile.' : 'Слишком много запросов. Попробуйте позже в профиле.')
    : (en.value ? 'Could not send a code. You can verify later in your profile.' : 'Не удалось отправить код. Почту можно подтвердить позже в профиле.');
}

async function load(openCode = false) {
  step.value = 'loading';
  error.value = '';
  try {
    state.value = await api.get<PrivateEmail>('/api/auth/email');
    const pending = state.value.pending;
    if (openCode && pending) {
      address.value = pending.email;
      retryAfter.value = pending.retryAfter;
      step.value = 'code';
    } else step.value = 'summary';
  } catch (e) {
    step.value = 'failed';
    error.value = emailError(e, en.value);
  }
}
onMounted(() => { if (!props.signup) void load(); });

function edit(message = '') {
  passwordChanged.value = false;
  error.value = message;
  password.value = '';
  step.value = 'address';
}
async function request() {
  if (busy.value) return;
  error.value = '';
  busy.value = true;
  try {
    await api.post('/api/auth/email/request', { email: address.value.trim(), password: password.value, locale: i18n.locale });
    retryAfter.value = EMAIL_RESEND_SECONDS;
    step.value = 'code';
  } catch (e) { error.value = emailError(e, en.value); }
  finally { password.value = ''; busy.value = false; }
}
function confirmed(data: PrivateEmail) {
  state.value = data;
  address.value = '';
  step.value = 'summary';
}
function changed() {
  passwordChanged.value = true;
  address.value = '';
  void load();
}
</script>

<template>
  <section class="panel mail-panel" :class="{ signup }" aria-labelledby="mail-title">
    <div class="mail-heading">
      <component :is="signup ? 'h1' : 'h2'" id="mail-title">{{ title }}</component>
      <span v-if="!signup" class="private">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3"/></svg>
        {{ en ? 'Only visible to you' : 'Видно только вам' }}
      </span>
    </div>
    <p v-if="step === 'loading'" role="status">{{ en ? 'Loading…' : 'Загрузка…' }}</p>
    <div v-else-if="step === 'failed'">
      <p class="error-text" role="alert">{{ error }}</p>
      <button type="button" @click="load()">{{ en ? 'Retry' : 'Повторить' }}</button>
    </div>
    <div v-else-if="step === 'summary'" class="summary">
      <span class="stamp" :class="{ verified }">
        <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path v-if="verified" d="M12 2 3 6v6q0 6 9 10 9-4 9-10V6L12 2ZM8 12l3 3 5-6"/>
          <path v-else d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM2 6l10 7L22 6"/>
        </svg>
      </span>
      <div role="status">
        <strong v-if="verified">{{ state.masked }}<template v-if="!signup"> · {{ en ? 'Verified' : 'Подтверждена' }}</template></strong>
        <strong v-else>{{ state.pending ? (en ? 'Check your email' : 'Подтвердите почту') : (en ? 'No email linked' : 'Почта не привязана') }}</strong>
        <p v-if="state.pending">{{ en ? 'Code sent to' : 'Код отправлен на' }} {{ state.pending.email }}.</p>
        <p v-else-if="verified">{{ en ? 'You can sign in with your email and reset your password.' : 'Теперь вы можете входить по почте и восстанавливать пароль.' }}</p>
        <p v-else>{{ en ? 'Add an email to sign in with it and reset your password.' : 'Добавьте почту, чтобы входить по ней и восстанавливать пароль.' }}</p>
      </div>
      <button v-if="!signup && state.pending" type="button" class="primary" @click="load(true)">{{ en ? 'Enter code' : 'Ввести код' }}</button>
      <button v-else-if="!signup" :class="{ primary: !verified }" type="button" @click="edit()">
        {{ verified ? (en ? 'Change email' : 'Сменить почту') : (en ? 'Add email' : 'Добавить почту') }}
      </button>
    </div>
    <PasswordChangeForm v-else-if="step === 'password'" :player-id="playerId" @changed="changed" @cancel="load()" />
    <div v-else class="editor">
      <p v-if="verified" class="note">{{ en ? 'Your previous address will work until you verify the new one.' : 'Пока новый адрес не подтверждён, действует прежний.' }}</p>
      <EmailCodeForm v-if="step === 'code'" :email="address" :player-id="playerId" :retry-after="retryAfter" @verified="confirmed" @edit="edit" />
      <form v-else @submit.prevent="request">
        <div class="form-row">
          <label for="account-email" class="field-label">{{ en ? 'Email' : 'Электронная почта' }}</label>
          <input id="account-email" v-model.trim="address" type="email" placeholder="player@example.com" autocomplete="email" maxlength="254" required />
        </div>
        <div class="form-row">
          <label for="current-password" class="field-label">{{ en ? 'Current password' : 'Текущий пароль' }}</label>
          <input id="current-password" v-model="password" type="password" autocomplete="current-password" required />
        </div>
        <p v-if="error" class="error-text" role="alert">{{ error }}</p>
        <button type="submit" class="primary block" :disabled="busy">{{ en ? 'Send code' : 'Отправить код' }}</button>
      </form>
      <button v-if="!signup" type="button" class="block ghost" :disabled="busy" @click="password = ''; load()">{{ en ? 'Close' : 'Закрыть' }}</button>
    </div>
    <div v-if="!signup && (step === 'summary' || step === 'failed')" class="summary password-row">
      <span class="stamp" :class="{ verified: passwordChanged }">
        <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path v-if="passwordChanged" d="m4 12 5 5L20 6" />
          <path v-else d="M14 4a6 6 0 0 0-5.7 7.9L2 18.2V22h4v-3h3v-2h2l1.3-1.3A6 6 0 1 0 14 4Zm2 5h.01" />
        </svg>
      </span>
      <div role="status">
        <strong v-if="passwordChanged">{{ en ? 'Password changed' : 'Пароль изменён' }}</strong>
        <strong v-else>{{ en ? 'Password' : 'Пароль' }}</strong>
        <p v-if="passwordChanged">{{ en ? 'You’re still signed in here. Other sessions have ended.' : 'Вы остались в аккаунте. На других устройствах сеансы завершены.' }}</p>
        <p v-else>{{ en ? 'Use your current password to set a new one.' : 'Чтобы задать новый пароль, введите текущий.' }}</p>
      </div>
      <button type="button" @click="passwordChanged = false; step = 'password'">{{ en ? 'Change password' : 'Сменить пароль' }}</button>
    </div>
    <button v-if="signup" type="button" class="block finish" :class="verified ? 'primary' : 'ghost'" :disabled="busy" @click="emit('continue')">
      {{ verified ? (en ? 'Continue' : 'Продолжить') : (en ? 'Verify later' : 'Подтвердить позже') }}
    </button>
  </section>
</template>

<style scoped>
.mail-panel { padding:var(--modal-pad); min-width:0; }
.mail-heading, .private, .summary { display:flex; align-items:center; gap:var(--gap-m); }
.mail-heading { justify-content:space-between; gap:6px; flex-wrap:wrap; border-bottom:1px solid var(--line); padding-bottom:var(--gap-m); margin-bottom:var(--gap-m); }
.signup { width:min(100%, 400px); }
.signup .mail-heading { justify-content:center; }
.private, .summary p, .note { color:var(--ink-2); font-size:13px; gap:5px; }
.summary strong { font-size:16px; }
.summary div { overflow-wrap:anywhere; min-width:0; }
.summary button { flex:none; margin-left:auto; }
.password-row { margin-top:var(--gap-m); padding-top:var(--gap-m); border-top:1px solid var(--line); }
.stamp { padding:12px; color:var(--accent); background:var(--accent-soft); border-radius:var(--r-m); }
.stamp svg { display:block; }
.verified { color:var(--ok); background:var(--ok-soft); }
.editor { max-width:440px; margin:auto; }
button { min-height:var(--control-size); white-space:normal; }
input { font-size:16px; }
.finish, .block.ghost { margin-top:var(--gap-xs); }
@media (max-width:640px) {
  .summary { display:grid; grid-template-columns:auto minmax(0,1fr); align-items:start; gap:var(--gap-s); }
  .summary button { grid-column:1/-1; width:100%; }
}
</style>
