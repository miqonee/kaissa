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
  void router.isReady().then(() => app.mount('#app'), (error: unknown) => {
    // Preserve the previous recovery behavior if the initial route failed.
    console.error(error);
    app.mount('#app');
  });
} else {
  app.mount('#app');
}
