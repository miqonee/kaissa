<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AssistLayer from './AssistLayer.vue';
import type { Assist } from '../composables/useAssist';
import { Chessground } from '@lichess-org/chessground';
import '../styles/chessboard.css';
import type { Api as CgApi, Color as CgColor, Key } from 'chessground-types';
import { Chess } from 'chess.js';
import type { PieceType, DropPieceType } from 'shared';
import { useSettingsStore } from '../stores/settings';

const props = withDefaults(
  defineProps<{
    fen: string;
    assist?: Assist;
    orientation?: 'white' | 'black';
    /** цвет, которым разрешено двигать (null — только просмотр) */
    movableColor?: 'white' | 'black' | null;
    /** разрешён ли премув (ход до наступления своей очереди) */
    canPremove?: boolean;
    /** легальные ходы: { e2: ['e3','e4'], ... } */
    dests?: Record<string, string[]>;
    coordinates?: boolean;
    mini?: boolean;
    lastMove?: readonly (string | null)[] | null;
    /** клетка короля под шахом */
    checkSquare?: string | null;
    /** выбранная в кармане фигура — клик по пустой клетке сделает дроп */
    dropPiece?: DropPieceType | null;
    dropDests?: string[];
    /** Оставшееся время на часах для адаптивной анимации (в мс) */
    clockRemainingMs?: number | null;
  }>(),
  {
    orientation: 'white',
    movableColor: null,
    canPremove: false,
    dests: () => ({}),
    coordinates: true,
    mini: false,
    lastMove: null,
    checkSquare: null,
    dropPiece: null,
    dropDests: () => [],
    clockRemainingMs: null,
  },
);

const emit = defineEmits<{
  (e: 'move', payload: { from: string; to: string; premove?: boolean }): void;
  (e: 'drop', payload: { piece: DropPieceType; to: string }): void;
  (e: 'premoveSet', payload: { from: string; to: string }): void;
  (e: 'premoveUnset'): void;
  (e: 'cancelDrop'): void;
}>();

const settings = useSettingsStore();
const animConfig = computed(() => {
  if (props.mini) return { enabled: false, duration: 0 };
  return settings.resolveAnimation(props.clockRemainingMs);
});

const el = ref<HTMLElement | null>(null);

let cg: CgApi | null = null;

// ---------- утилиты по FEN ----------

function emptySquares(fen: string): Set<string> {
  const ranks = fen.split(' ')[0].split('/');
  const files = 'abcdefgh';
  const out = new Set<string>();
  for (let r = 0; r < 8; r++) {
    let x = 0;
    for (const ch of ranks[r] ?? '') {
      if (/\d/.test(ch)) {
        for (let i = 0; i < parseInt(ch, 10); i++) out.add(`${files[x++]}${8 - r}`);
      } else x++;
    }
  }
  return out;
}

function canDropOn(sq: string): boolean {
  if (!props.dropPiece) return false;
  return props.dropDests.includes(sq) && emptySquares(props.fen).has(sq);
}

function destsMap(): Map<Key, Key[]> {
  const m = new Map<Key, Key[]>();
  for (const [from, tos] of Object.entries(props.dests)) m.set(from as Key, tos as Key[]);
  return m;
}

function computeLegalDests(fen: string): Map<Key, Key[]> {
  const m = new Map<Key, Key[]>();
  try {
    const c = new Chess(fen);
    for (const move of c.moves({ verbose: true })) {
      const existing = m.get(move.from as Key) ?? [];
      existing.push(move.to as Key);
      m.set(move.from as Key, existing);
    }
  } catch {}
  return m;
}

function currentDests(fen: string): Map<Key, Key[]> {
  if (props.dests && Object.keys(props.dests).length > 0) {
    return destsMap();
  }
  const turnColor = fen.split(' ')[1] === 'b' ? 'black' : 'white';
  if (props.movableColor && turnColor === props.movableColor) {
    return computeLegalDests(fen);
  }
  return new Map();
}

function lastMoveKeys(): Key[] | undefined {
  if (!props.lastMove) return undefined;
  const m = props.lastMove.filter((x): x is string => !!x);
  return m.length ? (m as Key[]) : undefined;
}

function pawnPremoveFilter(ctx: any): boolean {
  if (ctx.role !== 'pawn') return true;
  // Прямой ход пешки вперёд
  if (ctx.orig.pos[0] === ctx.dest.pos[0]) return true;

  // Диагональный ход пешки (взятие):
  // 1) Клетка уже занята вражеской фигурой
  if (ctx.enemies?.has(ctx.dest.key)) return true;

  // 2) Поле взятия на проходе в FEN
  const fenParts = props.fen.split(' ');
  const epSquare = fenParts[3];
  if (epSquare && epSquare !== '-' && epSquare === ctx.dest.key) return true;

  // 3) Вражеская фигура может прийти на это поле на своём ближайшем ходу (перехват)
  try {
    const c = new Chess(props.fen);
    const opponentMoves = c.moves({ verbose: true });
    return opponentMoves.some((m) => m.to === ctx.dest.key);
  } catch {
    return false;
  }
}

// ---------- конфигурация ----------

function config() {
  const interactive = props.movableColor !== null;
  return {
    fen: props.fen,
    orientation: props.orientation as CgColor,
    // Chessground rounds each square down to whole device pixels. Give
    // overlays the exact rendered bounds instead of the wrapper's size.
    addDimensionsCssVarsTo: props.assist ? el.value?.parentElement : undefined,
    coordinates: props.coordinates,
    turnColor: (props.fen.split(' ')[1] === 'b' ? 'black' : 'white') as CgColor,
    lastMove: lastMoveKeys(),
    check: props.checkSquare ? true : false,
    disableContextMenu: true,
    movable: {
      free: false,
      color: interactive ? (props.movableColor as CgColor) : undefined,
      showDests: true,
      dests: destsMap(),
      events: {
        after: (orig: Key, dest: Key, meta?: { premove?: boolean }) =>
          emit('move', { from: orig, to: dest, premove: !!meta?.premove }),
        afterNewPiece: (_role: string, key: Key) => {
          if (props.dropPiece && canDropOn(key)) emit('drop', { piece: props.dropPiece, to: key });
          cg?.set({ fen: props.fen });
        },
      },
    },
    premovable: {
      enabled: props.canPremove,
      showDests: true,
      castle: true,
      additionalPremoveRequirements: pawnPremoveFilter,
      events: {
        set: (orig: Key, dest: Key) => emit('premoveSet', { from: orig, to: dest }),
        unset: () => emit('premoveUnset'),
      },
    },
    draggable: {
      enabled: interactive,
      distance: 3,
      autoDistance: true,
      showGhost: true,
      deleteOnDropOff: false,
    },
    selectable: { enabled: true },
    events: {
      select: (key: Key | undefined) => {
        if (!key) return;
        if (props.dropPiece && canDropOn(key)) {
          emit('drop', { piece: props.dropPiece, to: key });
          cg?.selectSquare(null);
        }
      },
    },
    // Плавное скольжение фигур согласно персональным настройкам
    animation: animConfig.value,
    highlight: { lastMove: true, check: true },
    drawable: { enabled: false, visible: true },
  };
}

onMounted(() => {
  if (!el.value) return;
  cg = Chessground(el.value, config() as never);
});

watch(
  animConfig,
  (cfg, previous) => {
    if (!cg || (cfg.enabled === previous.enabled && cfg.duration === previous.duration)) return;
    cg.set({ animation: cfg } as never);
  },
  { deep: false },
);

watch(
  () => props.fen,
  (newFen) => {
    if (!cg) return;
    const turnColor = (newFen.split(' ')[1] === 'b' ? 'black' : 'white') as CgColor;
    const interactive = props.movableColor !== null;
    cg.set({
      fen: newFen,
      turnColor,
      check: props.checkSquare ? true : false,
      lastMove: lastMoveKeys(),
      movable: {
        color: interactive ? (props.movableColor as CgColor) : undefined,
        dests: currentDests(newFen),
      },
      premovable: {
        enabled: props.canPremove,
        additionalPremoveRequirements: pawnPremoveFilter,
      },
      draggable: {
        enabled: interactive,
      },
      animation: animConfig.value,
    } as never);

    if (props.movableColor && turnColor === props.movableColor) {
      if (!cg.playPremove()) {
        cg.cancelPremove();
      }
    }
  },
);

watch(
  () => [props.movableColor, props.canPremove, props.dests, props.dropPiece, props.dropDests],
  () => {
    if (!cg) return;
    cg.setAutoShapes(props.dropPiece ? props.dropDests.map(orig => ({ orig, brush: 'green' })) : []);
    const interactive = props.movableColor !== null;
    cg.set({
      movable: {
        color: interactive ? (props.movableColor as CgColor) : undefined,
        dests: currentDests(props.fen),
      },
      premovable: {
        enabled: props.canPremove,
        additionalPremoveRequirements: pawnPremoveFilter,
      },
      draggable: {
        enabled: interactive,
      },
    } as never);
    // Сбрасывать премув только если сейчас не наш ход и премув отключен
    const turnColor = props.fen.split(' ')[1] === 'b' ? 'black' : 'white';
    if (!props.canPremove && props.movableColor !== turnColor) {
      cg.cancelPremove();
    }
  },
  { deep: true },
);

watch(
  () => props.lastMove,
  () => {
    if (!cg) return;
    cg.set({ lastMove: lastMoveKeys() } as never);
  },
  { deep: true },
);

watch(
  () => props.checkSquare,
  (chk) => {
    if (!cg) return;
    cg.set({ check: chk ? true : false } as never);
  },
);

watch(
  () => props.orientation,
  (ori) => {
    if (!cg) return;
    cg.set({ orientation: ori as CgColor } as never);
  },
);

onBeforeUnmount(() => {
  cg?.destroy();
  cg = null;
});

// Chessground caches its hit-test rectangle. Layout above the board can move
// without resizing it (e.g. a hint or first-move banner disappears). Refresh the
// cache BEFORE Chessground handles the input, without rebuilding its DOM or
// clearing the selected piece/premove.
function refreshBounds(): void { cg?.state.dom.bounds.clear(); }

function onRightClick(): void {
  cg?.cancelPremove();
  emit('cancelDrop');
}
function dragPocketPiece(piece: PieceType, color: 'w' | 'b', event: MouseEvent | TouchEvent): void {
  refreshBounds();
  const roles = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;
  cg?.dragNewPiece({ role: roles[piece], color: color === 'w' ? 'white' : 'black' }, event, true);
}

function cancelPremove(): void {
  cg?.cancelPremove();
}

function resetView(): void {
  if (!cg) return;
  cg.set({
    fen: props.fen,
    turnColor: (props.fen.split(' ')[1] === 'b' ? 'black' : 'white') as CgColor,
    lastMove: lastMoveKeys(),
    movable: {
      color: props.movableColor !== null ? (props.movableColor as CgColor) : undefined,
      dests: currentDests(props.fen),
    },
  } as never);
}

defineExpose({ cancelPremove, dragPocketPiece, resetView });
</script>

<template>
  <div class="board-wrap" :class="{ mini: mini }" role="region" aria-label="Шахматная доска" @mousedown.capture="refreshBounds" @touchstart.capture.passive="refreshBounds" @contextmenu.prevent="onRightClick">
    <div ref="el" class="cg-wrap-item"></div>
    <svg v-if="assist" class="assist-plane" viewBox="0 0 8 8">
      <g :transform="orientation === 'black' ? 'rotate(180 4 4)' : undefined">
        <AssistLayer :assist="assist" @right-click="onRightClick" />
      </g>
    </svg>
  </div>
</template>

<style scoped>
.board-wrap {
  width: 100%;
  aspect-ratio: 1;
  position: relative;
  display: block;
  contain: layout;
}

.assist-plane {
  position:absolute; pointer-events:none; z-index:12;
  width:var(---cg-width,100%); height:var(---cg-height,100%);
  top:0; left:0;
}
.cg-wrap-item {
  width: 100%;
  aspect-ratio: 1;
  display: block;
  touch-action: none;
}
</style>
