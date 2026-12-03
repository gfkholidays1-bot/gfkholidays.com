import { useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth, logOut as firebaseLogOut } from './firebase';

const BLOCKED_ADMIN_EMAIL = 'isveenkaur07@gmail.com';

function isBlockedAdminAccountEmail(email?: string | null): boolean {
  return String(email || '').trim().toLowerCase() === BLOCKED_ADMIN_EMAIL;
}

export interface CustomerSessionState {
  email: string;
  displayName?: string;
  photoURL?: string;
  method: 'google' | 'email_otp';
  otpToken?: string;
  expiresAt?: number;
}

const SESSION_EVENT = 'gfk_customer_session_changed';

// Strictly in-memory session storage for Email OTP tokens (never persisted in localStorage)
let memoryOtpSession: CustomerSessionState | null = null;
let firebaseUserSnapshot: User | null = null;

function buildCurrentSession(): CustomerSessionState | null {
  if (memoryOtpSession) {
    if (
      (memoryOtpSession.expiresAt && Date.now() >= memoryOtpSession.expiresAt) ||
      isBlockedAdminAccountEmail(memoryOtpSession.email)
    ) {
      memoryOtpSession = null;
    } else {
      return memoryOtpSession;
    }
  }
  if (
    firebaseUserSnapshot &&
    firebaseUserSnapshot.email &&
    !isBlockedAdminAccountEmail(firebaseUserSnapshot.email)
  ) {
    return {
      email: firebaseUserSnapshot.email.trim().toLowerCase(),
      displayName: firebaseUserSnapshot.displayName || undefined,
      photoURL: firebaseUserSnapshot.photoURL || undefined,
      method: 'google'
    };
  }
  return null;
}

function notifySessionListeners() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SESSION_EVENT));
  }
}

let authListenerAttached = false;
function ensureFirebaseAuthSync() {
  if (authListenerAttached || typeof window === 'undefined') return;
  authListenerAttached = true;
  try {
    onAuthStateChanged(auth, (user) => {
      if (user && isBlockedAdminAccountEmail(user.email)) {
        // Self-heal any device that previously persisted the owner's admin Google sign-in
        firebaseUserSnapshot = null;
        void firebaseLogOut().catch(() => {});
        notifySessionListeners();
        return;
      }
      firebaseUserSnapshot = user;
      notifySessionListeners();
    });
  } catch {
    // Ignore if Firebase Auth isn't initialized yet
  }
}

export function setCustomerOtpSession(params: {
  email: string;
  token: string;
  expiresAt?: number;
  displayName?: string;
}): void {
  const cleanEmail = String(params.email || '').trim().toLowerCase();
  const cleanToken = String(params.token || '').trim();
  if (!cleanEmail || !cleanToken) return;
  memoryOtpSession = {
    email: cleanEmail,
    displayName: params.displayName || cleanEmail.split('@')[0],
    method: 'email_otp',
    otpToken: cleanToken,
    expiresAt: params.expiresAt || Date.now() + 24 * 60 * 60 * 1000
  };
  notifySessionListeners();
}

export function getCustomerSession(): CustomerSessionState | null {
  ensureFirebaseAuthSync();
  return buildCurrentSession();
}

export async function clearCustomerSession(): Promise<void> {
  memoryOtpSession = null;
  if (auth.currentUser) {
    try {
      await firebaseLogOut();
    } catch {
      // Ignore sign-out errors
    }
  }
  firebaseUserSnapshot = null;
  notifySessionListeners();
}

/**
 * Returns Bearer authorization headers for authenticated customer API routes
 * (`/api/customer/bookings`, `/api/reviews/eligible`, `/api/reviews/submit`).
 */
export async function getCustomerAuthHeaders(
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const session = getCustomerSession();
  if (!session) return { ...extra };

  if (session.method === 'email_otp' && session.otpToken) {
    return {
      ...extra,
      Authorization: `Bearer ${session.otpToken}`,
      'X-Customer-Auth-Type': 'email_otp'
    };
  }

  if (session.method === 'google' && auth.currentUser) {
    try {
      const idToken = await auth.currentUser.getIdToken();
      if (idToken) {
        return {
          ...extra,
          Authorization: `Bearer ${idToken}`,
          'X-Customer-Auth-Type': 'firebase'
        };
      }
    } catch {
      // Fall through without auth header
    }
  }
  return { ...extra };
}

export function useCustomerSession(): CustomerSessionState | null {
  const [session, setSession] = useState<CustomerSessionState | null>(() => getCustomerSession());

  useEffect(() => {
    ensureFirebaseAuthSync();
    setSession(buildCurrentSession());
    const onChange = () => setSession(buildCurrentSession());
    window.addEventListener(SESSION_EVENT, onChange);
    return () => window.removeEventListener(SESSION_EVENT, onChange);
  }, []);

  return session;
}
