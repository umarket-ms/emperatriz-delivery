/**
 * Utilidades para fallos de red / backend caído.
 *
 * Cuando el backend se reinicia (o el celular pierde conexión) los fetch
 * fallan con mensajes como `fetch failed: java.net.ConnectException: Failed
 * to connect to /192.168...`. Son errores ESPERADOS: no deben pintarse como
 * `console.error` con stack trace ni repetirse en cada ciclo de polling.
 */

const NETWORK_PATTERNS = [
  /fetch failed/i,
  /network request failed/i,
  /failed to connect/i,
  /connectexception/i,
  /econnrefused/i,
  /timed?\s?out/i,
  /aborted/i,
];

export function isNetworkError(error: unknown): boolean {
  if (!error) return false;
  const message = error instanceof Error ? error.message : String(error);
  return NETWORK_PATTERNS.some((pattern) => pattern.test(message));
}

/** Mensaje corto, sin stack trace, para logs de_red. */
export function shortErrorMessage(error: unknown, max = 160): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  return raw.length > max ? `${raw.slice(0, max)}…` : raw;
}

const lastLoggedAt = new Map<string, number>();

/**
 * Registra un aviso como máximo una vez por ventana de tiempo.
 * La clave separa subsistemas (tokenManager, AuthContext, EventStream…).
 */
export function logNetworkOnce(
  key: string,
  message: string,
  intervalMs = 30_000,
): void {
  const now = Date.now();
  const last = lastLoggedAt.get(key) ?? 0;
  if (now - last < intervalMs) return;
  lastLoggedAt.set(key, now);
  console.warn(message);
}
