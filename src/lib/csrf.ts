// In-memory CSRF synchronizer token manager paired with server-issued HttpOnly session cookie.
// Uses explicit `apiFetch` wrapper rather than mutating getter-only `window.fetch`.
// Never stores security tokens in localStorage or sessionStorage.

const CSRF_ENDPOINT = '/api/csrf-token';
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let activeCsrfToken: string | null = null;
let activeCsrfExpiresAt = 0;
let inflightTokenRequest: Promise<string | null> | null = null;

export function getCsrfToken(): string | null {
  if (!activeCsrfToken) return null;
  if (activeCsrfExpiresAt && Date.now() >= activeCsrfExpiresAt - 60_000) {
    return null;
  }
  return activeCsrfToken;
}

export function setCsrfToken(token: string | null, expiresAt?: number): void {
  activeCsrfToken = token ? String(token).trim() : null;
  activeCsrfExpiresAt = expiresAt ? Number(expiresAt) : Date.now() + 12 * 60 * 60 * 1000;
}

export function clearCsrfToken(): void {
  activeCsrfToken = null;
  activeCsrfExpiresAt = 0;
}

export function getCsrfHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    ...extra,
    'X-Requested-With': 'XMLHttpRequest'
  };
  const token = getCsrfToken();
  if (token) {
    headers['X-CSRF-Token'] = token;
  }
  return headers;
}

export async function ensureCsrfToken(forceRefresh = false): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (!forceRefresh) {
    const existing = getCsrfToken();
    if (existing) return existing;
  }
  if (inflightTokenRequest && !forceRefresh) {
    return inflightTokenRequest;
  }

  const reqPromise = (async () => {
    try {
      const res = await fetch(CSRF_ENDPOINT, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'X-Requested-With': 'XMLHttpRequest'
        }
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (data?.ok && typeof data.csrfToken === 'string' && data.csrfToken.trim()) {
        setCsrfToken(data.csrfToken, data.expiresAt);
        return activeCsrfToken;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightTokenRequest = null;
    }
  })();

  inflightTokenRequest = reqPromise;
  return reqPromise;
}

function getRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return String(init.method).toUpperCase();
  if (typeof Request !== 'undefined' && input instanceof Request && input.method) {
    return String(input.method).toUpperCase();
  }
  return 'GET';
}

function mergeHeadersWithCsrf(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  token: string | null
): Headers {
  const headers = new Headers(
    init?.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined)
  );
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (token) {
    headers.set('X-CSRF-Token', token);
  }
  return headers;
}

/**
 * CSRF-aware fetch helper for same-origin `/api/*` requests:
 * 1. Sends `credentials: 'same-origin'` so the HttpOnly `gfk_sid` session cookie is included
 * 2. Ensures a valid session-bound `X-CSRF-Token` + `X-Requested-With` header on mutating methods
 * 3. Transparently refreshes the CSRF session once and retries if a server restart invalidated it
 */
export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const method = getRequestMethod(input, init);
  if (!MUTATING_METHODS.has(method)) {
    return fetch(input, {
      ...init,
      credentials: init?.credentials || 'same-origin'
    });
  }

  const token = await ensureCsrfToken(false);
  const headers = mergeHeadersWithCsrf(input, init, token);
  const response = await fetch(input, {
    ...init,
    credentials: init?.credentials || 'same-origin',
    headers
  });

  if (response.status === 403 && !(init?.body instanceof ReadableStream)) {
    try {
      const cloned = response.clone();
      const errBody = await cloned.json().catch(() => null);
      if (errBody?.code === 'CSRF_INVALID') {
        const freshToken = await ensureCsrfToken(true);
        if (freshToken) {
          const retryHeaders = mergeHeadersWithCsrf(input, init, freshToken);
          return fetch(input, {
            ...init,
            credentials: init?.credentials || 'same-origin',
            headers: retryHeaders
          });
        }
      }
    } catch {
      // Fall through to original 403 response
    }
  }

  return response;
}
