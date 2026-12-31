import DuoMesh from './mesh.js';
import './scene.css';
/* Одна и та же сцена для живого награждения, просмотра и экспорта. */
const Ceremony = (() => {
  const tau = Math.PI * 2;
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
  const step = (t, a, b) => smooth((t - a) / (b - a));
  const ease = (x) => 1 - (1 - clamp(x)) ** 3;
  const themes = [
    { duration: 1.04, accent: '#d9e3dd', mist: '#668980', deep: '#10211f', sky: '#17332f' },
    { duration: 1.44, accent: '#9cedb9', mist: '#38a67a', deep: '#08231d', sky: '#0a3f32' },
    { duration: 1.88, accent: '#a6d3ff', mist: '#3b94cc', deep: '#0c1a28', sky: '#12344c' },
    { duration: 2.34, accent: '#e1bcff', mist: '#9267c6', deep: '#1b1426', sky: '#332341' },
    { duration: 3.38, accent: '#ffcf73', mist: '#d1a459', deep: '#0b211f', sky: '#16382d' },
  ];
  const duration = (a) => themes[a.tier].duration;
  const getImage = (src) => {
    const i = new Image();
    i.src = src;
    return i.decode().then(() => i);
  };
  const heading = (a) =>
    options.mode === 'guest' ? (a.english ? 'Temporary piece' : 'Временная фигурка') :
    options.mode === 'catalog' ? (a.english ? 'Preview' : 'Предпросмотр') :
    a.english ? (a.grade > 1 ? 'New level' : 'New piece') : a.grade > 1 ? 'Новый уровень' : 'Новая фигурка';
  const facts = (a) => [a.fact];
  async function prepare(a) {
    const [still, mesh] = await Promise.all([
      getImage(a.src),
      DuoMesh.load(a.id).catch(() => null),
      document.fonts.load('700 48px Spectral', 'Новая фигурка').catch(() => {}),
      document.fonts.load('500 21px "IBM Plex Sans"', 'Теперь').catch(() => {}),
      document.fonts.load('600 18px "IBM Plex Sans"', 'Бронза').catch(() => {}),
      document.fonts.load('500 15px "IBM Plex Mono"', 'НОВАЯ ФИГУРКА').catch(() => {}),
    ]);
    return { a, still, mesh, lines: facts(a) };
  }
  function pose(tier, t) {
    // Фазы поворота, фокуса и света расходятся по времени.
    const d = themes[tier].duration,
      u = clamp(t / d);
    const p = { yaw: 0, pitch: Math.PI / 18, size: 404, y: 268, key: 1, band: 6, visible: 1 };
    p.warm = tier === 4 ? 1 : tier === 3 ? 0.48 : 0.12;
    const left = 1 - ease(u),
      settle = 1 - step(u, 0.03, 1);
    if (tier === 0) {
      // Звезда выходит из-за края подставки уже после проявления фигуры.
      const approach = 1 - step(u, -0.12, 0.72);
      p.visible = step(u, 0, 0.19);
      p.yaw = -1.32 * (1 - step(u, -0.08, 0.91));
      p.size -= 30 * approach;
      p.y -= 9 * approach;
      p.key = 0.64 + 0.36 * step(u, 0.02, 0.81);
      p.band = -4 + 8 * step(u, 0.16, 0.96);
      p.sheen = 0.22;
    } else if (tier === 1) {
      // Сначала основание опускается на доску, затем завершается поворот.
      const drop = 1 - step(u, -0.09, 0.68);
      p.visible = step(u, 0, 0.18);
      p.yaw = -2.52 * (1 - step(u, -0.06, 0.97));
      p.y -= 32 * drop;
      p.pitch += 0.19 * drop;
      p.key = 0.46 + 0.54 * step(u, 0.05, 0.84);
      p.band = -4 + 8 * step(u, 0.28, 1);
      p.sheen = 0.42;
    } else if (tier === 2) {
      p.yaw = 3.35 * (0.42 * left + 0.58 * settle);
      p.visible = step(u, 0, 0.24);
      p.pitch += 0.47 * settle;
      p.size -= 47 * left;
      p.y -= 33 * settle;
      p.key = 0.42 + 0.58 * step(u, 0.12, 0.76);
      p.band = 4 - 8 * step(u, 0.24, 0.99);
    } else if (tier === 3) {
      p.yaw = -4.5 * (1 - step(u, -0.11, 0.98));
      p.visible = step(u, 0, 0.21);
      p.size += 147 * settle;
      p.pitch -= 0.42 * settle;
      p.y += 43 * settle;
      p.key = 0.16 + 0.84 * step(u, 0.16, 0.71);
      p.band = -4 + 8 * step(u, 0.32, 1);
    } else {
      // Макро с контровым светом, затем отъезд камеры и медленный доворот.
      const close = 1 - step(u, 0.08, 0.82);
      p.size += 508 * close;
      p.y += 218 * close;
      p.pitch -= 0.37 * (1 - step(u, 0.04, 0.9));
      p.yaw = -tau * (1 - 0.83 * step(u, 0.085, 0.88) - 0.17 * ease(u));
      p.visible = 0.65 + 0.35 * step(u, 0, 0.21);
      p.key = 0.075 + 0.925 * step(u, 0.27, 0.76);
      p.band = -3.3 + 7 * step(u, 0.47, 0.995);
    }
    return p;
  }
  function glow(ctx, x, y, rx, ry, c, alpha = 1) {
    if (alpha <= 0) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    ctx.globalAlpha *= alpha;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, c);
    g.addColorStop(0.46, c + '88');
    g.addColorStop(1, c + '00');
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  function gradient(ctx, y0, y1, stops) {
    const paint = ctx.createLinearGradient(0, y0, 0, y1);
    stops.forEach(([pos, color]) => paint.addColorStop(pos, color));
    ctx.fillStyle = paint;
    ctx.fillRect(0, y0, 540, y1 - y0);
  }
  function arc(ctx, x, y, r, start, end, color, width, alpha) {
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.beginPath();
    ctx.arc(x, y, r, start, end);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
  }
  function orbit(ctx, i, u, theme) {
    const { accent, mist } = theme;
    const legendary = i === 4,
      epic = i === 3;
    const cx = 270,
      cy = 251;
    const fade = step(u, 0.04, 0.49);
    const r = legendary ? 178 + 188 * (1 - step(u, 0.09, 0.75)) : epic ? 177 + 20 * (1 - smooth(u)) : 170;
    const sweep = step(u, 0.06, 0.925);
    if (i === 2) {
      arc(ctx, cx, cy, r, -Math.PI / 2, -Math.PI / 2 + sweep * tau, accent, 1, 0.4 * fade);
    } else if (epic || legendary) {
      const theta = 3.6 + sweep * 4.82;
      ctx.save();
      ctx.translate(cx, cy);
      const g = ctx.createRadialGradient(0, 0, r * 0.58, 0, 0, r * 1.35);
      for (const [k, v] of [
        [0, '00'],
        [0.45, '16'],
        [0.52, '47'],
        [0.545, 'a3'],
        [0.56, '44'],
        [0.65, '10'],
        [1, '00'],
      ])
        g.addColorStop(k, mist + v);
      ctx.globalAlpha = fade * (legendary ? 0.96 : 0.61);
      ctx.fillStyle = g;
      ctx.fillRect(-270, -cy, 540, 702);
      arc(ctx, 0, 0, r, 0, tau, accent, legendary ? 1.2 : 0.88, 0.72);
      if (legendary) arc(ctx, 0, 0, r + 6, 0, tau, accent, 0.65, 0.56);
      const x = Math.cos(theta) * r,
        y = Math.sin(theta) * r;
      glow(ctx, x, y, 93, 93, accent, 0.48 * (1 - step(u, 0.65, 0.95)));
      glow(ctx, x, y, 17, 17, '#fff8e4', 0.96 * (1 - step(u, 0.65, 0.95)));
      ctx.restore();
    }
  }
  function floor(ctx, i, u, p, theme, source) {
    const { deep, accent, mist } = theme;
    const start = 401,
      contact = 453;
    const appear = step(u, i === 4 ? 0.31 : 0.01, i === 4 ? 0.83 : 0.58);
    ctx.save();
    ctx.globalAlpha = appear;
    gradient(ctx, start - 9, 532, [
      [0, deep + '00'],
      [0.135, deep],
      [0.58, deep],
      [1, deep],
    ]);
    glow(ctx, 270, 427, 365, 65, mist, 0.43);
    // Едва видимое отражение клеток и металла на полированной доске.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 411, 540, 118);
    ctx.clip();
    ctx.fillStyle = '#020b0e2b';
    const lines = [411, 416, 423, 434, 451, 481, 544];
    for (let row = 0; row < lines.length - 1; row++) {
      const y = lines[row],
        bottom = lines[row + 1];
      for (let k = -8 + (row % 2); k < 8; k += 2) {
        ctx.beginPath();
        ctx.moveTo(270 + (k - 0.5) * (y - 376) * 1.45, y);
        ctx.lineTo(270 + (k + 0.5) * (y - 376) * 1.45, y);
        ctx.lineTo(270 + (k + 0.5) * (bottom - 376) * 1.45, bottom);
        ctx.lineTo(270 + (k - 0.5) * (bottom - 376) * 1.45, bottom);
        ctx.fill();
      }
    }
    ctx.restore();
    glow(ctx, 270, 434, 194, 41, '#000606', 0.95);
    if (i === 4) {
      const flare = Math.exp(-((u - 0.77) ** 2) * 140);
      glow(ctx, 270, 433, 350, 13, '#edac4a', flare * 0.71);
      glow(ctx, 270, 433, 308, 2.1, '#fff1c1', flare * 0.95);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 447, 540, 88);
    ctx.clip();
    ctx.globalAlpha *= 0.25 * step(u, 0.55, 0.91);
    ctx.translate(0, contact * 2 - 4);
    ctx.scale(1, -1);
    ctx.drawImage(source, 270 - p.size / 2, p.y - p.size / 2, p.size, p.size);
    ctx.restore();
    ctx.restore();
  }

  function paint(ctx, asset, seconds, live = false) {
    const { a, mesh, still, lines } = asset,
      i = a.tier,
      theme = themes[i];
    const { deep, accent, mist, sky, duration: d } = theme;
    const t = Math.max(0, seconds),
      u = clamp(t / d);
    const p = pose(i, t);
    const dim = Math.min(1080, Math.max(478, Math.round(434 * ctx.getTransform().a * 1.1)));
    const source = mesh ? DuoMesh.render(mesh, a.grade, dim, p, live && u < 1) : still;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 540, 702);
    ctx.clip();
    ctx.fillStyle = deep;
    ctx.fillRect(0, 0, 540, 702);
    gradient(ctx, 0, 534, [
      [0, deep],
      [0.51, sky],
      [1, deep],
    ]);
    glow(ctx, 270, 265, 321, 312, mist, i === 4 ? 0.36 : 0.5);
    glow(ctx, 270, 394, 242, 93, mist, i === 4 ? 0.5 : 0.23);
    if (i === 4) {
      const bloom = Math.exp(-((u - 0.39) ** 2) * 16);
      glow(ctx, 270, 239, 387, 378, '#f9b552', bloom * 0.77);
      glow(ctx, 270, 229, 205, 296, '#ffecb3', bloom * 0.88);
    }
    orbit(ctx, i, u, theme);
    floor(ctx, i, u, p, theme, source);
    ctx.save();
    ctx.globalAlpha = p.visible * (mesh ? 1 : p.key);
    ctx.drawImage(source, 270 - p.size / 2, p.y - p.size / 2, p.size, p.size);
    ctx.restore();
    const veil = i === 4 ? 164 * (1 - step(u, 0.09, 0.66)) : 0;
    gradient(ctx, 456 + veil * 0.56, 535 + veil, [
      [0, deep + '00'],
      [0.64, deep + 'f1'],
      [1, deep],
    ]);
    ctx.fillStyle = deep;
    ctx.fillRect(0, 534 + veil, 540, 170);
    const label = (str, y, size, color, family = 'Plex', weight = 500, tracking = 0, maxSize = 471) => {
      ctx.font =
        weight +
        ' ' +
        size +
        'px ' +
        family +
        (family === 'Spectral' ? ', Georgia, serif' : ', system-ui, sans-serif');
      ctx.letterSpacing = tracking + 'px';
      ctx.textAlign = 'center';
      ctx.fillStyle = color;
      ctx.fillText(str, 270, y, maxSize);
    };
    const show = step(u, i >= 3 ? 0.73 : i === 2 ? 0.55 : 0.21, i >= 3 ? 0.93 : i === 2 ? 0.8 : 0.58);
    ctx.globalAlpha = show;
    label(heading(a).toUpperCase(), 48, 15, '#f5f0d7', 'IBM Plex Mono', 500, 2.4);
    const title = step(u, i === 4 ? 0.7 : 0.47, 0.945);
    ctx.globalAlpha = title;
    const tag = a.rarity.toUpperCase() + '   ·   ' + a.metal.toUpperCase();
    label(tag, 521 + 10 * (1 - title), 16, accent, 'IBM Plex Mono', 500, 1.9);
    label(a.name, 582 + 16 * (1 - title), 49, '#fff6df', 'Spectral', 700, -1.62, 476);
    const fact = step(u, 0.7, 1);
    ctx.globalAlpha = fact;
    lines.forEach((s, j) =>
      label(
        s,
        (lines.length === 1 ? 637 : 624) + 29 * j + 10 * (1 - fact),
        22,
        '#f1efe3',
        'IBM Plex Sans',
        500,
        -0.12,
      ),
    );
    ctx.restore();
  }
  const dialog = document.createElement('dialog');
  dialog.id = 'ceremony';
  dialog.classList.add('ym-disable-clickmap');
  dialog.setAttribute('aria-labelledby', 'reward-name');
  dialog.setAttribute('aria-describedby', 'reward-info');
  const glyph = (id) => `<svg class="icon" aria-hidden="true"><use href="#award-${id}"/></svg>`;
  dialog.innerHTML = `<div class="theatre"><svg width="0" height="0" aria-hidden="true" style="position:absolute"><defs>    <symbol id="award-cross" viewBox="0 0 24 24"><path d="m5 5 14 14m0-14L5 19"/></symbol>    <symbol id="award-repeat" viewBox="0 0 24 24"><path d="M3 4v6h6M3.3 10a9 9 0 1 1 1.2 7"/></symbol></defs></svg>
    <div class="sr-only" aria-live="polite"><h2 id="reward-name"></h2><p id="reward-info"></p></div>
    <canvas id="stage-art" aria-hidden="true" width="1080" height="1404"></canvas>
    <div class="preparing">Готовим награду…</div>
    <button id="leave" aria-label="Закрыть награждение" autofocus>${glyph('cross')}</button>
    <div class="player-controls">
      <button id="again" aria-label="Повторить анимацию" title="Повторить анимацию">${glyph('repeat')}</button>
      <button id="finish" class="primary"></button>
      <button id="playback" title="Скорость анимации" aria-label="Скорость анимации">1×</button>
    </div>
    <div class="scene-foot"><span></span><div id="position"></div><span></span></div>
  </div>`;
  document.body.append(dialog);
  const q = (s) => dialog.querySelector(s);
  const canvas = q('canvas'),
    ctx = canvas.getContext('2d', { alpha: false });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let run = 0,
    frame,
    time = 0,
    active = null,
    queue = [],
    index = 0,
    select,
    speed = 1;
  let options = {},
    shown = false;
  const stop = () => {
    run++;
    cancelAnimationFrame(frame);
  };
  const last = () => index === queue.length - 1;
  const t = (ru, en) => (queue[0]?.english ? en : ru);
  const ending = () => (last() ? (options.mode === 'guest' ? t('Сохранить фигурку', 'Keep piece') : t('К фигурке', 'View piece')) : t('Следующая фигурка', 'Next piece'));
  const endTime = () => duration(queue[index]);
  const controls = () => {
    q('#finish').disabled = !active && time < endTime();
    q('#finish').textContent = time < endTime() ? t('Пропустить', 'Skip') : ending();
    q('#again').disabled = !active;
    q('#playback').textContent = speed + '×';
    q('#playback').setAttribute('aria-label', t('Скорость анимации ', 'Playback speed ') + speed + '×');
    q('#position').textContent = queue.length > 1 ? `${index + 1} из ${queue.length}` : 'DuoChess';
  };
  // Отмечаем отдельно каждую фигурку, только когда игрок видит итоговый кадр.
  function acknowledge() {
    if (shown || !dialog.open || !active || document.hidden || time < endTime()) return;
    shown = true;
    options.onShown?.(queue[index]);
  }
  document.addEventListener('visibilitychange', acknowledge);
  function draw(t) {
    ctx.setTransform(canvas.width / 540, 0, 0, canvas.height / 702, 0, 0);
    paint(ctx, active, t, true);
    if (t >= endTime()) acknowledge();
  }
  function finishNow() {
    if (!active) return;
    stop();
    time = endTime();
    controls();
    if (active) draw(time);
    else showItem(true);
  }
  function play(start = 0) {
    stop();
    time = start;
    controls();
    draw(start);
    let previous;
    const tick = (now) => {
      const before = time;
      const elapsed = previous == null ? 0 : Math.max(0, now - previous);
      previous = now;
      DuoMesh.reportFrame(elapsed);
      time += (Math.min(elapsed, 100) / 1000) * speed;
      draw(time);
      if (before < endTime() && time >= endTime()) controls();
      if (time < endTime()) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  async function showItem(still) {
    q('.preparing').textContent = t('Готовим награду…', 'Preparing award…');
    stop();
    const token = run,
      item = queue[index];
    active = null;
    time = 0;
    shown = false;
    q('#reward-name').textContent = heading(item) + ' · ' + item.name;
    q('#leave').setAttribute('aria-label', t('Закрыть награждение', 'Close award'));
    q('#again').title = t('Повторить анимацию', 'Replay animation');
    q('#again').setAttribute('aria-label', q('#again').title);
    q('#playback').title = t('Скорость анимации', 'Playback speed');
    q('#reward-info').textContent = [item.rarity, item.metal, ...facts(item)].join('. ');
    const theme = themes[item.tier];
    dialog.style.setProperty('--tone', theme.accent);
    dialog.style.setProperty('--deep', theme.deep);
    dialog.classList.add('loading');
    controls();
    try {
      const loaded = await prepare(item);
      if (token !== run || !dialog.open) return;
      active = loaded;
      dialog.classList.remove('loading');
      // Пока грузилась модель, игрок мог включить уменьшение движения.
      if (still ?? reduce.matches) finishNow();
      else play();
    } catch {
      if (token !== run) return;
      q('.preparing').textContent = '«' + item.name + '»';
      time = 5;
      controls();
    }
  }
  q('#playback').onclick = () => {
    speed = speed === 1 ? 2 : 1;
    if (active && time < endTime()) play(time);
    else controls();
  };
  q('#again').onclick = () => (active ? play() : showItem(false));
  q('#finish').onclick = () => {
    if (time < endTime()) return finishNow();
    if (!last()) {
      index++;
      showItem();
      return;
    }
    dialog.close();
    select();
  };
  q('#leave').onclick = () => dialog.close();
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    stop();
    active = null;
  });
  reduce.addEventListener('change', () => {
    if (dialog.open && reduce.matches) finishNow();
  });
  function show(items, done, settings = {}) {
    if (!items.length || dialog.open) return;
    options = settings;
    queue = items;
    index = 0;
    select = done;
    speed = 1;
    q('.preparing').textContent = t('Готовим награду…', 'Preparing award…');
    const width = Math.min(540, innerWidth - 24, (innerHeight - 26) * 0.65);
    const density = Math.min(2, Math.max(devicePixelRatio, 1.25));
    canvas.width = Math.max(540, Math.round((width * density) / 10) * 10);
    canvas.height = canvas.width * 1.3;
    if (!dialog.open) dialog.showModal();
    showItem();
  }
  return { show, close: () => dialog.close() };
})();

export default Ceremony;
