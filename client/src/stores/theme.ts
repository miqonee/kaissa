import { defineStore } from 'pinia';
import { ref } from 'vue';

export type Theme = 'dark' | 'light';

export const useThemeStore = defineStore('theme', () => {
  // index.html resolves the preference before the first paint.
  const current = ref<Theme>(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

  function applyTheme(t: Theme) {
    current.value = t;
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('kaissa_theme', t); } catch { /* The theme still works for this page. */ }
  }

  function toggle() {
    applyTheme(current.value === 'dark' ? 'light' : 'dark');
  }

  return { current, toggle, applyTheme };
});
