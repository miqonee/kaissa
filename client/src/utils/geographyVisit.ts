// No network dependency for the lobby; no session identifier sent in a payload.
let pending = false;
let last = -Infinity;
export function recordLobbyVisit(): void {
  if (pending || Date.now() - last < 30 * 60 * 1000) return;
  pending = true;
  void fetch('/api/geography/visit', {
    method: 'POST', credentials: 'same-origin', headers: { 'X-Duochess-Visit': '1' }, keepalive: true,
  }).then(res => { if (res.ok) last = Date.now(); }).catch(() => {}).finally(() => { pending = false; });
}
