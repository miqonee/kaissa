<script setup lang="ts">
import { computed, ref, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { lessonCopy } from 'shared/figures';
import { useI18n } from '../stores/i18n';
import { pieceInfo } from './catalog';
import { board, knightIcon, solution } from './pocket';
import ShareCard from './ShareCard.vue';

const props = defineProps<{ team?: boolean }>();
const i18n = useI18n(),
  route = useRoute(),
  en = computed(() => i18n.locale === 'en');
const lesson = computed(() => lessonCopy(!!props.team, en.value));
const piece = computed(() => pieceInfo({ id: props.team ? 4 : 14, grade: 1 }, en.value));
const section = ref<HTMLElement | null>(null);
const hint = ref(false),
  choice = ref('');
const solved = computed(() => choice.value === (props.team ? 'w2' : solution));
const players = computed(() =>
  en.value ? ['White 1', 'Black 1', 'White 2', 'Black 2'] : ['Белые 1', 'Чёрные 1', 'Белые 2', 'Чёрные 2'],
);
function play(value: string) {
  if (solved.value) return;
  choice.value = value;
  hint.value = false;
}
const feedback = computed(() => {
  const t = (ru: string, eng: string) => (en.value ? eng : ru);
  if (solved.value) return lesson.value.answer;
  if (props.team)
    return choice.value
      ? t(
          'Сейчас очередь белых, а первый игрок уже сделал свой ход.',
          'White to move. The first player has already moved.',
        )
      : t(
          'Выбери игрока, который сделает третий ход за столом.',
          'Choose the player who moves third at the table.',
        );
  if (hint.value)
    return t(
      'Конь может атаковать h8 с двух полей. Какое из них не защищено пешкой h7?',
      'A knight can attack h8 from two squares. Which one is not guarded by the h7 pawn?',
    );
  if (!choice.value)
    return t(
      'Выбери пустое поле. Посмотри, какие клетки рядом с королём занимают чёрные фигуры.',
      'Choose an empty square. Look at the squares around the king occupied by black pieces.',
    );
  if (board.find((c) => c.square === choice.value)?.src)
    return t(
      'Это поле занято. Поставь коня на свободное поле.',
      'This square is occupied. Drop the knight on an empty square.',
    );
  if (choice.value === 'g6')
    return t(
      'Шах, но пешка с h7 может взять коня на g6. Найди другое поле.',
      'Check, but the h7 pawn can take the knight on g6. Try another square.',
    );
  return t(
    'С ' + choice.value + ' конь не атакует h8. Попробуй ещё раз.',
    'A knight on ' + choice.value + ' does not attack h8. Try again.',
  );
});
function reveal() {
  choice.value = solved.value ? '' : props.team ? 'w2' : solution;
  hint.value = false;
}
onMounted(() => {
  if (section.value && route.hash === '#' + section.value.id)
    requestAnimationFrame(() => section.value?.scrollIntoView());
});
</script>

<template>
  <section ref="section" :id="team ? 'team-turns' : 'pocket-mate'" class="lesson panel">
    <small>{{
      team
        ? en
          ? '2v2 · move order'
          : '2×2 · Очередь хода'
        : en
          ? 'Bughouse · mate in one'
          : 'Багхаус · Мат в один ход'
    }}</small>
    <h2>{{ lesson.title }}</h2>
    <p>{{ lesson.intro }}</p>
    <div class="columns">
      <div v-if="team" class="turns">
        <div v-for="(key, i) in ['w1', 'b1', 'w2', 'b2']" :key="key" class="turn">
          <span>{{ i + 1 }}</span>
          <span v-if="solved || i < 2">{{ players[i] }}</span
          ><span v-else>…</span>
          <strong>{{
            i < 2 || solved ? ['e4', 'e5', en ? 'Nf3' : 'Кf3', en ? 'Nc6' : 'Кc6'][i] : '?'
          }}</strong>
        </div>
        <div v-if="!solved" class="options">
          <button
            v-for="(key, i) in ['w1', 'b1', 'w2', 'b2']"
            :key="key"
            :aria-pressed="choice === key"
            @click="play(key)"
          >
            {{ players[i] }}
          </button>
        </div>
      </div>
      <div v-else class="chess">
        <div class="board" role="group" :aria-label="en ? 'Drop the knight' : 'Поставь коня'">
          <button
            v-for="(cell, i) in board"
            :key="cell.square"
            class="sq"
            :class="{
              dark: cell.dark,
              wrong: choice === cell.square && !solved,
              success: solved && cell.square === solution,
              mate: solved && cell.square === 'h8',
            }"
            :data-square="cell.square"
            :aria-label="cell.square + (cell.src ? (en ? ', occupied' : ', занято') : '')"
            @click="play(cell.square)"
          >
            <img v-if="cell.src" :src="cell.src" alt="" />
            <img v-else-if="solved && cell.square === solution" :src="knightIcon" alt="" />
            <span v-if="i >= 56">{{ cell.square[0] }}</span
            ><b v-if="i % 8 === 0">{{ cell.square[1] }}</b>
          </button>
        </div>
        <div class="pocket">
          <img :src="knightIcon" alt="" :class="{ used: solved }" />{{ en ? 'In pocket' : 'В кармане'
          }}<strong>{{ solved ? (en ? 'Empty' : 'Пусто') : en ? 'White knight' : 'Белый конь' }}</strong>
        </div>
      </div>
      <div class="side">
        <div aria-live="polite">
          <h3>
            {{
              team
                ? solved
                  ? en
                    ? 'White 2'
                    : 'Белые 2'
                  : en
                    ? 'Whose turn?'
                    : 'Чей ход?'
                : solved
                  ? en
                    ? 'N@f7, checkmate!'
                    : 'Конь на f7 — мат!'
                  : en
                    ? 'Where does the knight go?'
                    : 'Куда поставить коня?'
            }}
          </h3>
          <p class="feedback">{{ feedback }}</p>
        </div>
        <div class="tools">
          <button v-if="!team && !solved" class="small" @click="hint = true">
            {{ en ? 'Hint' : 'Подсказка' }}
          </button>
          <button class="ghost small" @click="reveal">
            {{ solved ? (en ? 'Try again' : 'Решить заново') : en ? 'Show solution' : 'Показать решение' }}
          </button>
        </div>
        <router-link class="reward" :to="i18n.localizedDestination('/achievements#piece-' + piece.id)">
          <img :src="piece.thumb" width="72" height="72" alt="" />
          <span
            ><small>{{ piece.rarity }}</small
            ><strong>{{ piece.name }} →</strong>
            {{
              team
                ? en
                  ? 'Finish five games with a human partner.'
                  : 'Заверши пять партий с напарником-человеком.'
                : en
                  ? 'Drop a piece to checkmate in a real match against people.'
                  : 'Поставь мат фигурой из кармана в партии против людей.'
            }}</span
          >
        </router-link>
        <p class="note">
          {{
            en
              ? 'Practice puzzles do not award pieces or rating points.'
              : 'За решение задачи рейтинг и награды не начисляются.'
          }}
        </p>
        <router-link
          class="button primary action"
          :to="i18n.localizedDestination('/?action=create&mode=' + (team ? 'team' : 'bughouse'))"
          >{{
            team
              ? en
                ? 'Create a 2v2 table'
                : 'Создать стол 2×2'
              : en
                ? 'Create a bughouse table'
                : 'Создать стол для багхауса'
          }}</router-link
        >
        <ShareCard v-if="!team" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.lesson {
  padding: clamp(14px, 3vw, 26px);
  scroll-margin-top: 88px;
}
.lesson h2,
.lesson h3 {
  margin: 6px 0 0;
  font: 700 clamp(25px, 3vw, 32px) / 1.14 var(--font-display);
  letter-spacing: -0.03em;
}
.lesson h3 {
  font-size: 23px;
}
.lesson p {
  color: var(--ink-2);
  font-size: 15px;
  line-height: 1.45;
  margin: 8px 0;
}
small {
  font: 500 11px/1.35 var(--font-mono);
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: var(--accent);
}
.columns {
  display: grid;
  grid-template-columns: 1.08fr 1fr;
  gap: clamp(18px, 3vw, 32px);
  align-items: center;
  margin-top: 18px;
}
.chess,
.turns {
  background: #15362c;
  color: #fff4db;
  padding: 10px 10px 0;
  border-radius: 12px;
}
.board {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  aspect-ratio: 1;
  border-radius: 5px;
  overflow: hidden;
}
.sq {
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: auto;
  position: relative;
  aspect-ratio: 1;
  border: none;
  border-radius: 0;
  padding: 0;
  background: #f1ddba;
  color: #52735b;
}
.sq.dark {
  background: #60846b;
  color: #f1ddba;
}
.sq:hover,
.sq.wrong {
  box-shadow: inset 0 0 0 3px #d48142;
}
.sq:focus-visible {
  outline-offset: -3px;
}
.sq img {
  width: 88%;
  height: 88%;
  pointer-events: none;
}
.sq b,
.sq span {
  position: absolute;
  font: 600 clamp(8px, 1vw, 11px) / 1 var(--font-ui);
}
.sq b {
  top: 2px;
  left: 2px;
}
.sq span {
  right: 2px;
  bottom: 2px;
}
.sq.success {
  background: #efbf60;
}
.sq.mate {
  background: #d46b45;
}
.pocket,
.tools,
.reward,
.turn {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pocket {
  font-size: 14px;
  padding-block: 8px;
}
.pocket strong {
  margin-left: auto;
}
.pocket img {
  width: 32px;
}
.pocket .used {
  opacity: 0.35;
}
.side {
  min-width: 0;
}
.tools {
  flex-wrap: wrap;
  margin: 8px 0 14px;
}
.feedback {
  min-height: 4.4em;
}
.reward {
  padding: 11px 9px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--surface-2);
  font-size: 13px;
  line-height: 1.4;
  color: var(--ink-2);
  text-decoration: none;
}
.reward:hover {
  border-color: var(--accent);
}
.reward strong {
  display: block;
  color: var(--ink);
  font: 700 19px/1.2 var(--font-display);
  margin: 3px 0;
}
.reward img {
  max-width: 27%;
  height: auto;
  object-fit: contain;
}
.lesson .note {
  font-size: 12px;
  margin: 12px 0;
}
.action {
  width: 100%;
  white-space: normal;
  text-align: center;
  padding: 9px;
  font-size: 14px;
}
.turns {
  padding: 14px 18px;
}
.turn {
  padding: 13px 0;
  gap: 16px;
  border-bottom: 1px solid #fff3;
}
.turn span:first-child {
  color: #e6c782;
  font: 14px var(--font-mono);
}
.turn strong {
  margin-left: auto;
}
.options {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 15px;
}
.options button {
  padding-inline: 6px;
  font-size: 14px;
}
.options button[aria-pressed='true'] {
  border-color: #d48142;
}
@media (max-width: 710px) {
  .columns {
    grid-template-columns: 1fr;
    max-width: 450px;
    margin-inline: auto;
  }
  .feedback {
    min-height: 0;
  }
  .turns {
    padding: 10px 12px;
  }
  .turn {
    padding: 8px 0;
  }
  .tools {
    gap: 4px;
  }
  .tools button {
    padding-inline: 8px;
  }
}
</style>
