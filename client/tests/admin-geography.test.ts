// @vitest-environment jsdom
import { createApp, nextTick } from 'vue';
import { createPinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/rest';
import AdminGeography from '../src/components/AdminGeography.vue';

const usa = new Intl.DisplayNames(['ru'], { type: 'region' }).of('US')!;
const data = {
  enabled: true, from: '2026-11-24', through: '2026-11-30',
  countries: [{ country: 'RU', visits: 8, starts: 2 }, { country: 'US', visits: 10, starts: 3 },
    { country: 'ZZ', visits: 1, starts: 1 }],
};

describe('admin geography', () => {
  it('shows per-period, per-metric counts and never draws a country for Unknown', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue(data);
    const host = document.createElement('div');
    document.body.append(host);
    const app = createApp(AdminGeography, { refresh: 0 }).use(createPinia());
    try {
      app.mount(host);
      await vi.waitFor(() => expect(host.querySelector('table tbody')?.textContent).toContain(usa + '3'));
      expect(get).toHaveBeenLastCalledWith('/api/admin/geography?days=30');
      expect(host.querySelector('.geo-totals')?.textContent).toContain('Всего участий 6');
      expect(host.textContent).toContain('Реванш считается снова');
      const land = host.querySelector('.geo-land')?.getAttribute('d') ?? '';
      expect(land).toMatch(/^(M\d+ \d+(?:[hv]-?\d+)+Z)+$/);
      expect(host.querySelectorAll('.geo-map pattern circle')).toHaveLength(2);
      expect(host.querySelector('.geo-selected')).toBeNull();
      expect(host.querySelectorAll('.geo-heat')).toHaveLength(2);
      expect(host.querySelector('.geo-heat[data-country="ZZ"]')).toBeNull();
      const russia = host.querySelector('.geo-heat[data-country="RU"]')!;
      russia.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await nextTick();
      expect(host.querySelector('.geo-selected')?.getAttribute('d')).toBe(russia.getAttribute('d'));
      expect(host.querySelector('.geo-caption')?.textContent).toBe('Россия · 2');
      expect(host.querySelector('table tbody')?.textContent).toContain('Не определена1');
      const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text)!;
      button(usa).click();
      await nextTick();
      expect(host.querySelector('.geo-caption')?.textContent).toBe(usa + ' · 3');
      button('Визиты').click();
      await nextTick();
      expect(host.querySelector('table tbody')?.textContent).toContain(usa + '10');
      expect(host.querySelector('.geo-totals')?.textContent).toContain('Всего визитов 19');
      button('7 дней').click();
      await vi.waitFor(() => expect(get).toHaveBeenLastCalledWith('/api/admin/geography?days=7'));
      await vi.waitFor(() => expect(host.querySelector('table tbody')?.textContent).toContain('Россия8'));
    } finally {
      app.unmount(); host.remove(); get.mockRestore();
    }
  });
});
