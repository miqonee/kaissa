<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from '../components/AppIcon.vue';
import { useAuthStore } from '../stores/auth';
import { useI18n } from '../stores/i18n';
import { useCollection } from './store';
import { pieceInfo, type Piece } from './catalog';

const props = defineProps<{
  place: 'header' | 'profile' | 'result';
  gameId?: number;
  analyticsPublic?: boolean;
  openPiece?: (a: Piece) => void;
}>();
const collection = useCollection(),
  auth = useAuthStore(),
  router = useRouter(),
  i18n = useI18n();
const ru = computed(() => i18n.locale === 'ru');
watch(
  () => props.gameId,
  (id) => {
    if (id && id > 0) void collection.refresh();
  },
  { immediate: true },
);
const unseen = computed(() =>
  (collection.mine?.pending ?? [])
    .filter((a) => props.place !== 'result' || a.gameId === props.gameId)
    .map((a) => pieceInfo(a, !ru.value)),
);
const caption = computed(() => {
  const n = unseen.value.length;
  if (n === 1)
    return unseen.value[0].grade > 1
      ? ru.value
        ? 'Новый уровень'
        : 'New level'
      : ru.value
        ? 'Новая фигурка'
        : 'New piece';
  const upgrades = unseen.value.some((a) => a.grade > 1);
  if (!ru.value) return n + (upgrades ? ' new awards' : ' new pieces');
  const form = new Intl.PluralRules('ru').select(n);
  if (upgrades) return n + (form === 'one' ? ' новая награда' : form === 'few' ? ' новые награды' : ' новых наград');
  return n + (form === 'one' ? ' новая фигурка' : form === 'few' ? ' новые фигурки' : ' новых фигурок');
});
// A piece may have several unseen levels. Only the preview combines them.
const previews = computed(() => [...new Map(unseen.value.map((a) => [a.id, a])).values()]);
const names = computed(() => previews.value.map((a) => '«' + a.name + '»'));
const summary = computed(() => caption.value + '. ' + names.value.join(', '));
function play() {
  collection.watchPrizes(
    unseen.value,
    props.openPiece ??
      ((piece) => {
        if (auth.user)
          void router.push(
            i18n.localizedDestination('/players/' + encodeURIComponent(auth.user.username) + '?piece=' + piece.id),
          );
      }),
    props.analyticsPublic === true ? props.gameId : undefined,
  );
}
</script>
<template>
  <div v-if="unseen.length" class="prize-holder ym-disable-clickmap" :class="'prize-' + place" role="status">
    <button
      class="new-prize"
      type="button"
      aria-haspopup="dialog"
      :aria-label="summary + (ru ? '. Смотреть награждение' : '. View award')"
      :title="summary"
      @click="play"
    >
      <span class="miniatures" :class="{ pair: previews.length > 1 }" aria-hidden="true">
        <img v-for="piece in previews.slice(0, 2)" :key="piece.id" :src="piece.thumb" alt="" />
      </span>
      <span class="prize-label">
        <b>{{ caption }}</b>
        <span v-if="place !== 'header'">{{
          names.length > 3 ? names.slice(0, 2).join(', ') + '…' : names.join(', ')
        }}</span>
      </span>
      <span v-if="place === 'header'" class="compact-label" aria-hidden="true">{{ unseen.length }}</span>
      <span v-if="place !== 'header'" class="prize-action">{{ ru ? 'Смотреть' : 'Watch' }}</span>
      <AppIcon name="chevron-right" :size="15" />
    </button>
  </div>
</template>
<style scoped>
.prize-holder {
  --tone: #815213;
  --edge: #dbbd815e;
  --shine: #f8eaca;
  --rest: #fff9ed;
  --description: #745e41;
}
html[data-theme='dark'] .prize-holder {
  --tone: #f7d598;
  --edge: #d8aa5d47;
  --shine: #473721;
  --rest: #2e281f;
  --description: #d6c6ab;
}
.prize-header {
  flex: none;
  margin-left: auto;
}
.new-prize {
  background: radial-gradient(ellipse 66% 215% at 2% 54%, var(--shine), transparent), var(--rest);
  border: 1px solid var(--edge);
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 7px;
  min-height: 0;
  color: var(--tone);
  font: 500 13px/1.26 var(--font-ui);
  cursor: pointer;
  border-radius: var(--r-s);
  padding: 0 10px 0 7px;
  text-align: left;
  width: 100%;
  transition:
    border-color 0.15s,
    background-color 0.15s;
}
.new-prize:hover {
  background: var(--shine);
  border-color: var(--tone);
  color: var(--tone);
}
.new-prize:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.prize-header .new-prize {
  height: var(--header-control-size);
}
.miniatures {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 30px;
}
.miniatures img {
  width: 37px;
  height: 37px;
  object-fit: contain;
  filter: drop-shadow(0 1px 2px #20110238);
}
.miniatures.pair {
  width: 48px;
}
.pair img:first-child {
  margin-right: -13px;
  transform: scale(0.88);
}
.prize-label {
  display: grid;
  gap: 2px;
  white-space: nowrap;
  min-width: 0;
}
.prize-label b {
  font-weight: 600;
}
.prize-label span {
  font-size: 12px;
  color: var(--description);
  font-weight: 400;
  white-space: normal;
}
.compact-label {
  display: none;
}
.prize-action {
  margin-left: auto;
  font-weight: 600;
}
.prize-result {
  margin-bottom: var(--gap-m);
}
.prize-result .new-prize,
.prize-profile .new-prize {
  border-radius: var(--r-m);
  padding: 8px 14px;
  min-height: 67px;
}
.prize-result .miniatures,
.prize-profile .miniatures {
  width: 48px;
}
.prize-result .pair,
.prize-profile .pair {
  width: 72px;
}
.prize-result img,
.prize-profile img {
  width: 55px;
  height: 55px;
}
.prize-result .pair img:first-child,
.prize-profile .pair img:first-child {
  margin-right: -21px;
}
.prize-result b,
.prize-profile b {
  font-size: 15px;
}
.prize-profile {
  max-width: 100%;
}
@media (max-width: 555px) {
  .prize-header .new-prize {
    gap: 4px;
    padding: 0 6px;
    font-size: 12.5px;
  }
  .prize-header svg {
    display: none;
  }
  .prize-header .pair {
    width: 42px;
  }
  .prize-header .pair img {
    width: 34px;
    height: 34px;
  }
  .prize-label span {
    font-size: 11.5px;
  }
  .prize-action {
    display: none;
  }
  .new-prize svg {
    margin-left: auto;
    flex: none;
  }
  .prize-result .new-prize,
  .prize-profile .new-prize {
    padding: 8px 10px;
  }
  .prize-result .pair,
  .prize-profile .pair {
    width: 56px;
  }
  .prize-result img,
  .prize-profile img {
    width: 45px;
    height: 45px;
  }
}
@media (max-width: 347px) {
  .prize-header .pair img:first-child {
    display: none;
  }
  .prize-header .pair {
    width: 26px;
  }
  .prize-header .new-prize {
    font-size: 12px;
    padding: 0 4px;
    gap: 3px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .new-prize {
    transition: none;
  }
}
@media (max-width: 415px), (min-width: 556px) and (max-width: 1180px) {
  .prize-header .prize-label,
  .prize-header svg {
    display: none;
  }
  .prize-header .new-prize {
    position: relative;
    min-width: 44px;
    padding-inline: 6px;
  }
  .prize-header .compact-label {
    position: absolute;
    right: 2px;
    bottom: 2px;
    display: grid;
    place-items: center;
    border-radius: var(--r-pill);
    min-width: 17px;
    height: 17px;
    padding-inline: 3px;
    background: var(--tone);
    color: var(--rest);
    font-weight: 600;
    font-size: 11px;
  }
}
</style>
