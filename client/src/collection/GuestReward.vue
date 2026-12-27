<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from '../components/AppIcon.vue';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { pieceInfo } from './catalog';
import { useCollection } from './store';

const props = defineProps<{
  place: 'lobby' | 'result' | 'claim';
  gameId?: number;
  saveGuestRating?: boolean;
}>();
const collection = useCollection(),
  auth = useAuthStore(),
  i18n = useI18n();
const router = useRouter();
const en = computed(() => i18n.locale === 'en');
const save = computed(() => ({
  name: 'login',
  query: { claim: '1', piece: '1', ...(en.value ? { lang: 'en' } : {}) },
}));
const pawn = computed(() => pieceInfo({ id: 1, grade: 1 }, en.value));
const eligible = computed(() => {
  const row = collection.preview;
  return (
    auth.user?.isGuest &&
    row &&
    row.userId === auth.user.id &&
    (props.place !== 'result' || row.gameId === props.gameId)
  );
});
const checked = ref(false);
watch(
  [() => auth.user?.id, () => auth.user?.isGuest, () => props.gameId],
  async (_, __, onCleanup) => {
    let stale = false;
    onCleanup(() => {
      stale = true;
    });
    checked.value = false;
    await collection.refreshGuest();
    if (!stale) checked.value = true;
  },
  { immediate: true },
);
function play() {
  void collection.playScene(
    [pawn.value],
    () => {
      if (eligible.value) void router.push(save.value);
    },
    'guest',
  );
}
</script>

<template>
  <div v-if="place === 'claim'" class="claim-summary ym-disable-clickmap" aria-live="polite">
    <div v-if="checked && eligible" class="keepsake claim">
      <img :src="pawn.thumb" :alt="pawn.name" width="48" height="48" />
      <p>
        {{
          en
            ? 'Registration keeps this pawn on your profile and your games in the archive.'
            : 'После регистрации пешка появится в профиле, а партии сохранятся в архиве.'
        }}
      </p>
    </div>
    <slot v-else />
  </div>
  <aside
    v-else-if="checked && eligible"
    class="keepsake ym-disable-clickmap"
    :class="place"
    :aria-label="pawn.name"
  >
    <img :src="pawn.thumb" alt="" width="50" height="50" />
    <div class="info">
      <h3>{{ pawn.name }}</h3>
      <p>
        {{
          place === 'result'
            ? en
              ? 'For your first game'
              : 'За первую партию'
            : en
              ? 'Temporary piece'
              : 'Временная фигурка'
        }}
      </p>
    </div>
    <button
      v-if="place === 'lobby'"
      type="button"
      class="ghost close"
      :aria-label="en ? 'Dismiss reminder' : 'Скрыть напоминание'"
      @click="collection.refreshGuest(true)"
    >
      <AppIcon name="close" />
    </button>
    <p v-if="place === 'result'" class="explanation">
      {{
        en
          ? 'Your pawn is temporary. Create an account to keep it and your games.'
          : 'Пешка временная. При регистрации она и ваши партии сохранятся в профиле.'
      }}
      <span v-if="saveGuestRating">{{
        en
          ? 'Your guest rating stays separate from your public Elo.'
          : 'Гостевой рейтинг сохранится отдельно от публичного Elo.'
      }}</span>
    </p>
    <div class="actions">
      <button class="ghost watch" type="button" aria-haspopup="dialog" @click="play">
        <AppIcon name="play" :size="13" />{{ en ? 'Watch award' : 'Награждение' }}
      </button>
      <router-link
        class="keep"
        :to="save"
        :title="en ? 'Register to keep this pawn and your games' : 'Регистрация с сохранением пешки и партий'"
      >
        {{
          place === 'result'
            ? en
              ? 'Create account'
              : 'Создать аккаунт'
            : en
              ? 'Keep on profile'
              : 'Сохранить в профиле'
        }}
        <AppIcon name="arrow-right" :size="14" />
      </router-link>
    </div>
  </aside>
  <slot v-else-if="checked" />
</template>

<style scoped>
.keepsake {
  display: grid;
  align-items: center;
  grid-template-columns: auto minmax(0, 1fr);
  column-gap: 12px;
  color: var(--ink);
  text-align: left;
}
img {
  object-fit: contain;
}
h3 {
  font: 700 20px/1.2 var(--font-display);
  letter-spacing: -0.02em;
  margin: 0;
}
p {
  margin: 0;
  color: var(--ink-2);
  font-size: 14px;
  line-height: 1.4;
}
.info p {
  font-size: 13px;
}
.lobby {
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: var(--r-m);
  background: var(--surface);
}
.result {
  margin-top: var(--gap-m);
  padding-top: var(--gap-m);
  border-top: 1px solid var(--line);
}
.explanation {
  grid-column: 1/-1;
  margin: 8px 0 2px;
}
.actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 22px;
}
.result .actions {
  grid-column: 1/-1;
}
.watch,
.keep {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0;
  min-height: 38px;
  font: 500 14px/1.2 var(--font-ui);
  border: 0;
  background: transparent;
  white-space: normal;
}
.watch {
  color: var(--ink-2);
}
.keep {
  color: var(--accent);
}
.watch:hover,
.keep:hover {
  background: transparent;
  color: var(--ink);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.close {
  grid-column: -2;
  grid-row: 1;
  min-width: 40px;
  padding: 0;
}
.claim-summary {
  display: grid;
  align-items: center;
  min-height: 80px;
  margin: 0 0 var(--gap-m);
  font-size: 14px;
}
.claim-summary :slotted(p) {
  margin: 0;
}
@media (max-width: 640px) {
  .lobby {
    grid-template-columns: auto minmax(0, 1fr) auto;
    padding: 8px 10px 2px;
    column-gap: 10px;
  }
  .lobby .actions {
    grid-column: 2/-1;
    gap: 0 15px;
  }
  .watch,
  .keep {
    font-size: 13px;
  }
}
@media (max-width: 389px) {
  .lobby .actions {
    grid-column: 1/-1;
    justify-content: space-between;
  }
  .claim-summary {
    min-height: 100px;
  }
}
</style>
