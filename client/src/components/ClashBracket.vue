<script setup lang="ts">
import { computed, ref } from 'vue';
import type pages from '../content/seo-pages.json';
import { useI18n } from '../stores/i18n';
import AppIcon from './AppIcon.vue';

type Bracket = typeof pages['/rules/duo-clash']['ru']['bracket'];
type Scenario = keyof Bracket['cases'];
const props = defineProps<{ bracket: Bracket }>();
const i18n = useI18n();
const en = computed(() => i18n.locale === 'en');
const selected = ref<Scenario>('split');
const result = computed(() => props.bracket.cases[selected.value]);
const won = computed(() => selected.value === 'sweep' || selected.value === 'edge');
const teams = computed(() => en.value ? [['Vera', 'Mark'], ['Leo', 'Anna']] : [['Вера', 'Марк'], ['Лев', 'Анна']]);
// The two sides of each preview are ordered White, Black, just like the live boards.
const duels = computed(() => {
  const scores = {
    split: [['1','0'], ['1','0']],
    sweep: [['1','0'], ['0','1']],
    edge: [['1','0'], ['½','½']],
    draws: [['½','½'], ['½','½']],
  }[selected.value];
  return scores.map((sides, board) => sides.map((score, side) => {
    const team = board === side ? 0 : 1;
    return { name:teams.value[team][board], team, score };
  }));
});
</script>

<template>
  <section class="panel bracket" aria-labelledby="bracket-title">
    <div class="bracket-head">
      <h2 id="bracket-title">{{ bracket.heading }}</h2>
      <div class="teams">
        <span class="green">{{ teams[0].join(' + ') }}</span>
        <span>vs</span>
        <span class="gold">{{ teams[1].join(' + ') }}</span>
      </div>
    </div>
    <p class="prompt">{{ bracket.intro }}</p>
    <div class="scenarios" role="group" :aria-label="en ? 'Duel results' : 'Исходы дуэлей'">
      <button v-for="(sample, key) in bracket.cases" :key="key" type="button" :aria-pressed="selected === key"
        @click="selected = key">{{ sample.label }}</button>
    </div>

    <div class="track" :class="{ split:selected === 'split' }" aria-hidden="true">
      <div class="duels">
        <div v-for="(board, i) in duels" :key="i" class="node duel">
          <h3>{{ en ? 'Board' : 'Доска' }} {{ i+1 }}</h3>
          <div v-for="(player, side) in board" :key="side" class="player" :class="{ leading:player.score === '1' }">
            <i :class="{ black:side }"></i>
            <span :class="player.team ? 'gold' : 'green'">{{ player.name }}</span>
            <b>{{ player.score }}</b>
          </div>
        </div>
      </div>
      <div class="junction"><b>{{ result.score }}</b></div>
      <div v-if="won" class="node destination winner">
        <AppIcon name="crown" :size="26" />
        <h3>{{ en ? 'Match winners' : 'Победители матча' }}</h3>
        <span class="green">{{ teams[0].join(' + ') }}</span>
      </div>
      <template v-else>
        <template v-if="selected === 'split'">
          <div class="node destination final">
            <h3>{{ en ? '1v1 final' : 'Финал 1×1' }}</h3>
            <div class="matchup"><span class="green">{{ teams[0][0] }}</span> <small>vs</small> <span class="gold">{{ teams[1][1] }}</span></div>
            <small>{{ en ? 'Partners can help' : 'Напарники помогают' }}</small>
          </div>
          <div class="if-draw"><span>{{ en ? 'Draw' : 'Ничья' }}</span></div>
        </template>
        <div class="node destination decider">
          <h3>{{ en ? 'Classic 2v2' : 'Классический 2×2' }}</h3>
          <strong><AppIcon name="clock" :size="16" /> 5+0</strong>
          <small>{{ en ? 'All four · no Assist' : 'Все четверо · без Assist' }}</small>
        </div>
      </template>
    </div>
    <p class="summary" aria-live="polite" aria-atomic="true"><b>{{ result.score }}</b> {{ result.summary }}</p>
  </section>
</template>

<style scoped>
.bracket { padding:clamp(12px,2.4vw,24px); }
h2 { font-size:23px; }
.bracket-head,.teams { display:flex; align-items:center; gap:8px; flex-wrap:wrap; justify-content:space-between; }
.teams { font-size:13px; font-weight:600; }
.teams span:nth-child(2) { font-weight:400; font-size:12px; color:var(--ink-2); }
.prompt { margin:5px 0 16px; font-size:14px; color:var(--ink-2); }
.scenarios { display:grid; grid-template-columns:repeat(4,1fr); padding:4px; background:var(--surface-inset); gap:4px; border-radius:var(--r-m); }
.scenarios button { min-width:0; border:0; background:none; box-shadow:none; padding:6px; font-size:14px; color:var(--ink-2); }
.scenarios button:hover { color:var(--ink); background:var(--surface-2); }
.scenarios [aria-pressed=true], .scenarios [aria-pressed=true]:hover { color:var(--felt-ink); background:var(--felt); }
.track {
  --wire:var(--line-3); --gap:14px;
  display:flex; align-items:center; justify-content:center; margin:22px 0;
  font-size:15px; line-height:1.35;
}
.duels { position:relative; flex:1; max-width:205px; display:grid; gap:var(--gap); }
.duels::after { content:''; position:absolute; left:100%; top:calc(25% - var(--gap)/4); bottom:calc(25% - var(--gap)/4); width:20px; border:2px solid var(--wire); border-left:0; border-radius:0 7px 7px 0; }
.node { border:1px solid var(--line-2); border-radius:var(--r-m); background:var(--surface-2); }
.duel { padding:8px 13px; }
.duel h3 { font:500 12px var(--font-ui); color:var(--ink-2); margin:0 0 5px; }
.player { display:flex; gap:8px; align-items:center; min-height:24px; }
.player i { border:1px solid #8e8878; width:11px; height:11px; background:#fff; border-radius:50%; }
.player .black { background:#151410; }
.green { color:var(--ok); }
.gold { color:var(--accent); }
.player b { margin-left:auto; font:500 15px var(--font-mono); color:var(--ink-2); }
.leading,.leading b { font-weight:700; color:var(--ink); }
.junction,.if-draw { display:grid; place-items:center; position:relative; flex:0 0 90px; }
.junction { margin-left:21px; }
.junction::before,.if-draw::before { content:''; position:absolute; width:100%; border-top:2px solid var(--wire); }
.junction b,.if-draw span { position:relative; background:var(--surface); padding:4px 7px; }
.junction b { font:600 16px var(--font-mono); }
.if-draw { flex-basis:82px; }
.if-draw span { color:var(--ink-2); font-size:12px; }
.if-draw::before { border-top-style:dashed; }
.destination { flex:1.2; max-width:310px; display:grid; gap:7px; justify-items:center; align-content:center; text-align:center; min-height:120px; padding:12px 8px; }
.destination h3 { font-size:16px; }
.destination small,.matchup small { font-size:12px; color:var(--ink-2); font-weight:400; }
.matchup { display:flex; align-items:center; gap:10px; font-weight:600; }
.final,.winner { border-color:var(--ok); background:var(--ok-soft); }
.winner svg { color:var(--ok); }
.decider { background:var(--accent-soft); border-color:var(--accent-2); }
.decider strong { display:flex; align-items:center; gap:6px; font:600 18px var(--font-mono); color:var(--accent); }
.summary { font-size:15px; line-height:1.55; margin:0; border-top:1px solid var(--line); padding-top:14px; min-height:62px; }
.summary b { display:inline-block; font:600 15px var(--font-mono); margin-right:6px; color:var(--accent); }
@media (max-width:760px) {
  .scenarios { grid-template-columns:repeat(2,1fr); }
  .scenarios button { min-height:38px; font-size:13px; padding-inline:2px; white-space:normal; }
  .teams { font-size:12px; }
  .track { flex-direction:column; margin:16px auto; max-width:480px; --gap:10px; }
  .duels { width:100%; max-width:none; grid-template-columns:1fr 1fr; }
  .duel { padding:7px 10px; }
  .duels::after { top:100%; bottom:auto; left:calc(25% - var(--gap)/4); right:calc(25% - var(--gap)/4); height:11px; width:auto; border:2px solid var(--wire); border-top:0; border-radius:0 0 6px 6px; }
  .junction { margin:12px 0 0; flex-basis:46px; }
  .junction::before,.if-draw::before { height:100%; width:0; border:0; border-left:2px solid var(--wire); }
  .if-draw { flex-basis:38px; }
  .if-draw::before { border-left-style:dashed; }
  .if-draw span,.junction b { padding-block:1px; }
  .destination { width:100%; max-width:none; min-height:0; padding:11px 6px; gap:5px 12px; display:flex; align-items:center; flex-wrap:wrap; justify-content:center; }
  .destination h3 { font-size:15px; }
  .destination small { flex-basis:100%; }
  .summary { font-size:14px; padding-top:11px; }
}
</style>
