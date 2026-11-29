import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type express from 'express';

const OWNER_ADMIN_EMAILS = new Set(['isveenkaur07@gmail.com']);
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

interface StoredAdminAuth {
  salt: string;
  hash: string;
  claimedAt: string;
  updatedAt?: string;
}

interface AdminSessionPayload {
  sub: string;
  role: 'admin';
  method: 'passcode' | 'google';
  jti: string;
  iat: number;
  exp: number;
}

export interface AdminAuthDeps {
  dataDir: string;
  getFirebaseApiKey: () => string;
  getAgents: () => any[];
}

// Per-process HMAC signing secret (prefers env secret; falls back to cryptographically random 32-byte key)
const SESSION_SIGNING_KEY: Buffer = process.env.ADMIN_SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.ADMIN_SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const revokedTokenJtis = new Map<string, number>();

function pruneRevokedTokens() {
  const now = Date.now();
  for (const [jti, exp] of revokedTokenJtis.entries()) {
    if (exp <= now) revokedTokenJtis.delete(jti);
  }
}

export function hashPasscode(passcode: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64);
  return { salt, hash: derived.toString('hex') };
}

export function verifyPasscodeHash(passcode: string, salt: string, expectedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(passcode, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function signAdminSession(sub: string, method: 'passcode' | 'google'): { token: string; expiresAt: number } {
  const now = Date.now();
  const payload: AdminSessionPayload = {
    sub,
    role: 'admin',
    method,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: now + SESSION_TTL_MS
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(encodedPayload).digest('base64url');
  return {
    token: `${encodedPayload}.${sig}`,
    expiresAt: payload.exp
  };
}

export function verifyAdminSessionToken(token: string): AdminSessionPayload | null {
  try {
    const parts = String(token || '').trim().split('.');
    if (parts.length !== 2) return null;
    const [encodedPayload, providedSig] = parts;
    if (!encodedPayload || !providedSig) return null;

    const expectedSig = crypto
      .createHmac('sha256', SESSION_SIGNING_KEY)
      .update(encodedPayload)
      .digest('base64url');
    const providedBuf = Buffer.from(providedSig, 'utf-8');
    const expectedBuf = Buffer.from(expectedSig, 'utf-8');
    if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      return null;
    }

    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf-8')) as AdminSessionPayload;
    if (!parsed || parsed.role !== 'admin' || !parsed.exp || parsed.exp <= Date.now()) {
      return null;
    }
    if (parsed.jti && revokedTokenJtis.has(parsed.jti)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: express.Request): string {
  const header = String(req.headers.authorization || '').trim();
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  return header.slice(7).trim();
}

export function getAdminSession(req: express.Request): AdminSessionPayload | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  return verifyAdminSessionToken(token);
}

export function isAdminRequest(req: express.Request): boolean {
  return getAdminSession(req) !== null;
}

export function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (!isAdminRequest(req)) {
    return res.status(401).json({
      ok: false,
      code: 'ADMIN_AUTH_REQUIRED',
      error: 'Admin sign-in is required for this action.'
    });
  }
  return next();
}

export function createRateLimiter(options: { windowMs: number; maxAttempts: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: express.Request): { allowed: boolean; retryAfterSec: number } => {
    const now = Date.now();
    // Prune expired buckets occasionally
    if (hits.size > 500) {
      for (const [k, v] of hits.entries()) {
        if (v.resetAt <= now) hits.delete(k);
      }
    }
    const rawIp =
      String(req.headers['x-forwarded-for'] || '')
        .split(',')[0]
        .trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
      'unknown';

    const existing = hits.get(rawIp);
    if (!existing || existing.resetAt <= now) {
      hits.set(rawIp, { count: 1, resetAt: now + options.windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }
    if (existing.count >= options.maxAttempts) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000))
      };
    }
    existing.count += 1;
    return { allowed: true, retryAfterSec: 0 };
  };
}

async function verifyFirebaseIdToken(
  idToken: string,
  apiKey: string
): Promise<{ email: string; emailVerified: boolean; localId: string } | null> {
  if (!idToken || !apiKey) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      }
    );
    if (!res.ok) return null;
    const data: any = await res.json();
    const user = Array.isArray(data?.users) ? data.users[0] : null;
    if (!user || !user.email) return null;
    return {
      email: String(user.email).trim().toLowerCase(),
      emailVerified: Boolean(user.emailVerified),
      localId: String(user.localId || '')
    };
  } catch {
    return null;
  }
}

export function sanitizeAgentRecord(agent: any) {
  if (!agent || typeof agent !== 'object') return agent;
  const { password: _removed, ...safeAgent } = agent;
  return safeAgent;
}

export function sanitizeSettingsForPublic(settingsItem: any) {
  if (!settingsItem || typeof settingsItem !== 'object') return settingsItem;
  const {
    bookingEmailToken: _t1,
    accountsEmailToken: _t2,
    smtpPass: _p1,
    smtpUser: _u1,
    ...safeSettings
  } = settingsItem;
  return safeSettings;
}

export function registerAdminAuthRoutes(app: express.Express, deps: AdminAuthDeps) {
  const authFilePath = path.join(deps.dataDir, 'admin-auth.json');
  const authRateLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 12 });

  const readStoredAdminAuth = (): StoredAdminAuth | null => {
    try {
      if (fs.existsSync(authFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(authFilePath, 'utf-8'));
        if (parsed?.salt && parsed?.hash) return parsed;
      }
    } catch {
      // Ignore malformed file
    }
    return null;
  };

  const writeStoredAdminAuth = (record: StoredAdminAuth) => {
    if (!fs.existsSync(deps.dataDir)) {
      fs.mkdirSync(deps.dataDir, { recursive: true });
    }
    fs.writeFileSync(authFilePath, JSON.stringify(record, null, 2), 'utf-8');
  };

  const getEnvPasscode = (): string => String(process.env.ADMIN_PASSCODE || '').trim();

  // Check Admin Portal lock & first-run configuration status
  app.get('/api/admin/auth/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const envManaged = Boolean(getEnvPasscode());
    const stored = readStoredAdminAuth();
    const session = getAdminSession(req);
    return res.json({
      ok: true,
      configured: envManaged || Boolean(stored),
      envManaged,
      authenticated: Boolean(session),
      authMethod: session?.method || null,
      adminEmailHint: 'Owner Google Sign-In enabled'
    });
  });

  // One-time first-run Admin Passcode setup (permanently locks once claimed or when ADMIN_PASSCODE secret is set)
  app.post('/api/admin/auth/setup', (req, res) => {
    const limit = authRateLimit(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Too many attempts. Please wait ${limit.retryAfterSec}s before trying again.`
      });
    }

    if (getEnvPasscode() || readStoredAdminAuth()) {
      return res.status(409).json({
        ok: false,
        error: 'Admin Portal passcode is already configured. Please sign in.'
      });
    }

    const passcode = String(req.body?.passcode || '').trim();
    if (passcode.length < 8 || passcode.length > 128) {
      return res.status(400).json({
        ok: false,
        error: 'Choose a strong passcode of at least 8 characters.'
      });
    }

    const { salt, hash } = hashPasscode(passcode);
    writeStoredAdminAuth({
      salt,
      hash,
      claimedAt: new Date().toISOString()
    });

    const { token, expiresAt } = signAdminSession('admin-owner', 'passcode');
    return res.json({
      ok: true,
      token,
      expiresAt,
      method: 'passcode'
    });
  });

  // Admin Portal Sign-In (supports Admin Passcode OR verified Owner Google Account)
  app.post('/api/admin/auth/login', async (req, res) => {
    const limit = authRateLimit(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Too many sign-in attempts. Please wait ${limit.retryAfterSec}s.`
      });
    }

    const firebaseIdToken = String(req.body?.firebaseIdToken || '').trim();
    if (firebaseIdToken) {
      const verifiedUser = await verifyFirebaseIdToken(firebaseIdToken, deps.getFirebaseApiKey());
      if (!verifiedUser || !verifiedUser.emailVerified || !OWNER_ADMIN_EMAILS.has(verifiedUser.email)) {
        return res.status(403).json({
          ok: false,
          error: 'This Google account is not authorized to access the Admin Portal.'
        });
      }
      const { token, expiresAt } = signAdminSession(verifiedUser.email, 'google');
      return res.json({
        ok: true,
        token,
        expiresAt,
        method: 'google',
        email: verifiedUser.email
      });
    }

    const passcode = String(req.body?.passcode || '').trim();
    if (!passcode) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter your Admin Passcode.'
      });
    }

    const envPasscode = getEnvPasscode();
    if (envPasscode) {
      if (!timingSafeStringEqual(passcode, envPasscode)) {
        return res.status(401).json({
          ok: false,
          error: 'Incorrect Admin Passcode.'
        });
      }
      const { token, expiresAt } = signAdminSession('admin-owner', 'passcode');
      return res.json({ ok: true, token, expiresAt, method: 'passcode' });
    }

    const stored = readStoredAdminAuth();
    if (!stored) {
      return res.status(400).json({
        ok: false,
        code: 'SETUP_REQUIRED',
        error: 'Admin Portal passcode has not been set up yet.'
      });
    }

    if (!verifyPasscodeHash(passcode, stored.salt, stored.hash)) {
      return res.status(401).json({
        ok: false,
        error: 'Incorrect Admin Passcode.'
      });
    }

    const { token, expiresAt } = signAdminSession('admin-owner', 'passcode');
    return res.json({ ok: true, token, expiresAt, method: 'passcode' });
  });

  // Admin Portal Sign-Out (revokes active Bearer token immediately)
  app.post('/api/admin/auth/logout', (req, res) => {
    const session = getAdminSession(req);
    if (session?.jti) {
      pruneRevokedTokens();
      revokedTokenJtis.set(session.jti, session.exp);
    }
    return res.json({ ok: true });
  });

  // Change Admin Passcode (authenticated admin only; blocked if managed via Secrets)
  app.post('/api/admin/auth/change-passcode', requireAdminAuth, (req, res) => {
    if (getEnvPasscode()) {
      return res.status(400).json({
        ok: false,
        error: 'Admin Passcode is managed via environment secret ADMIN_PASSCODE.'
      });
    }
    const newPasscode = String(req.body?.newPasscode || '').trim();
    if (newPasscode.length < 8 || newPasscode.length > 128) {
      return res.status(400).json({
        ok: false,
        error: 'New passcode must be at least 8 characters.'
      });
    }
    const existing = readStoredAdminAuth();
    const { salt, hash } = hashPasscode(newPasscode);
    writeStoredAdminAuth({
      salt,
      hash,
      claimedAt: existing?.claimedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    return res.json({ ok: true });
  });

  // B2B Agent Login (strict server-side password or verified Google email check — zero fallback to another agency)
  app.post('/api/auth/agent-login', async (req, res) => {
    const limit = authRateLimit(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Too many sign-in attempts. Please wait ${limit.retryAfterSec}s.`
      });
    }

    const agents = deps.getAgents();
    const firebaseIdToken = String(req.body?.firebaseIdToken || '').trim();

    if (firebaseIdToken) {
      const verifiedUser = await verifyFirebaseIdToken(firebaseIdToken, deps.getFirebaseApiKey());
      if (!verifiedUser || !verifiedUser.emailVerified) {
        return res.status(401).json({
          ok: false,
          error: 'Unable to verify Google account.'
        });
      }
      const matched = agents.find(
        (a) => a && typeof a.email === 'string' && a.email.trim().toLowerCase() === verifiedUser.email
      );
      if (!matched) {
        return res.status(403).json({
          ok: false,
          error: 'No approved B2B agency profile is linked to this Google email.'
        });
      }
      if (matched.status === 'rejected') {
        return res.status(403).json({
          ok: false,
          error: 'This B2B partner account is inactive. Please contact our Kuala Lumpur desk.'
        });
      }
      return res.json({ ok: true, agent: sanitizeAgentRecord(matched) });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return res.status(400).json({
        ok: false,
        error: 'Email and password are required.'
      });
    }

    const matched = agents.find(
      (a) => a && typeof a.email === 'string' && a.email.trim().toLowerCase() === email
    );
    if (!matched) {
      return res.status(401).json({
        ok: false,
        error: 'Invalid B2B partner email or password.'
      });
    }

    const storedPassword = String(matched.password || '').trim();
    if (!storedPassword || !timingSafeStringEqual(password, storedPassword)) {
      return res.status(401).json({
        ok: false,
        error: 'Invalid B2B partner email or password.'
      });
    }

    if (matched.status === 'rejected') {
      return res.status(403).json({
        ok: false,
        error: 'This B2B partner account is inactive. Please contact our Kuala Lumpur desk.'
      });
    }

    return res.json({ ok: true, agent: sanitizeAgentRecord(matched) });
  });
}
