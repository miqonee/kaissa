import type { FeedbackEvent } from 'shared';
import { accountApi } from '../api/rest';

const recorded = new Map<string, string>();

// Only an event name in the body. The server checks the account and UTC
// day independently, including on reload or in a second tab.
export async function trackFeedback(playerId: number, event: FeedbackEvent) {
  const day = new Date().toISOString().slice(0, 10);
  const key = playerId + ':' + event;
  if (event !== 'attempt') {
    if (recorded.get(key) === day) return;
    recorded.set(key, day);
  }
  try {
    await accountApi(playerId, { keepalive: true }).post('/api/feedback/usage', { event });
  } catch {
    if (recorded.get(key) === day) recorded.delete(key);
  }
}

export function observeFeedbackButton(button: HTMLButtonElement, playerId: number) {
  let observer: IntersectionObserver | undefined;
  let retry: number | undefined;
  let intersecting = typeof IntersectionObserver === 'undefined';
  let stopped = false;
  function stop() {
    stopped = true;
    clearTimeout(retry);
    observer?.disconnect();
    document.removeEventListener('visibilitychange', check);
  }
  function check() {
    clearTimeout(retry);
    if (stopped || !intersecting || document.hidden || !button.isConnected) return;
    const box = button.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    // Intersection alone also fires behind a modal or an opaque overlay.
    if (!box.width || !box.height || !button.contains(top) ||
        button.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) {
      retry = window.setTimeout(check, 1000);
      return;
    }
    stop();
    void trackFeedback(playerId, 'shown');
  }
  document.addEventListener('visibilitychange', check);
  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(entries => {
      const last = entries[entries.length - 1];
      intersecting = last.isIntersecting && last.intersectionRatio >= 0.5;
      check();
    }, { threshold: 0.5 });
    observer.observe(button);
  } else check();
  return stop;
}
