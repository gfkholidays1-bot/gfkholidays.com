import crypto from 'crypto';
import firebaseConfig from '../../firebase-applet-config.json';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const PRIMARY_OWNER_EMAIL = 'isveenkaur07@gmail.com';

interface CachedCerts {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let cachedGoogleCerts: CachedCerts | null = null;
const verifiedAdminEmailCache = new Map<string, { allowed: boolean; expiresAtMs: number }>();

function decodeBase64Url(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && cachedGoogleCerts && cachedGoogleCerts.expiresAtMs > Date.now() + 30_000) {
    return cachedGoogleCerts.certs;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(GOOGLE_CERTS_URL, {
      method: 'GET',
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch Google public certificates (HTTP ${res.status})`);
    }
    const certs = (await res.json()) as Record<string, string>;
    const cc = String(res.headers.get('cache-control') || '');
    const maxAgeMatch = cc.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.max(300, Math.min(21600, Number(maxAgeMatch[1]))) : 3600;
    cachedGoogleCerts = {
      certs,
      expiresAtMs: Date.now() + maxAgeSec * 1000
    };
    return certs;
  } finally {
    clearTimeout(timeout);
  }
}

export interface VerifiedFirebaseAdminCaller {
  uid: string;
  email: string;
  isPrimaryOwner: boolean;
}

function getEnvAuthorizedEmails(): Set<string> {
  const set = new Set<string>([PRIMARY_OWNER_EMAIL]);
  const raw = String(process.env.ADMIN_GOOGLE_EMAILS || '').trim();
  if (raw) {
    for (const entry of raw.split(',')) {
      const clean = entry.trim().toLowerCase();
      if (clean && clean.includes('@')) set.add(clean);
    }
  }
  return set;
}

async function checkFirestoreAdminMembership(email: string, idToken: string): Promise<boolean> {
  const cached = verifiedAdminEmailCache.get(email);
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.allowed;
  }

  const projectId = (process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId || '').trim();
  const databaseId = (
    process.env.FIREBASE_FIRESTORE_DATABASE_ID ||
    firebaseConfig.firestoreDatabaseId ||
    '(default)'
  ).trim();
  if (!projectId) return false;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/admin_users/${encodeURIComponent(email)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json'
      },
      signal: controller.signal
    });
    if (!res.ok) {
      verifiedAdminEmailCache.set(email, { allowed: false, expiresAtMs: Date.now() + 30_000 });
      return false;
    }
    const doc: any = await res.json().catch(() => null);
    const active = doc?.fields?.active?.booleanValue === true;
    verifiedAdminEmailCache.set(email, { allowed: active, expiresAtMs: Date.now() + 120_000 });
    return active;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256 against Google's public x509 certs)
 * and confirms the verified email is an authorized GFK Holidays Admin.
 * Works identically on Netlify Functions and Express with zero IAM / Admin SDK dependency.
 */
export async function verifyFirebaseAdminIdToken(
  rawToken: string | null | undefined
): Promise<VerifiedFirebaseAdminCaller | null> {
  const token = String(rawToken || '').trim();
  if (!token || token.length > 8192) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8'));
    const payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8'));
    if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid) {
      return null;
    }

    const projectId = (process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId || '').trim();
    if (!projectId) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload?.aud !== projectId ||
      payload?.iss !== `https://securetoken.google.com/${projectId}` ||
      typeof payload?.sub !== 'string' ||
      !payload.sub ||
      typeof payload?.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload?.iat !== 'number' ||
      payload.iat > nowSec + 300
    ) {
      return null;
    }

    if (payload.email_verified !== true || typeof payload.email !== 'string') {
      return null;
    }

    let certs = await fetchGooglePublicCerts(false);
    let certPem = certs[header.kid];
    if (!certPem) {
      certs = await fetchGooglePublicCerts(true);
      certPem = certs[header.kid];
    }
    if (!certPem) return null;

    const signedData = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    const signature = decodeBase64Url(parts[2]);
    const verified = crypto.verify('RSA-SHA256', signedData, certPem, signature);
    if (!verified) return null;

    const email = payload.email.trim().toLowerCase();
    const envAllowed = getEnvAuthorizedEmails();
    if (envAllowed.has(email)) {
      return {
        uid: payload.sub,
        email,
        isPrimaryOwner: email === PRIMARY_OWNER_EMAIL
      };
    }

    const memberAllowed = await checkFirestoreAdminMembership(email, token);
    if (!memberAllowed) return null;

    return {
      uid: payload.sub,
      email,
      isPrimaryOwner: false
    };
  } catch {
    return null;
  }
}
