// Strictly in-memory Admin Portal session store (never persisted to localStorage or sessionStorage)

let activeAdminToken: string | null = null;
let activeAdminExpiresAt = 0;
const listeners = new Set<() => void>();

export function getAdminToken(): string | null {
  if (!activeAdminToken) return null;
  if (activeAdminExpiresAt && Date.now() >= activeAdminExpiresAt) {
    activeAdminToken = null;
    activeAdminExpiresAt = 0;
    notifyListeners();
    return null;
  }
  return activeAdminToken;
}

export function hasActiveAdminToken(): boolean {
  return Boolean(getAdminToken());
}

export function setAdminToken(token: string | null, expiresAt?: number): void {
  activeAdminToken = token ? String(token).trim() : null;
  activeAdminExpiresAt = expiresAt ? Number(expiresAt) : Date.now() + 8 * 60 * 60 * 1000;
  notifyListeners();
}

export function clearAdminToken(): void {
  activeAdminToken = null;
  activeAdminExpiresAt = 0;
  notifyListeners();
}

export function getAdminAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getAdminToken();
  if (!token) return { ...extra };
  return {
    ...extra,
    Authorization: `Bearer ${token}`
  };
}

export function subscribeAdminSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore listener errors
    }
  }
}
