<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { AssistArrow } from 'shared';
import { useI18n } from '../stores/i18n';
import { colors, type Assist } from '../composables/useAssist';

type Point = [number, number];
const props = defineProps<{
  assist: Assist;
  practice?: boolean;
  // MultiBoard supplies its own cell polygons, including the three-player hexagon.
  geometry?: { width:number; height:number; unit:number; home:string; cellAt:(pt:Point) => string | null; center:(key:string) => Point | undefined };
}>();
const emit = defineEmits<{ rightClick: [] }>();
const s = props.assist.state;
const i18n = useI18n();
const plane = ref<SVGGElement>();
const color = ref(s.color);
const unit = computed(() => props.geometry?.unit ?? 1);
let pointer: { id:number; x:number; y:number; right:boolean; second:boolean } | undefined;

function square(e: PointerEvent) {
  const m = plane.value?.getScreenCTM();
  if (!m) return '';
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
  return keyAt(p.x, p.y);
}
function keyAt(x: number, y: number) {
  if (props.geometry) return props.geometry.cellAt([x,y]) ?? '';
  if (x < 0 || y < 0 || x >= 8 || y >= 8) return '';
  return String.fromCharCode(97 + Math.floor(x)) + (8 - Math.floor(y));
}
function center(cell: string): Point | undefined {
  if (props.geometry) return props.geometry.center(cell);
  return [cell.charCodeAt(0) - 96.5, 8.5 - Number(cell[1])];
}
function ink(e: PointerEvent | KeyboardEvent, usePalette: boolean) {
  if (e.shiftKey && e.ctrlKey) return 'purple';
  if (e.shiftKey) return 'red';
  if (e.ctrlKey) return 'blue';
  return usePalette ? s.color : 'green';
}

const cursor = ref(props.geometry?.home ?? 'e4');
const point = computed(() => center(cursor.value));
const directions: Record<string, Point> = { ArrowUp:[0,-1], ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowRight:[1,0] };
function keydown(e: KeyboardEvent) {
  if (props.practice || pointer) return;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
    e.preventDefault();
    props.assist.undo();
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    if (e.repeat) return;
    color.value = ink(e, s.pen);
    if (!s.start) s.start = cursor.value;
    else if (s.start === cursor.value) props.assist.cancel();
    else props.assist.commit({ from:s.start, to:cursor.value, color:color.value });
  } else if (Object.hasOwn(directions, e.key)) {
    e.preventDefault();
    // Step to the next polygon in screen direction, even on a rotated board.
    const m = plane.value?.getScreenCTM()?.inverse();
    if (!point.value || !m) return;
    const [x,y] = point.value, [dx,dy] = directions[e.key];
    const u = m.a*dx + m.c*dy, v = m.b*dx + m.d*dy;
    const step = unit.value / (Math.hypot(u,v)*8);
    for (let n = 1; n <= 16; n++) {
      const next = keyAt(x + u*step*n, y + v*step*n);
      if (!next) break;
      if (next === cursor.value) continue;
      cursor.value = next;
      if (s.start) s.end = next;
      break;
    }
  }
}

function start(e: PointerEvent) {
  const right = e.button === 2;
  if (pointer || !e.isPrimary || (!right && (!s.pen || e.button !== 0))) return;
  const from = square(e);
  if (!from) return;
  e.stopPropagation();
  e.preventDefault();
  if (s.demo || right) props.assist.cancel();
  pointer = { id:e.pointerId, x:e.clientX, y:e.clientY, right, second:!!s.start };
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
  s.start ||= from;
  s.end = from;
  color.value = ink(e, !right);
}
function move(e: PointerEvent) {
  if (e.pointerId !== pointer?.id) return;
  e.stopPropagation();
  s.end = square(e);
}
function finish(e: PointerEvent) {
  const p = pointer;
  if (!p || e.pointerId !== p.id) return;
  e.stopPropagation();
  pointer = undefined;
  const to = square(e);
  if (p.right && Math.hypot(p.x - e.clientX,p.y - e.clientY) < 5) {
    props.assist.cancel();
    emit('rightClick');
    return;
  }
  if (!to || !s.start || (s.start === to && (p.second || p.right))) return props.assist.cancel();
  cursor.value = to;
  if (to !== s.start) {
    props.assist.commit({ from:s.start, to, color:color.value });
    if (p.right && !props.practice) plane.value?.focus?.({ preventScroll:true });
  }
}
function cancel() { pointer = undefined; props.assist.cancel(); }
function lost(e: PointerEvent) { if (pointer?.id === e.pointerId) cancel(); }
function escape(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  if (s.start) cancel();
  else if (!props.practice) s.pen = false;
}
watch(() => s.start, value => { if (!value) pointer = undefined; }, {flush:'sync'});

// Listen on the board in capture phase. The transparent surface only intercepts
// primary input in explicit pen mode. A contextmenu can fire before pointerup.
let listeners: AbortController | undefined;
onMounted(() => {
  const svg = plane.value!.ownerSVGElement!;
  const host = svg.closest<HTMLElement>('.board-wrap') ?? svg;
  listeners = new AbortController();
  const options = { signal: listeners.signal, capture:true };
  host.addEventListener('pointerdown', start as EventListener, options);
  host.addEventListener('pointermove', move as EventListener, options);
  host.addEventListener('pointerup', finish as EventListener, options);
  host.addEventListener('pointercancel', lost as EventListener, options);
  host.addEventListener('lostpointercapture', lost as EventListener, options);
  host.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); }, options);
  // A change of focus within the page must not cancel a drawing.
  window.addEventListener('blur', cancel, { signal:listeners.signal });
  window.addEventListener('keydown', escape, options);
});
onBeforeUnmount(() => { listeners?.abort(); cancel(); });

function markGeometry(a: AssistArrow, source: 'personal' | 'team' | 'received' | 'draft') {
  const from = center(a.from), to = center(a.to);
  if (!from || !to) return [];
  const [x,y] = from, [u,v] = to;
  const length = Math.hypot(u-x,v-y) / unit.value;
  const line = Math.max(.25, length - .37);
  const count = Math.max(2, Math.round(line / .52));
  const personal = source === 'personal' || (source === 'draft' && s.personalOnly);
  return [{ key:source + ':' + a.from + ':' + a.to, age:a.age ?? 0,
    transform:'translate(' + x + ' ' + y + ') rotate(' + Math.atan2(v-y,u-x)*180/Math.PI + ') scale(' + unit.value + ')',
    line, dash: personal ? ((line+.21)/count-.21) + ' .21' : undefined,
    tip: 'translate(' + length + ' 0)', color: colors[a.color] }];
}
const origin = computed(() => s.start && center(s.start));
const marks = computed(() => {
  const result = [
    ...s.received.flatMap(a => markGeometry(a, 'received')),
    ...s.arrows.flatMap(a => markGeometry(a, 'team')),
    ...s.personal.flatMap(a => markGeometry(a, 'personal')),
  ].sort((a, b) => b.age - a.age);
  if (s.start && s.end && s.start !== s.end) result.push(...markGeometry({from:s.start,to:s.end,color:color.value},'draft'));
  return result;
});
</script>

<template>
  <g ref="plane" pointer-events="none" class="assist-marks" @keydown="keydown"
    :tabindex="practice ? undefined : 0" :role="practice ? undefined : 'group'"
    :aria-label="practice ? undefined : (i18n.locale === 'en'
      ? 'Arrows. Use arrow keys to select squares and Enter to draw. ' : 'Стрелки. Выберите клетки стрелками на клавиатуре и нажмите Enter. ') + cursor">
    <circle v-if="!practice && point" class="cursor" :cx="point[0]" :cy="point[1]" :r=".42*unit"
      fill="none" :stroke-width=".06*unit" stroke="white" />
    <g v-for="mark in marks" :key="mark.key" :transform="mark.transform" :color="mark.color" class="mark"
      :opacity="mark.age === 2 ? .26 : mark.age === 1 ? .54 : .93" :class="{ personal:mark.dash }">
      <path :d="'M0 0 H' + mark.line" stroke="currentColor" stroke-width=".10" stroke-linecap="round" :stroke-dasharray="mark.dash" />
      <path d="M.12 0 L-.45 -.30 L-.4 0 L-.45 .30 Z" fill="currentColor" :transform="mark.tip" />
    </g>
    <circle v-if="origin" :cx="origin[0]" :cy="origin[1]" :r=".37*unit" fill="none" :stroke-width=".07*unit" :stroke="colors[color]" />
    <g v-if="s.demo" class="gesture" stroke-linecap="round" transform="translate(4.5 6.5)">
      <path d="M0 0 V-1.6" stroke="#168456" stroke-width=".10" />
      <path d="M0 -2.13 L-.34 -1.55 H.34 Z" fill="#168456" />
      <circle r=".22" fill="white" stroke="#168456" stroke-width=".06" />
    </g>
  </g>
  <rect v-if="s.pen" :width="geometry?.width ?? 8" :height="geometry?.height ?? 8" fill="transparent" pointer-events="all"
    style="cursor:crosshair;touch-action:none" @touchstart.prevent.stop @click.stop.prevent />
</template>

<style scoped>
.assist-marks:focus { outline:none; }
@media (prefers-reduced-motion:no-preference) {
  .mark { transition:opacity 280ms ease-out; }
}
.cursor { display:none; filter:drop-shadow(0 0 1px black); }
.assist-marks:focus-visible .cursor { display:block; }
.gesture circle { animation:gesture 1.3s ease-in-out 2; }
@keyframes gesture { 0%,15% { transform:translateY(0); } 80%,100% { transform:translateY(-2px); } }
@media (prefers-reduced-motion: reduce) { .gesture circle { animation:none; } }
</style>
