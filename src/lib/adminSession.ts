// Strictly in-memory Admin & Staff Portal session store (never persisted to localStorage or sessionStorage)
import { getCsrfHeaders } from './csrf';

export interface ActiveAdminProfile {
  adminId: string;
  userId?: string;
  fullName: string;
  staffRole: 'super_admin' | 'operations' | 'accounts' | 'catalog';
  allowedTabs: string[];
  isPrimaryOwner?: boolean;
}

let activeAdminToken: string | null = null;
let activeAdminExpiresAt = 0;
let activeAdminProfile: ActiveAdminProfile | null = null;
const listeners = new Set<() => void>();

export function getAdminToken(): string | null {
  if (!activeAdminToken) return null;
  if (activeAdminExpiresAt && Date.now() >= activeAdminExpiresAt) {
    activeAdminToken = null;
    activeAdminExpiresAt = 0;
    activeAdminProfile = null;
    notifyListeners();
    return null;
  }
  return activeAdminToken;
}

export function getAdminProfile(): ActiveAdminProfile | null {
  if (!getAdminToken()) return null;
  return activeAdminProfile;
}

export function setAdminProfile(profile: ActiveAdminProfile | null): void {
  activeAdminProfile = profile;
  notifyListeners();
}

export function hasActiveAdminToken(): boolean {
  return Boolean(getAdminToken());
}

export function setAdminToken(
  token: string | null,
  expiresAt?: number,
  profile?: ActiveAdminProfile | null
): void {
  activeAdminToken = token ? String(token).trim() : null;
  activeAdminExpiresAt = expiresAt ? Number(expiresAt) : Date.now() + 8 * 60 * 60 * 1000;
  if (profile !== undefined) {
    activeAdminProfile = profile;
  }
  notifyListeners();
}

export function clearAdminToken(): void {
  activeAdminToken = null;
  activeAdminExpiresAt = 0;
  activeAdminProfile = null;
  notifyListeners();
}

export function getAdminAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const base = getCsrfHeaders(extra);
  const token = getAdminToken();
  if (!token) return base;
  return {
    ...base,
    Authorization: `Bearer ${token}`
  };
}

/**
 * Async variant that also attaches the active Firebase Auth ID token (`X-Firebase-Id-Token`)
 * so Netlify serverless proxy functions can cryptographically verify the signed-in Admin.
 */
export async function getAdminAuthHeadersAsync(
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers = getAdminAuthHeaders(extra);
  try {
    const { adminAuth } = await import('./firebase');
    const user = adminAuth?.currentUser;
    if (user) {
      const idToken = await user.getIdToken();
      if (idToken) {
        headers['X-Firebase-Id-Token'] = idToken;
        if (!headers.Authorization || headers.Authorization.includes('firebase_direct_mfa:')) {
          headers.Authorization = `Bearer ${idToken}`;
        }
      }
    }
  } catch {
    // Keep existing headers if Firebase Auth is unavailable
  }
  return headers;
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
