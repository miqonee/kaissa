<script setup lang="ts">
import { computed } from 'vue';
import ShareCard from './ShareCard.vue';
import AppIcon from '../components/AppIcon.vue';
import FeedbackLink from '../components/FeedbackLink.vue';
import type { Piece } from './catalog';
import { labels } from './catalog';
import { useI18n } from '../stores/i18n';
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const Awards = computed(() => labels(en.value));
import type { PublicUser } from 'shared';
import type { Cabinet } from './cabinet';
const props = defineProps<{ user: PublicUser; record: Cabinet }>();
const emit = defineEmits<{ inspect: [piece?: Piece] }>();
const display = computed(() => props.record.display);
const joined = computed(() => {
  const at = new Date(props.user.createdAt);
  if (Number.isNaN(at.getTime())) return '';
  return at
    .toLocaleDateString(en.value ? 'en-US' : 'ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    })
    .replace(/\s+г\.$/, '');
});
const percent = computed(() =>
  props.record.games
    ? new Intl.NumberFormat(en.value ? 'en-US' : 'ru-RU', {
        style: 'percent',
        maximumFractionDigits: 1,
      }).format(props.record.wins / props.record.games)
    : '—',
);
const format = (n: number) => new Intl.NumberFormat(en.value ? 'en-US' : 'ru-RU').format(n);
const thumb = (a: Piece) => a.thumb;
const size = computed(() => display.value.length);
// Keep public exports independent of private move counts, progress and pending rewards.
const card = computed(() => ({
  username: props.user.username,
  games: props.record.games,
  wins: props.record.wins,
  earned: props.record.count,
  display: display.value.map(({ id, grade }) => ({ id, grade })),
}));
</script>
<template>
  <div class="my-overview" :class="{ started: size, visitor: !record.mine }">
    <header class="panel visiting">
      <div class="player-name">
        <div class="name-block">
          <h1 :class="{ long: user.username.length > 12, longest: user.username.length > 20 }">
            {{ user.username }}
          </h1>
          <p v-if="joined" class="joined">
            {{ en ? 'Member since' : 'В DuoChess с' }} <time :datetime="user.createdAt">{{ joined }}</time>
          </p>
        </div>
        <div class="player-actions">
          <ShareCard :profile="card" />
          <FeedbackLink
            v-if="record.mine"
            :player-id="user.id"
            class="profile-feedback"
            :aria-label="en ? 'Feedback' : 'Обратная связь'"
            :title="en ? 'Feedback' : 'Обратная связь'"
          />
        </div>
      </div>
      <dl
        v-if="size"
        class="overall"
        :aria-label="en ? 'Stats across all modes' : 'Статистика во всех режимах'"
      >
        <div>
          <dt>{{ en ? 'Games' : 'Всего партий' }}</dt>
          <dd>{{ format(record.games) }}</dd>
        </div>
        <div>
          <dt>{{ en ? 'Wins' : 'Победы' }}</dt>
          <dd>{{ format(record.wins) }}</dd>
        </div>
        <div v-if="record.mine">
          <dt>{{ en ? 'Moves on record' : 'Ходы в архиве' }}</dt>
          <dd>{{ record.moves ? format(record.moves) : '—' }}</dd>
        </div>
        <div v-else>
          <dt>{{ en ? 'Win rate' : 'Доля побед' }}</dt>
          <dd>{{ percent }}</dd>
        </div>
      </dl>
      <button v-if="record.mine && !size" class="first" @click="emit('inspect')">
        <span>{{ en ? 'My achievements' : 'Мои достижения' }}</span
        ><AppIcon name="chevron-right" />
      </button>
    </header>
    <section v-if="size" class="panel cabinet" aria-labelledby="case-name">
      <div class="cap">
        <h2 id="case-name">{{ en ? 'Showcase' : 'Витрина' }}</h2>
        <span class="count">{{ record.count }} {{ en ? 'of' : 'из' }} {{ record.total }}</span>
        <button class="all" @click="emit('inspect')">
          {{ en ? 'All achievements' : 'Все достижения' }} <AppIcon name="arrow-right" :size="16" />
        </button>
      </div>
      <svg class="art" viewBox="0 0 640 186" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <path id="flash" d="M0 -10 Q1 -1 8 0 Q1 1 0 10 Q-1 1 -8 0 Q-1 -1 0 -10" />
        </defs>
        <g fill="none" stroke="#ffe199" stroke-width=".8">
          <circle opacity=".23" cx="320" cy="170" r="127" />
          <circle opacity=".09" cx="320" cy="170" r="136" />
          <circle opacity=".09" cx="320" cy="170" r="224" />
          <path opacity=".095" d="M-50 11L320 170L690 11 M-50 85L320 170L690 85 M126 -60 L320 170L514 -60" />
        </g>
        <g fill="#f3d288">
          <use href="#flash" transform="translate(207 83) scale(.8)" />
          <use href="#flash" transform="translate(456 109) scale(.95)" />
          <use href="#flash" transform="translate(51 123) scale(.5)" opacity=".72" />
          <use href="#flash" transform="translate(392 46) scale(.54)" opacity=".65" />
          <use href="#flash" transform="translate(578 76) scale(.56)" opacity=".64" />
          <use href="#flash" transform="translate(252 124) scale(.51)" opacity=".6" />
          <g opacity=".55">
            <circle cx="180" cy="125" r="1.45" />
            <circle cx="230" cy="52" r="1.7" />
            <circle cx="448" cy="76" r="1.4" />
            <circle cx="97" cy="91" r="1.3" />
            <circle cx="603" cy="131" r="1.5" />
          </g>
        </g>
      </svg>
      <div class="pieces" :class="'n' + size">
        <button
          v-for="(a, i) in display"
          :key="a.id"
          class="figure"
          type="button"
          @click="emit('inspect', a)"
          :aria-label="a.name + ', ' + Awards.grades[a.grade]"
        >
          <span class="plinth"><img :src="thumb(a)" alt="" :class="{ prime: i === 1 && size === 3 }" /></span>
          <span class="title">{{ a.name }}</span>
          <span class="grade" :class="'g' + a.grade">
            <svg
              v-for="n in a.grade"
              :key="n"
              width="11"
              height="11"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M10 .5l2.8 6.1 6.7.8-5 4.7 1.4 6.5-5.9-3.3-5.9 3.3 1.4-6.5-5-4.7 6.7-.8z" />
            </svg>
            <span>{{ Awards.grades[a.grade] }}</span>
          </span>
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.my-overview {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--section-gap);
  min-width: 0;
}
.started {
  grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
}
.visiting {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  padding: 24px 28px;
}
.player-name {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  container-type: inline-size;
}
h1 {
  font-size: 38px;
  font-weight: 700;
  letter-spacing: -0.04em;
  overflow-wrap: anywhere;
  line-height: 1.04;
}
.player-actions {
  display: flex;
  align-items: center;
  margin-left: auto;
  gap: 3px;
  flex: none;
}
.player-actions .profile-feedback {
  position: relative;
  padding: 0;
  justify-content: center;
  width: 40px;
  min-height: 42px;
  color: var(--ink-2);
  font-size: 0;
  gap: 0;
  border-radius: var(--r-s);
}
.profile-feedback:hover {
  background: var(--surface-hover);
}
.profile-feedback :deep(svg) {
  height: 18px;
  width: 18px;
}
.profile-feedback :deep(strong) {
  position: absolute;
  top: 6px;
  right: 4px;
  font-size: 0;
  padding: 4px;
  background: var(--ok);
}
.visiting {
  position: relative;
  isolation: isolate;
}
.visiting::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: -1;
  background: repeating-conic-gradient(var(--accent) 0 25%, transparent 0 50%) top right / 62px 62px;
  opacity: 0.11;
  mask-image: radial-gradient(ellipse 66% 80% at right 0%, black 2%, transparent 89%);
}
.visitor .visiting::before {
  opacity: 0.17;
}
.name-block {
  min-width: 0;
}
.name-block h1 {
  font-size: 43px;
}
.joined {
  font-size: 14px;
  color: var(--ink-2);
  margin-top: 7px;
  line-height: 1.28;
  text-wrap: pretty;
}
.player-name .name-block h1.long {
  font-size: clamp(21px, 7cqi, 31px);
  text-wrap: balance;
}
.player-name .name-block h1.longest {
  font-size: clamp(18px, 5.3cqi, 24px);
}
.overall {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--line);
  margin: 23px 0 0;
  padding-top: 20px;
}
.overall div {
  display: flex;
  flex-direction: column-reverse;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
}
.overall div + div {
  padding-left: clamp(20px, 3vw, 44px);
  border-left: 1px solid var(--line);
}
dt {
  font-size: 14px;
  color: var(--ink-2);
}
dd {
  margin: 0;
  font: 600 29px/1.05 var(--font-display);
  font-variant-numeric: lining-nums tabular-nums;
  letter-spacing: -0.03em;
}
.first {
  border: 0;
  border-top: 1px solid var(--line);
  background: transparent;
  justify-content: flex-start;
  padding: 12px 0 0;
  margin-top: 12px;
  border-radius: 0;
}
.first svg {
  margin-left: auto;
}
.my-overview:not(.started) .visiting {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 26px;
  padding: 14px 20px;
}
.my-overview:not(.started) .player-name {
  flex: 1;
  position: static;
  padding: 0;
}
.my-overview:not(.started) h1 {
  font-size: 28px;
}
.my-overview:not(.started) .first {
  border: 1px solid var(--line);
  border-radius: 8px;
  min-height: 40px;
  padding: 0 12px;
  margin: 0;
  width: auto;
}
.cabinet {
  --floor: 74px;
  display: flex;
  flex-direction: column;
  isolation: isolate;
  position: relative;
  color: #fcf8ea;
  min-width: 0;
  border-color: #264e3e;
  background: radial-gradient(ellipse at 50% 32%, #306e51 0%, #184434 52%, #0d3027 98%);
}
.cabinet::before,
.cabinet::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
}
.cabinet::before {
  background: repeating-conic-gradient(#ffecb609 0 25%, transparent 0 50%) center/69px 69px;
  mask-image: linear-gradient(180deg, #000 5%, #0007 70%, transparent);
}
.cabinet::after {
  top: auto;
  height: var(--floor);
  background: linear-gradient(
    180deg,
    #b99a50 0,
    #e6d188 1px,
    #417858 2px,
    #184431 17%,
    #103329 36%,
    #0e3027 72%
  );
}
.art {
  position: absolute;
  bottom: var(--floor);
  left: 0;
  width: 100%;
  height: auto;
  max-height: 100%;
  z-index: -1;
  pointer-events: none;
}
.cap {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 9px 23px 0;
  z-index: 1;
}
.cap h2 {
  color: inherit;
  font-weight: 700;
  font-size: 24px;
  letter-spacing: -0.025em;
}
.count {
  color: #f9f3dc;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  border-radius: 16px;
  border: 1px solid #fff4bf54;
  padding: 2px 8px;
}
.cabinet button,
.cabinet button:hover {
  border: none;
  background: none;
  min-height: 0;
  padding: 0;
  white-space: normal;
  color: inherit;
}
.cabinet button:focus-visible {
  outline: 2px solid #ead091;
  outline-offset: -2px;
  box-shadow: none;
}
.cabinet button.all {
  min-height: 40px;
  color: #ffe4a3;
  margin-left: auto;
  font-size: 13px;
}
.cabinet button.all:hover {
  color: white;
}
.all svg {
  transition: transform 0.2s;
}
.all:hover svg {
  transform: translateX(3px);
}
.pieces {
  display: flex;
  flex: 1;
  align-items: stretch;
  justify-content: center;
  margin: 0 3%;
}
.cabinet button.figure {
  flex: 1 1 0;
  max-width: 39%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  min-width: 0;
  gap: 0;
  position: relative;
}
.n2 {
  margin-inline: 0;
  gap: 3%;
}
.plinth {
  height: 122px;
  position: relative;
  width: 100%;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
.plinth:before {
  content: '';
  position: absolute;
  background: radial-gradient(closest-side, #00110de6, transparent);
  width: 68%;
  height: 13%;
  bottom: 0;
}
.plinth img {
  height: 129px;
  width: auto;
  z-index: 1;
  pointer-events: none;
  filter: drop-shadow(0 4px 3px #081c194a);
  transition: transform 0.32s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.plinth .prime {
  height: 149px;
  position: relative;
  bottom: -1px;
}
.title {
  padding-inline: 3px;
  overflow-wrap: anywhere;
  font: 600 17px/1.08 var(--font-display);
  letter-spacing: -0.02em;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  text-wrap: balance;
  height: 34px;
  max-width: 99%;
}
.grade {
  display: flex;
  align-items: center;
  gap: 2px;
  font: 500 12px/1.16 var(--font-ui);
  height: 18px;
  margin: 0 0 11px;
}
.grade span {
  margin-left: 4px;
}
.g1 {
  color: #ffcca7;
}
.g2 {
  color: #d9e7fa;
}
.g3 {
  color: #ffde8a;
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .figure:hover .plinth img {
    transform: translateY(-4px) scale(1.035);
  }
}
@media (max-width: 1100px) {
  .visiting {
    padding: 20px;
  }
  .player-name {
    gap: 15px;
  }
  .name-block h1 {
    font-size: 38px;
  }
  .overall div + div {
    padding-left: 18px;
  }
  .cap {
    padding-inline: 18px;
  }
  .title {
    font-size: 15px;
  }
}
@media (max-width: 860px) {
  .started {
    grid-template-columns: minmax(0, 1fr);
  }
  .visiting {
    padding: 16px 21px;
    display: grid;
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
    align-items: center;
    gap: 16px;
  }
  .player-name {
    gap: 5px;
  }
  .name-block h1 {
    font-size: 31px;
  }
  .joined {
    font-size: 13px;
    margin-top: 3px;
  }
  .overall {
    border: 0;
    margin: 0;
    padding: 0;
  }
  .overall div {
    border-left: 1px solid var(--line);
    padding-left: 13px;
  }
  .overall div + div {
    padding-left: 13px;
  }
  .first {
    margin-top: 0;
    grid-column: 1/-1;
  }
}
@media (max-width: 640px) {
  .visiting {
    display: flex;
    align-items: stretch;
    padding: 13px 16px;
    gap: 12px;
  }
  .my-overview:not(.started) .visiting {
    flex-direction: column;
    align-items: stretch;
    padding: 13px 16px;
    gap: 12px;
  }
  .my-overview:not(.started) .first {
    width: 100%;
    padding: 0 0 0 2px;
    border: none;
    border-top: 1px solid var(--line);
    border-radius: 0;
    padding-top: 8px;
  }
  .player-name {
    padding: 0;
    gap: 10px;
  }
  .visiting::before {
    background-size: 46px 46px;
    mask-image: radial-gradient(ellipse 58% 90% at 100% 0%, #000, transparent 90%);
  }
  .overall {
    border-top: 1px solid var(--line);
    padding-top: 11px;
  }
  .overall div {
    border: 0;
    padding: 0;
    gap: 0;
  }
  .overall div + div {
    padding-left: clamp(12px, 4.8vw, 34px);
  }
  .joined {
    font-size: 12.5px;
  }
  dt {
    font-size: 12.5px;
  }
  dd {
    font-size: 23px;
  }
  .cabinet {
    --floor: 61px;
  }
  .art {
    aspect-ratio: 640 / 223.2;
  }
  .cap {
    padding: 3px 14px 0;
    gap: 7px;
  }
  .cap h2 {
    font-size: 20px;
  }
  .count {
    font-size: 11px;
    padding: 1px 6px;
  }
  .cabinet button.all {
    font-size: 12px;
    gap: 5px;
    min-height: 42px;
  }
  .pieces {
    margin-inline: 1.5%;
  }
  .plinth {
    height: clamp(91px, 25.5vw, 117px);
  }
  .plinth img {
    height: clamp(89px, 26vw, 117px);
  }
  .plinth .prime {
    height: clamp(99px, 28.5vw, 137px);
  }
  .title {
    font-size: clamp(13px, 3.65vw, 16px);
    height: 32px;
    line-height: 1.04;
  }
  .grade {
    height: 13px;
    margin: 3px 0 6px;
  }
  .grade span {
    display: none;
  }
}
@media (max-width: 359px) {
  .overall div + div {
    padding-left: 10px;
  }
  .title {
    font-size: 12.5px;
  }
  .cap {
    padding-inline: 10px;
  }
  .cabinet button.all {
    gap: 3px;
  }
}
</style>
