import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { router } from './router';

import './styles/main.css';

const app = createApp(App);
app.use(createPinia()).use(router);

// Keep the public prerender in place until its async Home route shell is
// available. Mounting earlier briefly paints an empty main with a footer.
if (location.pathname === '/') {
  void router.isReady().then(() => {
    // A visitor can already use the native guide on a slow connection.
    const guide = '#app details.home-guide-disclosure';
    const wasOpen = document.querySelector<HTMLDetailsElement>(guide)?.open;
    app.mount('#app');
    if (wasOpen) document.querySelector(guide)?.setAttribute('open', '');
  }, (error: unknown) => {
    console.error(error);
    const preview = document.querySelector('#app .home-preview');
    if (preview) preview.classList.remove('starting');
    else app.mount('#app');
  });
} else {
  app.mount('#app');
}
