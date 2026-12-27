/** Keep status codes available to callers: a network failure is not a sign-out. */
export class ApiError extends Error {
  constructor(message: string, public status = 0, public code?: string, public revision?: string) { super(message); this.name = 'ApiError'; }
}
type PostOptions = { headers?: Record<string, string>; keepalive?: boolean };
async function request<T>(method: string, url: string, body?: unknown, expectedPlayer?: number, options?: PostOptions): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      method, credentials: 'include', signal: controller.signal,
      keepalive: options?.keepalive,
      headers: {
        ...options?.headers,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(expectedPlayer !== undefined ? { 'X-DuoChess-Player': String(expectedPlayer) } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try { data = text ? JSON.parse(text) : {}; }
    catch { throw new ApiError('Сервер временно недоступен. Попробуйте ещё раз', res.status); }
    if (!res.ok) throw new ApiError(typeof data.error === 'string' ? data.error : `Ошибка ${res.status}`, res.status, typeof data.code === 'string' ? data.code : undefined, typeof data.revision === 'string' ? data.revision : undefined);
    return data as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(controller.signal.aborted ? 'Сервер не ответил вовремя. Попробуйте ещё раз' : 'Нет связи с сервером. Проверьте соединение');
  } finally { clearTimeout(timer); }
}
export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body: unknown, expectedPlayer?: number) => request<T>('POST', url, body, expectedPlayer),
  delete: <T>(url: string) => request<T>('DELETE', url),
};

/** A private view must not silently switch accounts if a different tab signs in. */
export const accountApi = (playerId: number, options?: PostOptions) => ({
  get: <T>(url: string) => request<T>('GET', url, undefined, playerId),
  post: <T>(url: string, body: unknown) => request<T>('POST', url, body, playerId, options),
});
