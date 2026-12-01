import crypto from 'crypto';
import type express from 'express';

const CSRF_COOKIE_NAME = 'gfk_sid';
const CSRF_HEADER_NAME = 'x-csrf-token';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const SESSION_TTL_SECONDS = Math.floor(SESSION_TTL_MS / 1000);
const MAX_ACTIVE_SESSIONS = 10_000;

interface CsrfSessionRecord {
  sid: string;
  csrfSecret: Buffer;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

// Per-process signing key derived from server secret (falls back to cryptographically random 32-byte key)
const COOKIE_SIGNING_KEY: Buffer =
  process.env.CSRF_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET
    ? crypto
        .createHash('sha256')
        .update(
          `csrf-cookie:${process.env.CSRF_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET}`
        )
        .digest()
    : crypto.randomBytes(32);

const sessionStore = new Map<string, CsrfSessionRecord>();

function pruneSessions() {
  const now = Date.now();
  for (const [sid, record] of sessionStore.entries()) {
    if (record.expiresAt <= now) {
      sessionStore.delete(sid);
    }
  }
  if (sessionStore.size > MAX_ACTIVE_SESSIONS) {
    const entries = Array.from(sessionStore.entries()).sort(
      (a, b) => a[1].lastSeenAt - b[1].lastSeenAt
    );
    const removeCount = sessionStore.size - MAX_ACTIVE_SESSIONS;
    for (let i = 0; i < removeCount; i++) {
      sessionStore.delete(entries[i][0]);
    }
  }
}

export function parseCookies(req: express.Request): Record<string, string> {
  const rawHeader = String(req.headers.cookie || '');
  const cookies: Record<string, string> = {};
  if (!rawHeader) return cookies;

  for (const part of rawHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(rawVal);
    } catch {
      cookies[name] = rawVal;
    }
  }
  return cookies;
}

function signSessionId(sid: string): string {
  const mac = crypto
    .createHmac('sha256', COOKIE_SIGNING_KEY)
    .update(sid)
    .digest('base64url');
  return `${sid}.${mac}`;
}

function verifySignedSessionId(cookieVal: string): string | null {
  const parts = String(cookieVal || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [sid, providedMac] = parts;
  if (!sid || !providedMac || sid.length < 16 || sid.length > 128) return null;

  const expectedMac = crypto
    .createHmac('sha256', COOKIE_SIGNING_KEY)
    .update(sid)
    .digest('base64url');
  const providedBuf = Buffer.from(providedMac, 'utf-8');
  const expectedBuf = Buffer.from(expectedMac, 'utf-8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }
  return sid;
}

function isHttpsRequest(req: express.Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;
  if (req.secure) return true;
  const origin = String(req.headers.origin || '').trim().toLowerCase();
  if (origin.startsWith('https://')) return true;
  const referer = String(req.headers.referer || '').trim().toLowerCase();
  if (referer.startsWith('https://')) return true;
  const effectiveHost = getEffectiveRequestHost(req).split(':')[0].toLowerCase();
  if (effectiveHost.endsWith('.run.app') || effectiveHost.endsWith('.gfkholidays.com')) return true;
  return false;
}

function buildSetCookieHeader(
  signedValue: string,
  maxAgeSeconds: number,
  req: express.Request
): string {
  const secure = isHttpsRequest(req);
  if (secure) {
    // Emit Partitioned SameSite=None Secure HttpOnly directly so embedded HTTPS iframes accept the cookie
    return `${CSRF_COOKIE_NAME}=${encodeURIComponent(
      signedValue
    )}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`;
  }
  // Local plain-HTTP dev/test fallback (keeps HttpOnly + SameSite=Strict without breaking http://localhost)
  return `${CSRF_COOKIE_NAME}=${encodeURIComponent(
    signedValue
  )}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}

function createNewSession(): CsrfSessionRecord {
  pruneSessions();
  const now = Date.now();
  const sid = crypto.randomBytes(24).toString('base64url');
  const record: CsrfSessionRecord = {
    sid,
    csrfSecret: crypto.randomBytes(32),
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + SESSION_TTL_MS
  };
  sessionStore.set(sid, record);
  return record;
}

function getActiveSessionFromRequest(req: express.Request): CsrfSessionRecord | null {
  const cookies = parseCookies(req);
  const rawCookie = cookies[CSRF_COOKIE_NAME];
  if (!rawCookie) return null;

  const sid = verifySignedSessionId(rawCookie);
  if (!sid) return null;

  const record = sessionStore.get(sid);
  if (!record) return null;
  if (record.expiresAt <= Date.now()) {
    sessionStore.delete(sid);
    return null;
  }
  record.lastSeenAt = Date.now();
  return record;
}

/**
 * Generates a per-issuance masked Synchronizer Token cryptographically bound to the server-side session.
 * Format: <nonce>.<HMAC-SHA256(session.csrfSecret, sid + ":" + nonce)>
 */
function issueBoundCsrfToken(session: CsrfSessionRecord): string {
  const nonce = crypto.randomBytes(16).toString('base64url');
  const mac = crypto
    .createHmac('sha256', session.csrfSecret)
    .update(`${session.sid}:${nonce}`)
    .digest('base64url');
  return `${nonce}.${mac}`;
}

function verifyBoundCsrfToken(session: CsrfSessionRecord, token: string): boolean {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2) return false;
  const [nonce, providedMac] = parts;
  if (!nonce || !providedMac || nonce.length < 12 || nonce.length > 64) return false;

  const expectedMac = crypto
    .createHmac('sha256', session.csrfSecret)
    .update(`${session.sid}:${nonce}`)
    .digest('base64url');

  const providedBuf = Buffer.from(providedMac, 'utf-8');
  const expectedBuf = Buffer.from(expectedMac, 'utf-8');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Ensures the client has an active HttpOnly session cookie and returns a bound CSRF token.
 */
export function ensureCsrfSession(
  req: express.Request,
  res: express.Response
): { csrfToken: string; expiresAt: number } {
  let session = getActiveSessionFromRequest(req);
  if (!session) {
    session = createNewSession();
    res.append(
      'Set-Cookie',
      buildSetCookieHeader(signSessionId(session.sid), SESSION_TTL_SECONDS, req)
    );
  }
  return {
    csrfToken: issueBoundCsrfToken(session),
    expiresAt: session.expiresAt
  };
}

/**
 * Rotates the server-side session ID & CSRF secret (used on Admin login/setup to prevent session fixation).
 */
export function rotateCsrfSession(
  req: express.Request,
  res: express.Response
): { csrfToken: string; expiresAt: number } {
  const existing = getActiveSessionFromRequest(req);
  if (existing) {
    sessionStore.delete(existing.sid);
  }
  const fresh = createNewSession();
  res.append(
    'Set-Cookie',
    buildSetCookieHeader(signSessionId(fresh.sid), SESSION_TTL_SECONDS, req)
  );
  return {
    csrfToken: issueBoundCsrfToken(fresh),
    expiresAt: fresh.expiresAt
  };
}

/**
 * Invalidates the server-side CSRF session and clears the HttpOnly session cookie (used on Admin logout).
 */
export function clearCsrfSession(req: express.Request, res: express.Response): void {
  const existing = getActiveSessionFromRequest(req);
  if (existing) {
    sessionStore.delete(existing.sid);
  }
  res.append('Set-Cookie', buildSetCookieHeader('', 0, req));
}

export interface CsrfMiddlewareOptions {
  isAllowedOrigin: (rawOrigin: string, reqHost?: string) => boolean;
  exemptPaths?: string[];
}

export function getEffectiveRequestHost(req: express.Request): string {
  const forwardedHost = String(req.headers['x-forwarded-host'] || '')
    .split(',')[0]
    .trim();
  return forwardedHost || String(req.headers.host || '').trim();
}

export function requireCsrfProtection(options: CsrfMiddlewareOptions): express.RequestHandler {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  const exemptSet = new Set(options.exemptPaths || []);

  return (req, res, next) => {
    if (safeMethods.has(req.method.toUpperCase())) {
      return next();
    }

    const fullPath = `${req.baseUrl || ''}${req.path || ''}`;
    if (exemptSet.has(fullPath) || exemptSet.has(req.path)) {
      return next();
    }

    // 1. Origin / Referer verification against X-Forwarded-Host / Host & trusted allowlist
    const effectiveHost = getEffectiveRequestHost(req);
    const originHeader = String(req.headers.origin || '').trim();
    const refererHeader = String(req.headers.referer || '').trim();

    if (originHeader) {
      if (!options.isAllowedOrigin(originHeader, effectiveHost)) {
        return res.status(403).json({
          ok: false,
          code: 'CSRF_ORIGIN_MISMATCH',
          error: 'Cross-site request blocked: untrusted origin.'
        });
      }
    } else if (refererHeader) {
      try {
        const refOrigin = new URL(refererHeader).origin;
        if (!options.isAllowedOrigin(refOrigin, effectiveHost)) {
          return res.status(403).json({
            ok: false,
            code: 'CSRF_ORIGIN_MISMATCH',
            error: 'Cross-site request blocked: untrusted referer.'
          });
        }
      } catch {
        return res.status(403).json({
          ok: false,
          code: 'CSRF_ORIGIN_MISMATCH',
          error: 'Cross-site request blocked: malformed referer.'
        });
      }
    }

    // 2. Verify signed HttpOnly session cookie maps to an active server-side session
    const session = getActiveSessionFromRequest(req);
    if (!session) {
      return res.status(403).json({
        ok: false,
        code: 'CSRF_INVALID',
        error: 'Missing or expired security session cookie. Please refresh and try again.'
      });
    }

    // 3. Verify custom X-CSRF-Token header bound to this session (constant-time HMAC check)
    const providedToken = String(req.headers[CSRF_HEADER_NAME] || '').trim();
    if (!providedToken || !verifyBoundCsrfToken(session, providedToken)) {
      return res.status(403).json({
        ok: false,
        code: 'CSRF_INVALID',
        error: 'Invalid or missing CSRF token. Please refresh and try again.'
      });
    }

    return next();
  };
}

export function registerCsrfRoutes(app: express.Express) {
  app.get('/api/csrf-token', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { csrfToken, expiresAt } = ensureCsrfSession(req, res);
    return res.json({
      ok: true,
      csrfToken,
      expiresAt
    });
  });
}
