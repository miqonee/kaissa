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
const pasting = ref(false);
const pasteError = ref('');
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
  pasteError.value = error.value = '';
}

function usePastedCode(text: string) {
  const compact = text.replace(/[\s-]/g, '');
  const matches = /^\d{6}$/.test(compact) ? [compact] : text.match(/\b\d{6}\b/g);
  error.value = '';
  if (matches?.length !== 1) {
    pasteError.value = en.value ? 'Copy just the six-digit code.' : 'Скопируйте только шестизначный код.';
    codeInput.value?.select();
    return;
  }
  code.value = matches[0];
  pasteError.value = '';
}

// Read the full paste before maxlength truncates a formatted code or a copied email.
function pasteCode(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text/plain');
  if (!text || /^\d{1,5}$/.test(text)) return;
  event.preventDefault();
  usePastedCode(text);
}

async function pasteFromClipboard() {
  if (busy.value || pasting.value) return;
  const previous = code.value;
  pasting.value = true;
  try {
    const text = await navigator.clipboard.readText();
    // Permission prompts can outlive the form or a manual edit.
    if (codeInput.value && code.value === previous && !busy.value) usePastedCode(text);
  } catch {
    if (!codeInput.value || code.value !== previous || busy.value) return;
    pasteError.value = en.value
      ? 'Use Paste in the field’s menu or press Ctrl+V (⌘V on Mac).'
      : 'Выберите «Вставить» в меню поля или нажмите Ctrl+V (⌘V на Mac).';
    codeInput.value.focus();
    codeInput.value.select();
  } finally { pasting.value = false; }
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
    pasteError.value = '';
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
  <form class="code-form" method="post" @submit.prevent="submit">
    <p role="status" class="destination">
      {{ recovery
        ? (en ? 'If this address is verified, we’ll send a code to' : 'Если почта подтверждена, код придёт на')
        : (en ? 'We sent a code to' : 'Отправили код на') }} <strong>{{ email }}</strong>.
      {{ en ? `It expires in ${EMAIL_CODE_MINUTES} minutes.` : `Код действует ${EMAIL_CODE_MINUTES} минут.` }}
      <span v-if="resent">{{ en ? 'Use the most recent email.' : 'Используйте код из последнего письма.' }}</span>
    </p>
    <div class="form-row">
      <label class="field-label" for="email-code">{{ en ? 'Code from the email' : 'Код из письма' }}</label>
      <div class="code-entry">
        <input id="email-code" ref="codeInput" :value="code" name="otp" type="text" inputmode="numeric" autocomplete="one-time-code"
          pattern="[0-9]{6}" maxlength="6" placeholder="••••••" required :aria-describedby="pasteError ? 'paste-help' : undefined"
          @input="enterCode" @paste="pasteCode" />
        <button class="paste-code" type="button" :disabled="busy || pasting" @click="pasteFromClipboard">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
            <rect x="8" y="2" width="8" height="5" rx="1.5" />
            <path d="M8 4.5H6a2 2 0 0 0-2 2V20a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6.5a2 2 0 0 0-2-2h-2M8 12h8m-8 5h6" />
          </svg>
          {{ en ? 'Paste' : 'Вставить' }}
        </button>
      </div>
      <p v-if="pasteError" id="paste-help" role="alert" class="paste-help">{{ pasteError }}</p>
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
.code-entry { display:flex; flex-wrap:wrap; gap:var(--gap-xs); }
#email-code { min-width:0; min-height:var(--control-size); flex:1 1 144px; font:600 24px/1.35 var(--font-mono); text-align:center; letter-spacing:.22em; padding-inline:.4em .18em; }
.paste-code { flex:auto; padding-inline:10px; white-space:nowrap; }
.paste-help { margin:var(--gap-xs) 0 0; font-size:13px; color:var(--ink-2); }
input { font-size:16px; }
button { min-height:var(--control-size); white-space:normal; }
.tools { margin-top:var(--gap-xs); display:flex; flex-wrap:wrap; justify-content:space-between; }
.tools button { padding-inline:4px; font-size:12.5px; }
.tools button:disabled { opacity:1; color:var(--ink-2); }
</style>
