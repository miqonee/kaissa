<script setup lang="ts">
import { computed, ref } from "vue";
import { isFreeForAll, isMultiplayer, modeLabel, timeControlLabel, type GameSummary, type MultiColor } from "shared";
import { useI18n } from "../stores/i18n";
import { matchOutcome, ratingLabel, endReason, participantName, resultPlayerName } from "../utils/match";
import { openLichessAnalysis } from "../api/lichess";
const analyzing = ref(false);
async function analyze() { analyzing.value = true; try { await openLichessAnalysis(props.game.id); } finally { analyzing.value = false; } }
const props = defineProps<{
  game: GameSummary;
  viewerId?: number;
  compact?: boolean;
}>();
const emit = defineEmits<{ (e: "replay", id: number): void }>();
const i18n = useI18n();
const en = computed(() => i18n.locale === "en");
const myTeam = computed(
  () => props.game.participants.find((p) => p.userId === props.viewerId)?.team,
);
function colorName(color?: MultiColor | null): string {
  if (!color) return '';
  return (en.value ? { yellow: 'Yellow', red: 'Red', green: 'Green', blue: 'Blue' } : { yellow: 'Жёлтые', red: 'Красные', green: 'Зелёные', blue: 'Синие' })[color] ?? '';
}
const displayName = (player: GameSummary['participants'][number]) =>
  props.compact ? resultPlayerName(player, props.game.participants, en.value) : participantName(player, en.value);
const duelResult = computed(() => props.compact && props.game.mode === 'crazyhouse' &&
  props.game.status === 'finished' && props.game.participants.length === 2);
const isMulti = computed(() => isFreeForAll(props.game.mode));
const hasGuestRating = computed(() => props.game.status === 'finished'
  && props.game.participants.some(p => p.guestRatingBefore != null && p.guestRatingAfter != null));
const sortedMultiParticipants = computed(() =>
  [...props.game.participants].sort((a, b) => (a.place ?? 99) - (b.place ?? 99)),
);
const teams = computed(() => [myTeam.value ?? 1, myTeam.value === 2 ? 1 : 2]);
const date = computed(() =>
  new Date(props.game.startedAt).toLocaleString(en.value ? "en-US" : "ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }),
);
</script>
<template>
  <article
    class="match-card"
    :class="{ compact, duel: duelResult }"
    :aria-label="`${en ? 'Game' : 'Партия'} #${game.id}`"
  >
    <header>
      <div class="badges">
        <span class="badge">{{ modeLabel(game.mode, i18n.locale) }}</span
        ><span class="badge">{{
          game.timeControl.kind === "none"
            ? en
              ? "No clock"
              : "Без часов"
            : timeControlLabel(game.timeControl)
        }}</span
        ><span class="badge" :class="{ on: game.ratingKind === 'rated' }">{{
          hasGuestRating ? (en ? "Preliminary guest Elo" : "Гостевой Elo · предварительный") : ratingLabel(game, i18n.locale)
        }}</span>
      </div>
      <small class="dim">#{{ game.id }} · {{ date }}</small>
    </header>
    <div v-if="isMulti" class="teams multi-standings">
      <section
        v-for="p in sortedMultiParticipants"
        :key="p.userId"
        :class="{ yours: p.userId === viewerId }"
      >
        <div class="player">
          <div class="player-identity">
            <strong v-if="p.place" class="mono">#{{ p.place }}</strong>
            <span v-if="p.isArchived" class="dim">{{ displayName(p) }}</span>
            <router-link v-else :to="`/players/${encodeURIComponent(p.username)}`" :title="displayName(p) !== p.username ? p.username : undefined">
              {{ displayName(p) }}
            </router-link>
            <span v-if="p.userId === viewerId" class="badge">{{ en ? "You" : "Вы" }}</span>
            <span v-if="p.isBot || (p.isGuest && !p.isArchived && displayName(p) === p.username)" class="badge">{{ p.isBot ? (en ? "Bot" : "Бот") : (en ? "Guest" : "Гость") }}</span>
            <span v-if="p.score != null" class="badge mono">{{ p.score }} {{ en ? "pts" : "очк." }}</span>
          </div>
          <div class="player-rating mono" v-if="hasGuestRating && p.guestRatingBefore != null && p.guestRatingAfter != null">
            {{ p.guestRatingBefore }} → {{ p.guestRatingAfter }}
            <strong :class="{ positive: p.guestRatingAfter > p.guestRatingBefore, negative: p.guestRatingAfter < p.guestRatingBefore }">
              ({{ p.guestRatingAfter > p.guestRatingBefore ? "+" : "" }}{{ p.guestRatingAfter - p.guestRatingBefore }})
            </strong>
          </div>
          <div class="player-rating mono" v-else-if="!p.isBot && !p.isGuest">
            <template
              v-if="
                game.status === 'finished' &&
                p.ratingAfter != null &&
                (game.ratingKind === 'rated' || !game.ratingKind)
              "
            >{{ p.ratingBefore }} → {{ p.ratingAfter }}
              <strong
                :class="{
                  positive: p.ratingAfter > p.ratingBefore,
                  negative: p.ratingAfter < p.ratingBefore,
                }"
              >({{ p.ratingAfter > p.ratingBefore ? "+" : "" }}{{ p.ratingAfter - p.ratingBefore }})</strong>
            </template>
            <template v-else>{{ p.ratingBefore }}</template>
          </div>
        </div>
      </section>
    </div>
    <div v-else class="teams">
      <section
        v-for="team in teams"
        :key="team"
        :class="{ yours: team === myTeam }"
      >
        <h3 v-if="!duelResult">
          {{
            myTeam
              ? team === myTeam
                ? en
                  ? "Your team"
                  : "Ваша команда"
                : en
                  ? "Opponents"
                  : "Соперники"
              : en
                ? `Team ${team}`
                : `Команда ${team}`
          }}
        </h3>
        <div
          v-for="p in game.participants.filter((p) => p.team === team)"
          :key="p.userId"
          class="player"
        >
          <div class="player-identity">
            <span v-if="p.isArchived" class="dim">{{ displayName(p) }}</span>
            <router-link v-else :to="`/players/${encodeURIComponent(p.username)}`" :title="displayName(p) !== p.username ? p.username : undefined">{{
              displayName(p)
            }}</router-link
            ><span v-if="p.userId === viewerId" class="badge">{{
              en ? "You" : "Вы"
            }}</span
            ><span v-if="p.isBot || (p.isGuest && !p.isArchived && displayName(p) === p.username)" class="badge">{{
              p.isBot
                ? en
                  ? "Bot"
                  : "Бот"
                : en
                  ? "Guest at start"
                  : "Гость при старте"
            }}</span>
            <small class="dim"
              >{{
                game.mode === "bughouse"
                  ? `${en ? "Board" : "Доска"} ${p.boardIndex + 1} · `
                  : ""
              }}{{
                game.mode === "double" ? colorName(p.multiColor) : p.color === "w"
                  ? en
                    ? "White"
                    : "Белые"
                  : en
                    ? "Black"
                    : "Чёрные"
              }}</small
            >
          </div>
          <div class="player-rating mono" v-if="!p.isBot && !p.isGuest">
            <template
              v-if="
                game.status === 'finished' &&
                p.ratingAfter != null &&
                (game.ratingKind === 'rated' || !game.ratingKind)
              "
              >{{ p.ratingBefore }} → {{ p.ratingAfter }}
              <strong
                :class="{
                  positive: p.ratingAfter > p.ratingBefore,
                  negative: p.ratingAfter < p.ratingBefore,
                }"
                >({{ p.ratingAfter > p.ratingBefore ? "+" : ""
                }}{{ p.ratingAfter - p.ratingBefore }})</strong
              ></template
            >
            <template v-else
              >{{ p.ratingBefore }}
              <small class="dim">{{
                en ? "before game" : "до партии"
              }}</small></template
            >
          </div>
        </div>
      </section>
    </div>
    <footer>
      <div>
        <strong v-if="!duelResult">{{ matchOutcome(game, viewerId, i18n.locale) }}</strong>
        <p v-if="game.status==='abandoned' && game.ownMovesBeforeInterruption != null" class="dim">
          {{game.ownMovesBeforeInterruption
            ? (en ? 'Your moves before interruption · ' : 'Ваши ходы до прерывания · ') + game.ownMovesBeforeInterruption
            : (en ? 'Interrupted before your first move' : 'Партия прервана до вашего первого хода')}}
        </p>
        <p v-else-if="!duelResult" class="dim">{{ endReason(game, i18n.locale) }}</p>
        <small
          v-if="game.ratingKind && game.ratingKind !== 'rated'"
          class="dim"
          >{{
            en ? "Public ratings unchanged" : "Публичный рейтинг не меняется"
          }}</small
        >
      </div>
      <router-link
        v-if="game.status === 'active'"
        class="button small"
        :to="`/game/${game.id}`"
        >{{ en ? "Watch" : "Смотреть" }}</router-link
      >
      <div v-else-if="!compact" class="match-actions">
        <router-link v-if="game.mode === 'duo-clash'" class="button small brass" :to="`/game/${game.id}`">{{ en ? 'Replay' : 'Смотреть партию' }}</router-link>
        <button v-else class="small brass" @click="emit('replay', game.id)">{{ en ? 'Replay' : 'Смотреть партию' }}</button>
        <a v-if="game.mode !== 'duo-clash' && !isMultiplayer(game.mode)" class="button small ghost" :href="`/api/games/${game.id}/pgn?download=1`">{{ en ? 'Download PGN' : 'Скачать PGN' }}</a>
        <button v-if="game.mode !== 'duo-clash' && game.mode !== 'bughouse' && !isMultiplayer(game.mode)" class="small ghost" :disabled="analyzing" @click="analyze">{{ analyzing ? (en ? 'Opening…' : 'Открываем…') : (en ? 'Analyze on Lichess' : 'Анализ на Lichess') }}</button>
      </div>
    </footer>
  </article>
</template>
<style scoped>
.match-actions { display: flex; flex-wrap: wrap; gap: var(--gap-xs); }
.match-card {
  border: 1px solid var(--line, var(--ink-3));
  min-width: 0;
  border-radius: var(--r-s);
  padding: var(--panel-pad);
  background: var(--bg);
}
header,
footer {
  display: flex;
  gap: var(--gap-s);
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
}
.badges {
  display: flex;
  flex-wrap: wrap;
  gap: var(--gap-xs);
}
.teams {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--gap-s);
  margin: var(--gap-m) 0;
}
.teams section {
  min-width: 0;
  padding: var(--gap-s);
  background: var(--panel, transparent);
  border: 1px solid var(--line, var(--ink-3));
  border-radius: var(--r-xs);
}
.teams section.yours {
  border-color: var(--accent);
}
h3 {
  font-size: 14px;
  margin-bottom: 10px;
}
.player {
  padding: 7px 0;
}
.player-identity {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--gap-xs);
}
.player-identity a {
  overflow-wrap: anywhere;
}
.player-identity small {
  flex-basis: 100%;
}
.player-rating {
  font-size: 13px;
  margin-top: 5px;
}
.positive {
  color: var(--success, #398458);
}
.negative {
  color: var(--danger, #c35757);
}
footer p {
  margin: 3px 0;
  font-size: 13px;
}
@media (max-width: 600px) {
  .teams {
    grid-template-columns: 1fr;
  }
}
.match-card.compact {
  background: transparent;
  border: 0;
  padding: 0;
}
.compact .teams {
  gap: var(--gap-xs);
  margin: var(--gap-s) 0;
}
.compact h3 { margin-bottom: 4px; }
.compact .player { padding: 2px 0; }
.compact .player + .player { margin-top: 6px; }
.duel .teams { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.compact .player-identity { gap: 4px 8px; }
.compact .multi-standings .player {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px;
}
.compact .multi-standings .player-rating { margin-top: 0; }
</style>
