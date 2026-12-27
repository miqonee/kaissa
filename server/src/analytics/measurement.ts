import { env } from '../env.js';

export const origins = new Set(['https://duochess.ru', 'https://www.duochess.ru']);
export const publicAnalyticsEnabled = process.env.NODE_ENV === 'production' && Boolean(env.metricaMeasurementToken);

export async function sendMeasurement(body: URLSearchParams) {
  const response = await fetch('https://mc.yandex.ru/collect', {
    method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(3000),
  });
  try { await response.body?.cancel(); } catch { /* No response data is needed. */ }
  return response.ok;
}
