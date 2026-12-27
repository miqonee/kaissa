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
  <aside v-if="checked && eligible" class="keepsake ym-disable-clickmap" :class="place" :aria-label="pawn.name">
    <img :src="pawn.thumb" alt="" width="76" height="76" />
    <div class="info">
      <small>{{ en ? 'Temporary piece' : 'Временная фигурка' }}</small>
      <h3>{{ pawn.name }}</h3>
      <button
        v-if="place !== 'claim'"
        class="ghost small watch"
        type="button"
        aria-haspopup="dialog"
        @click="play"
      >
        <AppIcon name="play" :size="13" />{{ en ? 'Watch ceremony' : 'Награждение' }}
      </button>
    </div>
    <p v-if="place !== 'lobby'">
      {{
        en
          ? 'Register to keep this pawn on your profile and save your games.'
          : 'После регистрации пешка появится в профиле, а партии сохранятся в архиве.'
      }}
      <span v-if="saveGuestRating">{{
        en
          ? 'Your guest rating stays separate from your public Elo.'
          : 'Гостевой рейтинг сохранится отдельно от публичного Elo.'
      }}</span>
    </p>
    <router-link v-if="place !== 'claim'" class="button small keep" :to="save">
      {{ en ? 'Keep pawn and games' : 'Сохранить пешку и партии' }}
    </router-link>
    <button
      v-if="place === 'lobby'"
      type="button"
      class="ghost close"
      :aria-label="en ? 'Dismiss reminder' : 'Скрыть напоминание'"
      @click="collection.refreshGuest(true)"
    >
      <AppIcon name="close" />
    </button>
  </aside>
  <slot v-else-if="checked" />
</template>

<style scoped>
.keepsake {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  column-gap: 14px;
  align-items: center;
  background: linear-gradient(115deg, var(--accent-soft), var(--surface) 85%);
  border: 1px solid color-mix(in srgb, var(--accent) 50%, var(--line));
  border-radius: var(--r-m);
  padding: 12px 16px;
  margin: var(--gap-m) 0;
  color: var(--ink);
  text-align: left;
}
img {
  object-fit: contain;
  filter: drop-shadow(0 5px 5px #36230020);
}
small {
  font: 500 11px/1.35 var(--font-mono);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--accent);
}
h3 {
  font: 700 23px/1.17 var(--font-display);
  letter-spacing: -0.03em;
  margin: 3px 0 0;
}
p {
  grid-column: 1/-1;
  color: var(--ink-2);
  font-size: 14px;
  line-height: 1.45;
  margin: 8px 0 13px;
}
.watch {
  padding: 2px 0;
  min-height: 31px;
  color: var(--accent);
  border: none;
  gap: 6px;
}
.keep {
  grid-column: 1/-1;
  min-height: 38px;
  color: var(--ink);
  border-color: var(--accent);
  background: var(--surface);
}
.keep:hover {
  background: var(--accent-soft);
}
.lobby {
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  padding: 10px 16px;
}
.lobby .keep {
  grid-column: auto;
}
.claim p {
  margin-bottom: 0;
}
.lobby img,
.claim img {
  height: 64px;
  width: 64px;
}
.close {
  padding: 6px;
  min-width: 36px;
}
@media (min-width: 761px) {
  .lobby .info {
    display: grid;
    grid-template-columns: max-content auto;
    gap: 0 20px;
    align-items: center;
  }
  .lobby .watch {
    grid-row: 1/3;
    grid-column: 2;
    justify-self: start;
  }
}
@media (max-width: 600px) {
  .keepsake {
    padding: 11px;
    gap: 0 10px;
  }
  .lobby {
    grid-template-columns: 52px minmax(0, 1fr) 32px;
  }
  .lobby img {
    height: 52px;
    width: 52px;
  }
  .lobby .keep {
    grid-column: 1/-1;
    margin-top: 8px;
  }
  .close {
    grid-column: 3;
    grid-row: 1;
    align-self: start;
  }
  h3 {
    font-size: 21px;
  }
  small {
    font-size: 10px;
  }
}
</style>
