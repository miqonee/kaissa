<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { isFreeForAll, modeLabel, supportsShuffledStart, supportsTeamAssist, teamAssistEnabled, type GameMode, type TeamMode, type TimeControl, type StartLayout } from 'shared';
import { useI18n } from '../stores/i18n';
import { useDialog } from '../composables/useDialog';
import AppIcon from './AppIcon.vue';
import AssistSwitch from './AssistSwitch.vue';
import ModePicker from './ModePicker.vue';

const i18n = useI18n();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'create', payload: { name: string; mode: GameMode; timeControl: TimeControl; private: boolean; teamMode: TeamMode; startLayout?: StartLayout; assist?: boolean }): void;
}>();

const props = defineProps<{
  initialMode?: GameMode;
  initialLayout?: StartLayout;
  busy?: boolean;
  error?: string;
}>();

const dialog = ref<HTMLElement | null>(null);
useDialog(dialog, () => { if (!props.busy) emit('close'); });

const assist = ref(teamAssistEnabled(props.initialMode ?? 'bughouse'));
const selectedMode = ref<GameMode>(props.initialMode ?? 'bughouse');
const shuffled = ref(props.initialLayout === 'shuffled' && supportsShuffledStart(selectedMode.value));
watch(selectedMode, mode => { assist.value = teamAssistEnabled(mode); if (!supportsShuffledStart(mode)) shuffled.value = false; });
const lobbyName = ref('');
const isPrivate = ref(false);
const selectedTeamMode = ref<TeamMode>('auto');
const tcPresets = computed<{ label: string; tc: TimeControl }[]>(() => [
  { label: '3+0', tc: { kind: 'clock', baseMin: 3, incSec: 0 } },
  { label: i18n.t.createModal.tc3plus2, tc: { kind: 'clock', baseMin: 3, incSec: 2 } },
  { label: i18n.t.createModal.tc5plus0, tc: { kind: 'clock', baseMin: 5, incSec: 0 } },
  { label: i18n.t.createModal.tc5plus3, tc: { kind: 'clock', baseMin: 5, incSec: 3 } },
  { label: i18n.t.createModal.tc10plus5, tc: { kind: 'clock', baseMin: 10, incSec: 5 } },
  { label: i18n.t.createModal.tcNoClock, tc: { kind: 'none', baseMin: 0, incSec: 0 } },
]);
const modeTc = ref<Record<GameMode, number>>({ team: 0, 'duo-clash': 0, bughouse: 5, crazyhouse: 5, 'crazyhouse-team': 5, 'four-player': 5, 'three-player': 5, double: 5 });
const availableTcPresets = computed(() =>
  tcPresets.value,
  // All time controls allowed in all modes
  // end availableTcPresets
);
const selectedTcIdx = computed({
  get: () => {
    const idx = modeTc.value[selectedMode.value] ?? 0;
    return idx >= availableTcPresets.value.length ? 3 : idx;
  },
  set: (value) => {
    modeTc.value[selectedMode.value] = value;
  },
});

function submit() {
  if (props.busy) return;
  const tc = tcPresets.value[selectedTcIdx.value].tc;
  const defaultName = modeLabel(selectedMode.value, i18n.locale);
  const name = lobbyName.value.trim() || defaultName;
  emit('create', {
    name,
    mode: selectedMode.value,
    ...(supportsTeamAssist(selectedMode.value) ? { assist: assist.value } : {}),
    timeControl: tc,
    private: isPrivate.value,
    teamMode: selectedTeamMode.value,
    ...(shuffled.value && supportsShuffledStart(selectedMode.value) ? { startLayout: 'shuffled' as const } : {}),
  });
}
</script>

<template>
  <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="create-modal-title" @click.self="!busy && emit('close')">
    <div ref="dialog" class="modal create-modal" tabindex="-1">
      <header class="modal-head">
        <h2 id="create-modal-title">{{ i18n.t.createModal.title }}</h2>
        <button class="modal-close" :disabled="busy" @click="emit('close')" :aria-label="i18n.t.createModal.cancelBtn">
          <AppIcon name="close" :size="18" />
        </button>
      </header>

      <div class="modal-body">
        <!-- Название -->
        <div class="form-row">
          <label class="field-label" for="lobby-name">{{ i18n.t.createModal.nameLabel }}</label>
          <input
            id="lobby-name"
            v-model="lobbyName"
            :placeholder="i18n.t.createModal.namePlaceholder"
            maxlength="40"
          />
        </div>

        <!-- Выбор режима с подробными правилами -->
        <div class="form-row">
          <label class="field-label">{{ i18n.t.createModal.modeLabel }}</label>
          <ModePicker v-model="selectedMode" :disabled="busy" />
          <AssistSwitch v-if="supportsTeamAssist(selectedMode)" v-model="assist" :disabled="busy" />
        </div>

        <p v-if="shuffled" class="dim setup-preset">{{ i18n.locale === 'en'
          ? 'Shuffled setup selected from the link. You can change it at the table.'
          : 'По ссылке выбрана случайная расстановка. Изменить её можно за столом.' }}</p>

        <!-- Контроль времени -->
        <div class="form-row">
          <label class="field-label">{{ i18n.t.createModal.timeControlLabel }}</label>
          <div class="tc-grid">
            <button
              v-for="(p, i) in availableTcPresets"
              :key="p.label"
              type="button"
              class="tc-btn"
              :class="{ active: selectedTcIdx === i }"
              :aria-pressed="selectedTcIdx === i"
              @click="selectedTcIdx = i"
            >
              {{ p.label }}
            </button>
          </div>
        </div>

        <!-- Режим распределения команд -->
        <div v-if="!isFreeForAll(selectedMode)" class="form-row">
          <label class="field-label">{{ i18n.t.createModal.teamBalanceLabel }}</label>
          <div class="tc-grid team-grid">
            <button
              type="button"
              class="tc-btn"
              :class="{ active: selectedTeamMode === 'auto' }"
              @click="selectedTeamMode = 'auto'"
            >
              {{ i18n.t.createModal.teamBalanceAuto }}
            </button>
            <button
              type="button"
              class="tc-btn"
              :class="{ active: selectedTeamMode === 'random' }"
              @click="selectedTeamMode = 'random'"
            >
              {{ i18n.t.createModal.teamBalanceRandom }}
            </button>
            <button
              type="button"
              class="tc-btn"
              :class="{ active: selectedTeamMode === 'manual' }"
              @click="selectedTeamMode = 'manual'"
            >
              {{ i18n.t.createModal.teamBalanceManual }}
            </button>
          </div>
        </div>

        <!-- Приватность -->
        <div class="form-row private-row">
          <label class="checkbox-label">
            <input type="checkbox" v-model="isPrivate" />
            <span>
              <strong>{{ i18n.t.createModal.privateTable }}</strong>
              <small class="dim">{{ i18n.t.createModal.privateTableHint }}</small>
            </span>
          </label>
        </div>

        <p v-if="error" class="error-text">{{ error }}</p>
      </div>

      <footer class="modal-foot">
        <button type="button" :disabled="busy" @click="emit('close')">{{ i18n.t.createModal.cancelBtn }}</button>
        <button
          type="button"
          class="primary"
          :disabled="busy"
          @click="submit"
        >
          <AppIcon name="plus" :size="15" />
          {{ busy ? i18n.t.createModal.creatingBtn : i18n.t.createModal.createBtn }}
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.create-modal {
  max-width: 760px;
  max-height: 92dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.modal-body {
  overflow-y: auto;
  min-height: 0;
  padding-block: var(--gap-m);
}

.setup-preset { margin: 0 0 var(--gap-m); font-size: 12px; }

.tc-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: var(--gap-xs);
}

.team-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }

.tc-btn {
  min-height: var(--control-size);
  padding: var(--gap-xxs) var(--gap-xs);
  background: var(--surface-inset);
  color: var(--ink-2);
  white-space: normal;
}

@media (max-width: 740px) {
  .tc-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

@media (max-width: 380px) {
  .tc-grid:not(.team-grid) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tc-btn { padding-inline: var(--gap-xxs); font-size: 12px; }
  .modal-foot > button { flex: 1 0 auto; padding-inline: var(--gap-xs); }
}

.tc-btn:hover {
  border-color: var(--accent-2);
  color: var(--ink);
}

.tc-btn.active {
  border-color: var(--accent-2);
  background: color-mix(in srgb, var(--accent-2) 16%, var(--surface-2));
  color: var(--ink);
  font-weight: 600;
}

.private-row {
  padding-top: var(--gap-m);
  border-top: 1px solid var(--line);
}

.checkbox-label {
  display: flex;
  gap: var(--gap-xs);
  align-items: flex-start;
  cursor: pointer;
  font-size: 13px;
}

.checkbox-label input {
  width: 16px;
  height: 16px;
  flex: none;
  margin: 2px 0 0;
  accent-color: var(--accent);
  cursor: pointer;
}

.checkbox-label strong {
  display: block;
  color: var(--ink);
  margin-bottom: 2px;
}

.checkbox-label small {
  display: block;
  font-size: 12px;
  line-height: 1.5;
}
</style>
