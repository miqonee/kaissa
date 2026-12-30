<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AssistArrow } from 'shared';
import { colors, type Assist } from '../composables/useAssist';
const props = defineProps<{ assist: Assist; draw: boolean; files: 8 | 16 }>();
const s = props.assist.state;
const plane = ref<SVGRectElement>();
const color = ref(s.color);
let pointer: number | undefined;
let second = false;
watch(() => [s.pen, props.draw, s.start], () => { if (!s.start || !s.pen || !props.draw) pointer = undefined; });
function square(e: PointerEvent) {
  const m = plane.value?.getScreenCTM();
  if (!m) return '';
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
  if (p.x < 0 || p.y < 0 || p.x >= props.files || p.y >= 8) return '';
  return String.fromCharCode(97 + Math.floor(p.x)) + (8 - Math.floor(p.y));
}
function center(cell: string) { return [cell.charCodeAt(0) - 96.5, 8.5 - Number(cell[1])]; }
function start(e: PointerEvent) {
  if (pointer != null || !e.isPrimary || (e.button !== 0 && e.button !== 2)) return;
  const from = square(e);
  if (!from) return;
  if (s.demo) props.assist.cancel();
  pointer = e.pointerId;
  plane.value?.setPointerCapture(pointer);
  second = !!s.start;
  s.start ||= from;
  s.end = from;
  color.value = e.shiftKey && e.ctrlKey ? 'purple' : e.shiftKey ? 'red' : e.ctrlKey ? 'blue' : s.color;
}
function move(e: PointerEvent) { if (e.pointerId === pointer) s.end = square(e); }
function finish(e: PointerEvent) {
  if (e.pointerId !== pointer) return;
  pointer = undefined;
  const to = square(e);
  if (!to || !s.start || (s.start === to && second)) { props.assist.cancel(); return; }
  if (to !== s.start) props.assist.commit({ from: s.start, to, color: color.value });
}
function geometry(a: AssistArrow) {
  const [x,y] = center(a.from);
  const [u,v] = center(a.to);
  const length = Math.hypot(u-x,v-y);
  return { transform: 'translate(' + x + ' ' + y + ') rotate(' + Math.atan2(v-y,u-x)*180/Math.PI + ')',
    line: length - 0.38, tip: 'translate(' + length + ' 0)', color: colors[a.color] };
}
const marks = computed(() => {
  const arrows = [...s.received, ...s.arrows];
  if (s.start && s.end && s.start !== s.end) arrows.push({ from:s.start, to:s.end, color:color.value });
  return arrows.map(geometry);
});
</script>

<template>
  <g pointer-events="none" class="assist-marks">
    <g v-for="(mark,i) in marks" :key="i" :transform="mark.transform" :color="mark.color" opacity=".91">
      <path :d="'M0 0 H' + mark.line" stroke="currentColor" stroke-width=".15" stroke-linecap="round" />
      <path d="M.12 0 L-.45 -.32 L-.4 0 L-.45 .32 Z" fill="currentColor" :transform="mark.tip" />
    </g>
    <circle v-if="s.start" :cx="center(s.start)[0]" :cy="center(s.start)[1]" r=".37" stroke-width=".08" fill="none" :stroke="colors[color]" />
    <g v-if="s.demo" class="gesture" stroke-linecap="round" transform="translate(4.5 6.5)">
      <path d="M0 0 V-1.6" stroke="#168456" stroke-width=".16" />
      <path d="M0 -2.13 L-.34 -1.55 H.34 Z" fill="#168456" />
      <circle r=".22" fill="white" stroke="#168456" stroke-width=".06" />
    </g>
  </g>
  <rect v-if="draw && s.pen" ref="plane" :width="files" height="8" fill="transparent" pointer-events="all"
    style="cursor:crosshair;touch-action:none" @contextmenu.prevent @pointerdown.stop.prevent="start"
    @pointermove.stop="move" @pointerup.stop="finish" @pointercancel.stop="assist.cancel" />
</template>

<style scoped>
.gesture circle { animation:gesture 1.3s ease-in-out 2; }
@keyframes gesture { 0%,15% { transform:translateY(0); } 80%,100% { transform:translateY(-2px); } }
@media (prefers-reduced-motion: reduce) { .gesture circle { animation:none; } }
</style>
