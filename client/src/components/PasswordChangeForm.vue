<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { accountApi } from '../api/rest';
import { useI18n } from '../stores/i18n';
import { emailError } from '../utils/emailError';

const props = defineProps<{ playerId: number }>();
const emit = defineEmits<{ changed: []; cancel: [] }>();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const current = ref('');
const password = ref('');
const repeat = ref('');
const busy = ref(false);
const error = ref('');
const first = ref<HTMLInputElement>();
onMounted(() => first.value?.focus());

async function submit() {
  if (busy.value) return;
  if (password.value !== repeat.value) {
    error.value = en.value ? 'The passwords do not match.' : 'Пароли не совпадают.';
    return;
  }
  if (password.value.length < 8 || new TextEncoder().encode(password.value).length > 72) {
    error.value = en.value ? 'Use at least 8 characters and no more than 72 bytes.' : 'Пароль от 8 символов до 72 байт.';
    return;
  }
  if (password.value === current.value) {
    error.value = en.value ? 'Choose a password different from your current one.' : 'Новый пароль должен отличаться от текущего.';
    return;
  }
  error.value = '';
  busy.value = true;
  try {
    await accountApi(props.playerId).post('/api/auth/password/change', {
      currentPassword: current.value, newPassword: password.value, locale: i18n.locale,
    });
    password.value = repeat.value = '';
    emit('changed');
  } catch (e) {
    error.value = emailError(e, en.value);
  } finally {
    current.value = '';
    busy.value = false;
  }
}
</script>

<template>
  <form class="password-form" aria-labelledby="password-title" @submit.prevent="submit" @input="error = ''">
    <h3 id="password-title">{{ en ? 'Change password' : 'Смена пароля' }}</h3>
    <p class="note">{{ en ? 'You’ll stay signed in here. Other devices will be signed out.' : 'Вы останетесь в аккаунте. На других устройствах нужно будет войти заново.' }}</p>
    <div class="form-row">
      <label class="field-label" for="current-password">{{ en ? 'Current password' : 'Текущий пароль' }}</label>
      <input id="current-password" ref="first" v-model="current" type="password" autocomplete="current-password" required :disabled="busy" />
    </div>
    <div class="form-row">
      <label class="field-label" for="new-password">{{ en ? 'New password (at least 8 characters)' : 'Новый пароль (от 8 символов)' }}</label>
      <input id="new-password" v-model="password" type="password" autocomplete="new-password" minlength="8" required :disabled="busy" />
    </div>
    <div class="form-row">
      <label class="field-label" for="repeat-password">{{ en ? 'Repeat new password' : 'Повторите новый пароль' }}</label>
      <input id="repeat-password" v-model="repeat" type="password" autocomplete="new-password" minlength="8" required :disabled="busy" />
    </div>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
    <button class="block primary" type="submit" :disabled="busy">
      {{ busy ? (en ? 'Saving…' : 'Сохраняем…') : (en ? 'Save password' : 'Сохранить пароль') }}
    </button>
    <button class="block ghost" type="button" :disabled="busy" @click="emit('cancel')">{{ en ? 'Cancel' : 'Отмена' }}</button>
  </form>
</template>

<style scoped>
.password-form { max-width:440px; margin:auto; }
.note { font-size:14px; color:var(--ink-2); margin:var(--gap-xs) 0 var(--gap-m); }
input { font-size:16px; }
button { min-height:var(--control-size); }
.ghost { margin-top:var(--gap-xs); }
</style>
