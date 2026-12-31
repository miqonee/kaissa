// Frontend-only QA against a local Vite server, with deterministic read-only API fixtures.
import assert from 'node:assert/strict';
import { GAME_MODES as modes, isCrazyhouse } from 'shared';
import { mkdir } from 'node:fs/promises';
const base = process.env.KAISSA_TEST_BASE_URL ?? '';
assert(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base), 'Use a local preview server');
const { chromium } = await import(process.env.KAISSA_PLAYWRIGHT_MODULE ?? 'playwright');
const output = process.env.KAISSA_QA_OUTPUT ?? '/tmp/kaissa-quick-previews';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.KAISSA_CHROMIUM_PATH ? { executablePath: process.env.KAISSA_CHROMIUM_PATH } : {}) });
const errors = [], writes = [];
async function checkHomeAlignment(page) {
  const offsets = await page.evaluate(async () => {
    await document.fonts.ready;
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const header = box('.topbar-inner');
    const play = box('.play-panel');
    const heading = box('.open-tables-head');
    const title = box('#open-lobbies-heading');
    const panel = box('.tables-panel');
    const tables = box('.tables-body');
    const create = box('.table-create-actions button');
    const join = box('.join-by-code');
    const empty = document.querySelector('.empty-tables')?.getBoundingClientRect();
    const live = box('.live-col .panel-head');
    const modes = box('.mode-options');
    const action = box('.quick-action');
    return {
      left: play.left - header.left,
      right: play.right - header.right,
      footer: box('.footer-bottom-inner').left - header.left,
      columns: live.left > heading.left ? live.top - heading.top : 0,
      horizontalModes: modes.width ? modes.height - action.height : 0,
      // On very narrow screens the code link wraps below the heading.
      headerInsets: join.top >= title.bottom ? title.left - join.left : title.left - heading.left - (heading.right - join.right),
      joinHeight: join.height - Math.max(action.height, 44),
      createHeight: create.height - action.height,
      createCenter: (create.left + create.right - tables.left - tables.right) / 2,
      emptyHeight: empty && live.left > heading.left ? panel.height - panel.width * 5 / 8 : 0,
      emptyCenter: empty ? (empty.top - tables.top) - (tables.bottom - create.bottom) : 0,
    };
  });
  assert(Object.values(offsets).every(offset => Math.abs(offset) <= 1), JSON.stringify(offsets));
}
try {
  for (const touch of [false, true]) {
    const context = await browser.newContext({ hasTouch: touch, isMobile: touch });
    // Restrict fixtures to the API so Vite can serve /src/api/*.ts modules.
    await context.route(`${base}/api/**`, route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      // The home page records a visit on mount, independently of the preview.
      if (path === '/api/geography/visit' && request.method() === 'POST') return route.fulfill({ status: 204 });
      if (request.method() !== 'GET') writes.push(request.url());
      const body = path === '/api/lobbies' ? { lobbies: modes.map(mode => ({ id: mode, mode, isAuto: true, players: [], timeControl: { kind: 'none' } })) } : path === '/api/auth/me' ? { user: null } : {};
      return route.fulfill({ json: body });
    });
    await context.route('**/socket.io/**', route => route.abort());
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    for (const locale of ['ru', 'en']) {
      for (const width of touch ? [320, 390, 768, 1440] : [320, 390, 768, 1080, 1101, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`${base}/?lang=${locale}`);
        await page.locator('.quick-action:not(:disabled)').waitFor();
        await checkHomeAlignment(page);
        for (const theme of ['light', 'dark']) {
          await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), theme);
          for (const mode of modes) {
            const select = page.locator('.mode-select');
            if (isCrazyhouse(mode)) {
              const before = await page.locator('.quick-action').getAttribute('aria-label');
              if (await select.isVisible()) await select.selectOption('crazyhouse');
              else await page.locator('.house-trigger').hover();
              await page.locator(`.quick-mode-preview [data-format="${mode}"]`).waitFor();
              assert.equal(await page.locator('.quick-action').getAttribute('aria-label'), before, 'opening Crazyhouse does not select a format');
            } else if (await select.isVisible()) {
              await select.selectOption(mode);
              await page.locator('.quick-preview-trigger').click();
            } else {
              const before = await page.locator('.mode-choice.selected input').inputValue();
              await page.locator(`.mode-choice:has(input[value="${mode}"])`).hover();
              await page.locator(`.quick-mode-preview .mode-preview.${mode}`).waitFor();
              assert.equal(await page.locator('.mode-choice.selected input').inputValue(), before, 'hover does not select');
            }
            const card = page.locator('.quick-mode-preview'); await card.waitFor();
            if (isCrazyhouse(mode)) assert.equal(await card.locator('.format-choice').count(), 2);
            else assert(await card.locator(`.mode-preview.${mode}`).isVisible());
            const geometry = await card.evaluate(el => {
              const rect = el.getBoundingClientRect();
              return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: innerWidth, height: innerHeight,
                overflow: document.documentElement.scrollWidth > innerWidth + 1,
                boards: [...el.querySelectorAll('.mode-preview svg, .format-board')].map(svg => { const b = svg.getBoundingClientRect(); return { left: b.left, right: b.right, width: b.width }; }) };
            });
            assert(!geometry.overflow && geometry.left >= 0 && geometry.right <= geometry.width + 1 && geometry.top >= 0 && geometry.bottom <= geometry.height + 1, JSON.stringify(geometry));
            if (mode === 'duo-clash' || isCrazyhouse(mode)) assert.equal(geometry.boards.length, 2);
            assert(geometry.boards.length && geometry.boards.every(b => b.width > 0 && b.left >= geometry.left && b.right <= geometry.right + 1), `${mode}: board overflow`);
            if (mode === 'double' && locale === 'ru' && [390, 1440].includes(width)) await page.screenshot({ path: `${output}/${touch ? 'touch' : 'mouse'}-${width}-${theme}.png` });
            if (touch) await card.locator('.quick-preview-close').click(); else await page.keyboard.press('Escape');
            await card.waitFor({ state: 'hidden' });
            await page.mouse.move(0, 0);
          }
        }
      }
    }
    if (!touch) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(base); await page.locator('.quick-action:not(:disabled)').waitFor();
      await page.locator('.quick-rules').focus(); await page.keyboard.press('Tab');
      await page.locator('.quick-mode-preview').waitFor();
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('.mode-choice.selected input').inputValue(), await page.locator('.mode-choice input').nth(1).inputValue());
      await page.keyboard.press('Escape'); await page.locator('.quick-mode-preview').waitFor({ state: 'hidden' });
      // Repeated hover can be entered without flickering; resize hides stale radio anchors.
      await page.locator('.mode-choice:has(input[value="bughouse"])').hover();
      await page.locator('.quick-mode-preview').waitFor(); await page.locator('.quick-mode-preview').hover();
      await page.waitForTimeout(250); assert(await page.locator('.quick-mode-preview').isVisible());
      await page.setViewportSize({ width: 390, height: 900 }); await page.locator('.quick-mode-preview').waitFor({ state: 'hidden' });
    }
    await context.close();
  }
  assert.deepEqual(writes, [], 'Preview must not start/join a game');
  assert.deepEqual(errors, []);
  console.log(`PASS: ${modes.length} modes, RU/EN, light/dark, mouse/touch, 320–1440px, keyboard, dismissal, resize, alignment, geometry and no game writes.`);
} finally { await browser.close(); }
