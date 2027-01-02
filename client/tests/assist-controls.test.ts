// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia } from 'pinia';
import { useAssistDrawing, type Assist } from '../src/composables/useAssist';
import AssistLayer from '../src/components/AssistLayer.vue';
import AssistControls from '../src/components/AssistControls.vue';

let app: App;
let root: HTMLElement;
function mount(mobile = false) {
  root = document.createElement('div');
  document.body.appendChild(root);
  const rightClick = vi.fn();
  let assist!: Assist;
  vi.stubGlobal('matchMedia', () => ({ matches: mobile }));
  vi.stubGlobal('DOMPoint', class {
    constructor(public x: number, public y: number) {}
    matrixTransform() { return { x: this.x / 40, y: this.y / 40 }; }
  });
  app = createApp({ setup() {
    assist = useAssistDrawing(false);
    return () => h('div', [
      h('svg', [h(AssistLayer, { assist, onRightClick: rightClick })]),
      h(AssistControls, { assist }),
    ]);
  }});
  app.use(createPinia()).mount(root);
  const svg = root.querySelector('svg')!;
  svg.setPointerCapture = vi.fn();
  root.querySelector<SVGGElement>('.assist-marks')!.getScreenCTM = () => ({ inverse: () => ({ a:1, b:0, c:0, d:1 }) } as unknown as DOMMatrix);
  function point(name: string, x: number, y: number, init: MouseEventInit) {
    const event = new MouseEvent(name, { bubbles: true, cancelable: true, clientX: x, clientY: y, ...init });
    Object.assign(event, { pointerId: 7, isPrimary: true });
    svg.dispatchEvent(event);
    return event.defaultPrevented;
  }
  function tap(x: number, y: number) {
    point('pointerdown', x, y, { button: 0 });
    point('pointerup', x, y, { button: 0 });
  }
  function click(selector: string) { root.querySelector<HTMLButtonElement>(selector)!.click(); }
  return { root, state: assist.state, rightClick, point, tap, click };
}
afterEach(() => { app.unmount(); root.remove(); vi.unstubAllGlobals(); });

describe('match arrow controls', () => {
  it('keeps normal moves, short right clicks and coloured right drags separate', async () => {
    const { root, state, rightClick, point, click } = mount();
    expect(root.querySelector('.swatch')).toBeNull();
    expect(point('pointerdown', 20, 20, { button: 0 })).toBe(false);
    expect(point('pointerdown', 20, 20, { button: 2 })).toBe(true);
    point('pointerup', 22, 21, { button: 2 });
    expect(rightClick).toHaveBeenCalledOnce();
    expect(state.arrows).toEqual([]);
    const draw = (shiftKey: boolean, ctrlKey: boolean) => {
      point('pointerdown', 20, 300, { button: 2, shiftKey, ctrlKey });
      point('pointerup', 60, 220, { button: 2 });
    };
    root.querySelector<HTMLButtonElement>('.team')!.focus();
    draw(false, false);
    expect(state.arrows).toEqual([{ from: 'a1', to: 'b3', color: 'green' }]);
    draw(true, false);
    expect(state.arrows[0].color).toBe('red');
    draw(false, true);
    expect(state.arrows[0].color).toBe('blue');
    click('.self');
    draw(true, true);
    await nextTick();
    expect(state.personal[0].color).toBe('purple');
    expect(root.querySelectorAll('path[stroke-dasharray]')).toHaveLength(1);
    expect(rightClick).toHaveBeenCalledOnce();
  });

  it('fades in place and keeps fresh marks on top across both audiences', async () => {
    const { root, state } = mount();
    state.personal = [{from:'b1',to:'c3',color:'red'}];
    await nextTick();
    const original = root.querySelector('.mark.personal');
    state.personal[0].age = 1;
    state.received = [{from:'a1',to:'a2',color:'blue',age:2}];
    state.arrows = [{from:'e2',to:'e4',color:'green'}];
    await nextTick();
    expect(root.querySelector('.mark.personal')).toBe(original);
    const marks = [...root.querySelectorAll('.mark')];
    expect(marks.map(mark => Number(mark.getAttribute('opacity')))).toEqual([.26,.54,.93]);
    expect(marks[1].querySelector('path[stroke-dasharray]')).not.toBeNull();
  });

  it('supports keyboard drawing and undo on the focused board', () => {
    const { root, state } = mount();
    const board = root.querySelector('.assist-marks')!;
    const press = (key: string, init?: KeyboardEventInit) =>
      board.dispatchEvent(new KeyboardEvent('keydown', { bubbles:true, key, ...init }));
    press('Enter');
    press('ArrowUp');
    press('ArrowRight');
    press('Enter', { shiftKey:true });
    expect(state.arrows).toEqual([{ from:'e4', to:'f5', color:'red' }]);
    press('z', { code:'KeyZ', ctrlKey:true });
    expect(state.arrows).toEqual([]);
  });

  it('only takes taps in pen mode and drops unfinished gestures on a recipient change', async () => {
    const { root, state, tap, click } = mount(true);
    await nextTick();
    expect(root.querySelector('.swatch')).toBeNull();
    click('.pen'); await nextTick();
    expect(root.querySelectorAll('.swatch')).toHaveLength(4);
    tap(20, 300);
    expect(state.start).toBe('a1');
    click('.self');
    expect(state.start).toBe('');
    click('.swatch:nth-child(2)');
    tap(60, 220); tap(20, 300);
    expect(state.personal).toEqual([{ from: 'b3', to: 'a1', color: 'red' }]);
    expect(state.arrows).toEqual([]);
    click('.pen'); await nextTick();
    expect(root.querySelector('.swatch')).toBeNull();
    tap(20, 300);
    expect(state.start).toBe('');
  });
});
