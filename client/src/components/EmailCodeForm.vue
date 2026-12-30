<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { EMAIL_CODE_MINUTES, EMAIL_RESEND_SECONDS, type PrivateEmail } from 'shared';
import { accountApi, api, ApiError } from '../api/rest';
import { useI18n } from '../stores/i18n';
import { emailError } from '../utils/emailError';

const props = defineProps<{
  email: string;
  retryAfter?: number;
  // Password recovery is public. Address verification is always bound to the current player.
  playerId?: number;
}>();
const emit = defineEmits<{
  verified: [state: PrivateEmail];
  reset: [];
  edit: [message?: string];
}>();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const recovery = computed(() => props.playerId == null);
const code = ref('');
const password = ref('');
const repeat = ref('');
const error = ref('');
const busy = ref(false);
const resent = ref(false);
const codeInput = ref<HTMLInputElement>();
const seconds = ref(props.retryAfter ?? EMAIL_RESEND_SECONDS);
let readyAt = Date.now() + seconds.value * 1000;
let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  codeInput.value?.focus();
  timer = setInterval(() => { seconds.value = Math.max(0, Math.ceil((readyAt - Date.now()) / 1000)); }, 1000);
});
onUnmounted(() => clearInterval(timer));

function enterCode(event: Event) {
  const input = event.target as HTMLInputElement;
  code.value = input.value = input.value.replace(/\D/g, '').slice(0, 6);
  error.value = '';
}

async function resend() {
  if (busy.value || seconds.value) return;
  busy.value = true;
  error.value = '';
  try {
    const body = { email: props.email, locale: i18n.locale };
    if (props.playerId == null) await api.post('/api/auth/password/request', body);
    else await accountApi(props.playerId).post('/api/auth/email/request', { ...body, resend: true });
    code.value = '';
    resent.value = true;
    readyAt = Date.now() + EMAIL_RESEND_SECONDS * 1000;
    seconds.value = EMAIL_RESEND_SECONDS;
    codeInput.value?.focus();
  } catch (e) {
    if (e instanceof ApiError && e.code === 'REQUEST_EXPIRED') emit('edit', emailError(e, en.value));
    else error.value = emailError(e, en.value);
  }
  finally { busy.value = false; }
}

async function submit() {
  if (busy.value) return;
  error.value = '';
  if (recovery.value && password.value !== repeat.value) {
    error.value = en.value ? 'The passwords do not match.' : 'Пароли не совпадают.';
    return;
  }
  busy.value = true;
  try {
    const body = { email: props.email, code: code.value, locale: i18n.locale };
    if (props.playerId == null) {
      await api.post('/api/auth/password/reset', { ...body, password: password.value });
      emit('reset');
    } else {
      const state = await accountApi(props.playerId).post<PrivateEmail>('/api/auth/email/verify', body);
      emit('verified', state);
    }
  } catch (e) {
    error.value = emailError(e, en.value);
    codeInput.value?.select();
  } finally { busy.value = false; }
}
</script>

<template>
  <form class="code-form" @submit.prevent="submit">
    <p role="status" class="destination">
      {{ recovery
        ? (en ? 'If this address is verified, we’ll send a code to' : 'Если почта подтверждена, код придёт на')
        : (en ? 'We sent a code to' : 'Отправили код на') }} <strong>{{ email }}</strong>.
      {{ en ? `It expires in ${EMAIL_CODE_MINUTES} minutes.` : `Код действует ${EMAIL_CODE_MINUTES} минут.` }}
      <span v-if="resent">{{ en ? 'Use the most recent email.' : 'Используйте код из последнего письма.' }}</span>
    </p>
    <div class="form-row">
      <label class="field-label" for="email-code">{{ en ? 'Code from the email' : 'Код из письма' }}</label>
      <input id="email-code" ref="codeInput" :value="code" type="text" inputmode="numeric" autocomplete="one-time-code"
        pattern="[0-9]{6}" maxlength="12" placeholder="••••••" required @input="enterCode" />
    </div>
    <template v-if="recovery">
      <div class="form-row">
        <label class="field-label" for="new-password">{{ en ? 'New password (at least 8 characters)' : 'Новый пароль (от 8 символов)' }}</label>
        <input id="new-password" v-model="password" type="password" autocomplete="new-password" minlength="8" required />
      </div>
      <div class="form-row">
        <label class="field-label" for="repeat-password">{{ en ? 'Repeat password' : 'Повторите пароль' }}</label>
        <input id="repeat-password" v-model="repeat" type="password" autocomplete="new-password" minlength="8" required />
      </div>
    </template>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
    <button class="block primary" type="submit" :disabled="busy">
      {{ recovery ? (en ? 'Set new password' : 'Сохранить пароль') : (en ? 'Verify email' : 'Подтвердить почту') }}
    </button>
    <div class="tools">
      <button class="ghost" type="button" :disabled="busy || seconds > 0" @click="resend">
        {{ seconds ? (en ? `Resend in ${seconds}s` : `Повторить через ${seconds} с`) : (en ? 'Resend code' : 'Отправить ещё раз') }}
      </button>
      <button class="ghost" type="button" :disabled="busy" @click="emit('edit')">{{ en ? 'Edit address' : 'Исправить адрес' }}</button>
    </div>
  </form>
</template>

<style scoped>
.destination { color:var(--ink-2); overflow-wrap:anywhere; font-size:14px; }
.destination strong { color:var(--ink); }
#email-code { font:600 26px/1.35 var(--font-mono); text-align:center; letter-spacing:.35em; padding-inline: .5em .15em; }
input { font-size:16px; }
button { min-height:var(--control-size); white-space:normal; }
.tools { margin-top:var(--gap-xs); display:flex; flex-wrap:wrap; justify-content:space-between; }
.tools button { padding-inline:4px; font-size:12.5px; }
.tools button:disabled { opacity:1; color:var(--ink-2); }
</style>
