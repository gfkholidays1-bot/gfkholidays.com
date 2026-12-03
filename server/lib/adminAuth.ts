import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type express from 'express';
import QRCode from 'qrcode';
import { clearCsrfSession, rotateCsrfSession } from './csrfProtection';
import { getClientIp, logSecurityEvent } from './securityAudit';
import {
  HashedBackupCode,
  buildOtpAuthUri,
  configureTotpKeyDir,
  consumeBackupCode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCodes,
  generateTotpSecret,
  getActiveAutoTotpKeyHex,
  hasEnvTotpEncryptionKey,
  hasLocalTotpKeyFile,
  hydrateAutoTotpKeyHex,
  verifyTotpCode
} from './totp';

export const PRIMARY_OWNER_EMAIL = 'isveenkaur07@gmail.com';

function getPrimaryOwnerEmails(): Set<string> {
  const emails = new Set<string>([PRIMARY_OWNER_EMAIL]);
  const extra = String(process.env.ADMIN_GOOGLE_EMAILS || '').trim();
  if (extra) {
    for (const raw of extra.split(',')) {
      const cleaned = raw.trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
        emails.add(cleaned);
      }
    }
  }
  return emails;
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const TOKEN_ISSUER = 'gfk-holidays-admin';
const TOKEN_AUDIENCE = 'gfk-admin-portal';
const MFA_VERIFY_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MFA_SETUP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const ACCOUNT_LOCKOUT_MAX_FAILS = 5;
const ACCOUNT_LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const ACCOUNT_LOCKOUT_DURATION_MS = 15 * 60 * 1000;

// Retained scrypt constants for backward-compatible exports
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const SALT_BYTES = 32;

const ADMIN_ID_PATTERN = /^[a-z0-9._@-]{3,64}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type StaffRole = 'super_admin' | 'operations' | 'accounts' | 'catalog';

export const ALL_PORTAL_TABS = [
  'reservations',
  'flight_inquiries',
  'settings',
  'packages',
  'attractions',
  'hotels',
  'transport',
  'allotments',
  'agents',
  'currency_fx',
  'accounts_invoices',
  'supplier_api',
  'globaltix_sync_status',
  'emails',
  'team_access'
] as const;

const VALID_PORTAL_TAB_SET = new Set<string>(ALL_PORTAL_TABS);

export const DEFAULT_TABS_BY_ROLE: Record<StaffRole, string[]> = {
  super_admin: [...ALL_PORTAL_TABS],
  operations: [
    'reservations',
    'flight_inquiries',
    'allotments',
    'supplier_api',
    'globaltix_sync_status',
    'agents'
  ],
  accounts: ['accounts_invoices', 'reservations', 'currency_fx', 'agents'],
  catalog: ['packages', 'attractions', 'hotels', 'transport', 'allotments', 'settings', 'emails']
};

const VALID_STAFF_ROLES = new Set<StaffRole>(['super_admin', 'operations', 'accounts', 'catalog']);

export interface ScryptHashMeta {
  algorithm: 'scrypt';
  scryptParams: {
    N: number;
    r: number;
    p: number;
    keyLen: number;
  };
  salt: string;
  hash: string;
}

export interface StoredGoogleMfaRecord {
  email: string;
  totpEnabled: boolean;
  totpSecretEnc?: string;
  totpBackupCodes?: HashedBackupCode[];
  enrolledAt?: string;
  updatedAt?: string;
  lastLoginAt?: string;
  tokenValidAfter?: number;
}

export interface StoredStaffUser {
  id: string;
  email: string;
  employeeId: string;
  fullName: string;
  department: string;
  staffRole: StaffRole;
  allowedTabs: string[];
  active: boolean;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  lastLoginAt?: string;
  tokenValidAfter?: number;
}

export interface SanitizedStaffUser {
  id: string;
  email: string;
  employeeId: string;
  fullName: string;
  department: string;
  staffRole: StaffRole;
  allowedTabs: string[];
  active: boolean;
  totpEnabled: boolean;
  backupCodesRemaining: number;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  lastLoginAt?: string;
}

export interface AdminSessionPayload {
  iss?: string;
  aud?: string;
  sub: string;
  userId: string;
  fullName: string;
  role: 'admin';
  staffRole: StaffRole;
  allowedTabs: string[];
  isPrimaryOwner: boolean;
  method: 'credentials' | 'google';
  mfaVerified: boolean;
  jti: string;
  iat: number;
  exp: number;
}

export interface AdminAuthDeps {
  dataDir: string;
  getFirebaseApiKey: () => string;
  getFirestoreBaseUrl?: () => { baseUrl: string; apiKey: string };
  getAgents: () => any[];
  sendAdminResetEmail?: (params: {
    to: string;
    adminId: string;
    resetToken: string;
    expiresMinutes: number;
  }) => Promise<boolean>;
}

// Per-process HMAC signing secret (prefers env secret; falls back to cryptographically random 32-byte key)
const SESSION_SIGNING_KEY: Buffer = process.env.ADMIN_SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.ADMIN_SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const revokedTokenJtis = new Map<string, number>();

// Live hooks populated when registerAdminAuthRoutes runs so suspended/reset accounts revoke immediately
let liveStaffActiveCheck: ((userId: string) => StoredStaffUser | null) | null = null;
let liveMfaRecordCheck: ((email: string) => StoredGoogleMfaRecord | null) | null = null;

// Per-account brute-force lockout tracker (independent of IP address)
const accountLockouts = new Map<
  string,
  { failures: number; firstFailAt: number; lockedUntil: number }
>();

function checkAccountLockout(accountKey: string): { locked: boolean; retryAfterSec: number } {
  const key = normalizeAdminId(accountKey);
  if (!key) return { locked: false, retryAfterSec: 0 };
  const rec = accountLockouts.get(key);
  const now = Date.now();
  if (!rec) return { locked: false, retryAfterSec: 0 };
  if (rec.lockedUntil > now) {
    return { locked: true, retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000)) };
  }
  if (now - rec.firstFailAt > ACCOUNT_LOCKOUT_WINDOW_MS) {
    accountLockouts.delete(key);
  }
  return { locked: false, retryAfterSec: 0 };
}

function recordAccountFailure(accountKey: string, req: express.Request): void {
  const key = normalizeAdminId(accountKey);
  if (!key) return;
  const now = Date.now();
  const rec = accountLockouts.get(key);
  if (!rec || now - rec.firstFailAt > ACCOUNT_LOCKOUT_WINDOW_MS) {
    accountLockouts.set(key, { failures: 1, firstFailAt: now, lockedUntil: 0 });
    return;
  }
  rec.failures += 1;
  if (rec.failures >= ACCOUNT_LOCKOUT_MAX_FAILS) {
    rec.lockedUntil = now + ACCOUNT_LOCKOUT_DURATION_MS;
    logSecurityEvent({
      type: 'ACCOUNT_LOCKOUT',
      severity: 'high',
      ip: getClientIp(req),
      actor: key,
      route: req.path,
      detail: `Account "${key}" locked for ${Math.round(ACCOUNT_LOCKOUT_DURATION_MS / 60000)} minutes after ${rec.failures} failed verification attempts.`
    });
  }
}

function clearAccountFailures(accountKey: string): void {
  const key = normalizeAdminId(accountKey);
  if (key) accountLockouts.delete(key);
}

function pruneRevokedTokens() {
  const now = Date.now();
  for (const [jti, exp] of revokedTokenJtis.entries()) {
    if (exp <= now) revokedTokenJtis.delete(jti);
  }
}

export function normalizeAdminId(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

export function isValidAdminId(adminId: string): boolean {
  return ADMIN_ID_PATTERN.test(adminId);
}

export function isValidEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 160 && EMAIL_PATTERN.test(email);
}

function normalizeStaffRole(raw: unknown): StaffRole {
  const val = String(raw || '').trim().toLowerCase() as StaffRole;
  return VALID_STAFF_ROLES.has(val) ? val : 'operations';
}

function normalizeAllowedTabs(rawTabs: unknown, role: StaffRole): string[] {
  if (role === 'super_admin') {
    return [...ALL_PORTAL_TABS];
  }
  if (!Array.isArray(rawTabs)) {
    return [...DEFAULT_TABS_BY_ROLE[role]];
  }
  const cleaned = Array.from(
    new Set(
      rawTabs
        .map((t) => String(t || '').trim())
        .filter((t) => VALID_PORTAL_TAB_SET.has(t) && t !== 'team_access')
    )
  );
  return cleaned.length > 0 ? cleaned : [...DEFAULT_TABS_BY_ROLE[role]];
}

export function sanitizeStaffUser(
  user: StoredStaffUser,
  mfaRecord?: StoredGoogleMfaRecord | null
): SanitizedStaffUser {
  return {
    id: user.id,
    email: user.email,
    employeeId: user.email,
    fullName: user.fullName,
    department: user.department,
    staffRole: user.staffRole,
    allowedTabs: user.allowedTabs,
    active: Boolean(user.active),
    totpEnabled: Boolean(mfaRecord?.totpEnabled && mfaRecord?.totpSecretEnc),
    backupCodesRemaining: Array.isArray(mfaRecord?.totpBackupCodes)
      ? mfaRecord!.totpBackupCodes!.length
      : 0,
    createdAt: user.createdAt,
    ...(user.updatedAt ? { updatedAt: user.updatedAt } : {}),
    ...(user.createdBy ? { createdBy: user.createdBy } : {}),
    ...(user.lastLoginAt || mfaRecord?.lastLoginAt
      ? { lastLoginAt: user.lastLoginAt || mfaRecord?.lastLoginAt }
      : {})
  };
}

export function hashPasswordSlow(password: string, saltHex?: string): ScryptHashMeta {
  const salt = saltHex || crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM
  });
  return {
    algorithm: 'scrypt',
    scryptParams: {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      keyLen: SCRYPT_KEY_LEN
    },
    salt,
    hash: derived.toString('hex')
  };
}

export function verifySlowPasswordHash(
  password: string,
  record: Pick<ScryptHashMeta, 'salt' | 'hash' | 'scryptParams'>
): boolean {
  try {
    const N = Number(record.scryptParams?.N) || SCRYPT_N;
    const r = Number(record.scryptParams?.r) || SCRYPT_R;
    const p = Number(record.scryptParams?.p) || SCRYPT_P;
    const keyLen = Number(record.scryptParams?.keyLen) || SCRYPT_KEY_LEN;
    const derived = crypto.scryptSync(password, record.salt, keyLen, {
      N,
      r,
      p,
      maxmem: SCRYPT_MAXMEM
    });
    const expected = Buffer.from(record.hash, 'hex');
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

interface MfaChallengePayload {
  iss: string;
  aud: string;
  typ: 'mfa_challenge';
  stage: 'verify' | 'setup';
  sub: string; // verified lowercase Google email
  userId: string;
  fullName: string;
  staffRole: StaffRole;
  allowedTabs: string[];
  isPrimaryOwner: boolean;
  method: 'google';
  iat: number;
  exp: number;
}

function signMfaChallengeToken(
  input: Omit<MfaChallengePayload, 'iss' | 'aud' | 'typ' | 'iat' | 'exp'>,
  ttlMs: number
): {
  challengeToken: string;
  expiresAt: number;
} {
  const now = Date.now();
  const payload: MfaChallengePayload = {
    iss: TOKEN_ISSUER,
    aud: TOKEN_AUDIENCE,
    typ: 'mfa_challenge',
    ...input,
    iat: now,
    exp: now + ttlMs
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(`mfa:${encoded}`)
    .digest('base64url');
  return { challengeToken: `${encoded}.${sig}`, expiresAt: payload.exp };
}

function verifyMfaChallengeToken(token: string): MfaChallengePayload | null {
  try {
    const parts = String(token || '').trim().split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SIGNING_KEY)
      .update(`mfa:${encoded}`)
      .digest('base64url');
    const a = Buffer.from(providedSig, 'utf-8');
    const b = Buffer.from(expectedSig, 'utf-8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as MfaChallengePayload;
    if (
      !parsed ||
      parsed.typ !== 'mfa_challenge' ||
      parsed.iss !== TOKEN_ISSUER ||
      parsed.aud !== TOKEN_AUDIENCE ||
      !parsed.exp ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function signAdminSession(input: {
  sub: string;
  userId: string;
  fullName: string;
  staffRole: StaffRole;
  allowedTabs: string[];
  isPrimaryOwner: boolean;
  method: 'google';
  mfaVerified: true;
}): { token: string; expiresAt: number } {
  const now = Date.now();
  const payload: AdminSessionPayload = {
    iss: TOKEN_ISSUER,
    aud: TOKEN_AUDIENCE,
    sub: input.sub,
    userId: input.userId,
    fullName: input.fullName,
    role: 'admin',
    staffRole: input.staffRole,
    allowedTabs: input.allowedTabs,
    isPrimaryOwner: input.isPrimaryOwner,
    method: input.method,
    mfaVerified: true,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: now + SESSION_TTL_MS
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encodedPayload)
    .digest('base64url');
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
    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return null;
    }

    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8')
    ) as AdminSessionPayload;
    if (
      !parsed ||
      parsed.role !== 'admin' ||
      parsed.method !== 'google' ||
      parsed.mfaVerified !== true ||
      !parsed.exp ||
      parsed.exp <= Date.now() ||
      (parsed.iss && parsed.iss !== TOKEN_ISSUER) ||
      (parsed.aud && parsed.aud !== TOKEN_AUDIENCE)
    ) {
      return null;
    }
    if (parsed.jti && revokedTokenJtis.has(parsed.jti)) {
      return null;
    }

    const email = normalizeAdminId(parsed.sub);
    if (liveMfaRecordCheck) {
      const mfaRec = liveMfaRecordCheck(email);
      if (!mfaRec || !mfaRec.totpEnabled || !mfaRec.totpSecretEnc) {
        return null;
      }
      if (mfaRec.tokenValidAfter && parsed.iat < mfaRec.tokenValidAfter) {
        return null;
      }
    }

    // Live check for non-owner users: immediately revoke if suspended, deleted, or modified
    if (!parsed.isPrimaryOwner && parsed.userId && parsed.userId.startsWith('usr_') && liveStaffActiveCheck) {
      const liveUser = liveStaffActiveCheck(parsed.userId);
      if (!liveUser || !liveUser.active) {
        return null;
      }
      if (liveUser.tokenValidAfter && parsed.iat < liveUser.tokenValidAfter) {
        return null;
      }
      return {
        ...parsed,
        sub: liveUser.email,
        fullName: liveUser.fullName,
        staffRole: liveUser.staffRole,
        allowedTabs: liveUser.allowedTabs
      };
    }

    if (parsed.isPrimaryOwner && !getPrimaryOwnerEmails().has(email)) {
      return null;
    }

    return {
      ...parsed,
      staffRole: parsed.staffRole || 'super_admin',
      allowedTabs:
        Array.isArray(parsed.allowedTabs) && parsed.allowedTabs.length > 0
          ? parsed.allowedTabs
          : [...ALL_PORTAL_TABS],
      userId: parsed.userId || 'owner',
      fullName: parsed.fullName || parsed.sub || 'Admin',
      isPrimaryOwner: Boolean(parsed.isPrimaryOwner)
    };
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
      error: 'Authorized Google sign-in with 2-Step Verification is required.'
    });
  }
  return next();
}

export function requireSuperAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const session = getAdminSession(req);
  if (!session) {
    return res.status(401).json({
      ok: false,
      code: 'ADMIN_AUTH_REQUIRED',
      error: 'Authorized Google sign-in with 2-Step Verification is required.'
    });
  }
  if (session.staffRole !== 'super_admin') {
    logSecurityEvent({
      type: 'RBAC_SUPER_ADMIN_DENIED',
      severity: 'warn',
      ip: getClientIp(req),
      actor: session.sub,
      route: req.path,
      detail: `Staff role "${session.staffRole}" denied Super Admin endpoint ${req.method} ${req.path}`
    });
    return res.status(403).json({
      ok: false,
      code: 'SUPER_ADMIN_REQUIRED',
      error: 'Only a Super Admin can perform this action.'
    });
  }
  return next();
}

export function hasAdminTabAccess(session: AdminSessionPayload | null, tab: string): boolean {
  if (!session) return false;
  if (session.staffRole === 'super_admin' || session.isPrimaryOwner) return true;
  return Array.isArray(session.allowedTabs) && session.allowedTabs.includes(tab);
}

export function requireAdminTab(tab: string): express.RequestHandler {
  return (req, res, next) => {
    const session = getAdminSession(req);
    if (!session) {
      return res.status(401).json({
        ok: false,
        code: 'ADMIN_AUTH_REQUIRED',
        error: 'Authorized Google sign-in with 2-Step Verification is required.'
      });
    }
    if (!hasAdminTabAccess(session, tab)) {
      logSecurityEvent({
        type: 'RBAC_TAB_DENIED',
        severity: 'warn',
        ip: getClientIp(req),
        actor: session.sub,
        route: req.path,
        detail: `User "${session.sub}" (role=${session.staffRole}) denied access to tab "${tab}"`
      });
      return res.status(403).json({
        ok: false,
        code: 'INSUFFICIENT_PERMISSIONS',
        error: 'Your staff role does not have permission for this module.'
      });
    }
    return next();
  };
}

export function createRateLimiter(options: { windowMs: number; maxAttempts: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: express.Request): { allowed: boolean; retryAfterSec: number } => {
    const now = Date.now();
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
): Promise<{ email: string; emailVerified: boolean; localId: string; displayName?: string } | null> {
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
      localId: String(user.localId || ''),
      displayName: user.displayName ? String(user.displayName).trim() : undefined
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
  configureTotpKeyDir(deps.dataDir);
  const staffFilePath = path.join(deps.dataDir, 'admin-users.json');
  const mfaFilePath = path.join(deps.dataDir, 'admin-google-mfa.json');
  const authRateLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 12 });
  // Pending TOTP enrollments before user confirms first 6-digit code
  const pendingTotpSecrets = new Map<string, { secret: string; expiresAt: number }>();

  const extractFirebaseAuthToken = (req: express.Request): string => {
    const fromHeader = String(req.headers['x-firebase-auth'] || '').trim();
    if (fromHeader) return fromHeader;
    const fromBody = String((req.body as any)?.firebaseIdToken || '').trim();
    return fromBody;
  };

  const ensureDataDir = () => {
    if (!fs.existsSync(deps.dataDir)) {
      fs.mkdirSync(deps.dataDir, { recursive: true });
    }
  };

  const syncSecurityConfigToFirestore = async (
    docId: 'admin_users' | 'admin_mfa' | 'admin_mfa_key',
    payloadObj: unknown,
    firebaseIdToken?: string
  ): Promise<boolean> => {
    if (!firebaseIdToken || !deps.getFirestoreBaseUrl) return false;
    try {
      const { baseUrl, apiKey } = deps.getFirestoreBaseUrl();
      const url = `${baseUrl}/security_config/${encodeURIComponent(docId)}${
        apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''
      }`;
      const res = await fetch(url, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${firebaseIdToken}`
        },
        body: JSON.stringify({
          fields: {
            id: { stringValue: docId },
            payloadJson: { stringValue: JSON.stringify(payloadObj) },
            updatedAt: { stringValue: new Date().toISOString() }
          }
        })
      });
      return res.ok;
    } catch {
      return false;
    }
  };

  const fetchSecurityConfigFromFirestore = async <T,>(
    docId: 'admin_users' | 'admin_mfa' | 'admin_mfa_key',
    firebaseIdToken?: string
  ): Promise<T | null> => {
    if (!firebaseIdToken || !deps.getFirestoreBaseUrl) return null;
    try {
      const { baseUrl, apiKey } = deps.getFirestoreBaseUrl();
      const url = `${baseUrl}/security_config/${encodeURIComponent(docId)}${
        apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''
      }`;
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${firebaseIdToken}`
        }
      });
      if (!res.ok) return null;
      const doc: any = await res.json();
      const rawJson = doc?.fields?.payloadJson?.stringValue;
      if (!rawJson) return null;
      return JSON.parse(rawJson) as T;
    } catch {
      return null;
    }
  };

  const ensureTotpKeyHydratedFromCloud = async (firebaseIdToken?: string): Promise<void> => {
    if (!firebaseIdToken || hasEnvTotpEncryptionKey() || hasLocalTotpKeyFile()) return;
    const cloudKey = await fetchSecurityConfigFromFirestore<{ keyHex?: string }>(
      'admin_mfa_key',
      firebaseIdToken
    );
    if (cloudKey?.keyHex) {
      hydrateAutoTotpKeyHex(cloudKey.keyHex);
    }
  };

  const persistAutoTotpKeyToCloud = async (firebaseIdToken?: string): Promise<void> => {
    if (!firebaseIdToken || hasEnvTotpEncryptionKey()) return;
    const keyHex = getActiveAutoTotpKeyHex();
    if (keyHex) {
      await syncSecurityConfigToFirestore('admin_mfa_key', { keyHex }, firebaseIdToken);
    }
  };

  // Keeps Firestore `admin_users/{email}` in sync so firestore.rules grants access to added Google users
  const syncAdminUserDocInFirestore = async (
    user: StoredStaffUser,
    firebaseIdToken?: string
  ): Promise<void> => {
    if (!firebaseIdToken || !deps.getFirestoreBaseUrl) return;
    try {
      const { baseUrl, apiKey } = deps.getFirestoreBaseUrl();
      const url = `${baseUrl}/admin_users/${encodeURIComponent(user.email)}${
        apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''
      }`;
      await fetch(url, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${firebaseIdToken}`
        },
        body: JSON.stringify({
          fields: {
            email: { stringValue: user.email },
            fullName: { stringValue: user.fullName },
            department: { stringValue: user.department },
            staffRole: { stringValue: user.staffRole },
            active: { booleanValue: Boolean(user.active) },
            updatedAt: { stringValue: new Date().toISOString() }
          }
        })
      });
    } catch {
      // Non-fatal sync fallback
    }
  };

  const deleteAdminUserDocInFirestore = async (
    email: string,
    firebaseIdToken?: string
  ): Promise<void> => {
    if (!firebaseIdToken || !deps.getFirestoreBaseUrl) return;
    try {
      const { baseUrl, apiKey } = deps.getFirestoreBaseUrl();
      const url = `${baseUrl}/admin_users/${encodeURIComponent(email)}${
        apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''
      }`;
      await fetch(url, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${firebaseIdToken}`
        }
      });
    } catch {
      // Non-fatal
    }
  };

  const readMfaStore = (): Record<string, StoredGoogleMfaRecord> => {
    try {
      if (fs.existsSync(mfaFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(mfaFilePath, 'utf-8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch {
      // Ignore malformed file
    }
    return {};
  };

  const writeMfaStore = (records: Record<string, StoredGoogleMfaRecord>) => {
    ensureDataDir();
    fs.writeFileSync(mfaFilePath, JSON.stringify(records, null, 2), {
      encoding: 'utf-8',
      mode: 0o600
    });
  };

  const readStaffUsers = (): StoredStaffUser[] => {
    try {
      if (fs.existsSync(staffFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(staffFilePath, 'utf-8'));
        if (Array.isArray(parsed)) {
          return parsed
            .filter((u) => u && u.id && (u.email || u.employeeId))
            .map((u) => {
              const role = normalizeStaffRole(u.staffRole);
              const email = normalizeAdminId(u.email || u.employeeId);
              return {
                id: String(u.id).startsWith('usr_') ? String(u.id) : `usr_${String(u.id).replace(/^emp_/, '')}`,
                email,
                employeeId: email,
                fullName: String(u.fullName || email).trim(),
                department: String(u.department || 'Operations').trim(),
                staffRole: role,
                allowedTabs: normalizeAllowedTabs(u.allowedTabs, role),
                active: u.active !== false,
                createdAt: String(u.createdAt || new Date().toISOString()),
                ...(u.updatedAt ? { updatedAt: String(u.updatedAt) } : {}),
                ...(u.createdBy ? { createdBy: String(u.createdBy) } : {}),
                ...(u.lastLoginAt ? { lastLoginAt: String(u.lastLoginAt) } : {}),
                ...(u.tokenValidAfter ? { tokenValidAfter: Number(u.tokenValidAfter) } : {})
              };
            })
            .filter((u) => isValidEmail(u.email));
        }
      }
    } catch {
      // Ignore malformed file
    }
    return [];
  };

  const writeStaffUsers = (users: StoredStaffUser[]) => {
    ensureDataDir();
    const safeList: StoredStaffUser[] = users.map((u) => ({
      id: u.id,
      email: u.email,
      employeeId: u.email,
      fullName: u.fullName,
      department: u.department,
      staffRole: u.staffRole,
      allowedTabs: u.allowedTabs,
      active: Boolean(u.active),
      createdAt: u.createdAt,
      ...(u.updatedAt ? { updatedAt: u.updatedAt } : {}),
      ...(u.createdBy ? { createdBy: u.createdBy } : {}),
      ...(u.lastLoginAt ? { lastLoginAt: u.lastLoginAt } : {}),
      ...(u.tokenValidAfter ? { tokenValidAfter: u.tokenValidAfter } : {})
    }));
    fs.writeFileSync(staffFilePath, JSON.stringify(safeList, null, 2), {
      encoding: 'utf-8',
      mode: 0o600
    });
  };

  liveStaffActiveCheck = (userId: string) => {
    const staff = readStaffUsers();
    return staff.find((u) => u.id === userId) || null;
  };

  liveMfaRecordCheck = (email: string) => {
    const store = readMfaStore();
    return store[normalizeAdminId(email)] || null;
  };

  const generateLocalQrDataUrl = async (otpauthUri: string): Promise<string> => {
    try {
      return await QRCode.toDataURL(otpauthUri, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: 'M'
      });
    } catch {
      return '';
    }
  };

  // Check Admin Portal lock & active staff profile
  app.get('/api/admin/auth/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = getAdminSession(req);
    const fbToken = extractFirebaseAuthToken(req);

    if (session?.isPrimaryOwner && fbToken) {
      if (readStaffUsers().length === 0) {
        const cloudStaff = await fetchSecurityConfigFromFirestore<StoredStaffUser[]>(
          'admin_users',
          fbToken
        );
        if (Array.isArray(cloudStaff) && cloudStaff.length > 0) {
          writeStaffUsers(cloudStaff);
        }
      }
      if (Object.keys(readMfaStore()).length === 0) {
        const cloudMfa = await fetchSecurityConfigFromFirestore<Record<string, StoredGoogleMfaRecord>>(
          'admin_mfa',
          fbToken
        );
        if (cloudMfa && typeof cloudMfa === 'object' && Object.keys(cloudMfa).length > 0) {
          writeMfaStore(cloudMfa);
        }
      }
    }

    const mfaStore = readMfaStore();
    const activeMfa = session ? mfaStore[normalizeAdminId(session.sub)] : null;

    return res.json({
      ok: true,
      configured: true,
      googleOnly: true,
      mandatory2FA: true,
      authenticated: Boolean(session),
      authMethod: session?.method || null,
      ...(session
        ? {
            primaryOwnerEmail: PRIMARY_OWNER_EMAIL,
            adminId: session.sub,
            email: session.sub,
            userId: session.userId,
            fullName: session.fullName,
            staffRole: session.staffRole,
            allowedTabs: session.allowedTabs,
            isPrimaryOwner: session.isPrimaryOwner,
            totpEnabled: Boolean(activeMfa?.totpEnabled),
            backupCodesRemaining: Array.isArray(activeMfa?.totpBackupCodes)
              ? activeMfa!.totpBackupCodes!.length
              : 0,
            updatedAt: activeMfa?.updatedAt || activeMfa?.enrolledAt || null
          }
        : {})
    });
  });

  // Legacy password setup disabled — Admin Portal is Google Sign-In + Mandatory 2-Step Verification only
  app.post('/api/admin/auth/setup', (_req, res) => {
    return res.status(410).json({
      ok: false,
      code: 'GOOGLE_AUTH_REQUIRED',
      error: 'Admin sign-in requires an authorized Google account.'
    });
  });

  // Step 1 of Admin Sign-In: Verify Google/Gmail Firebase ID Token & trigger Mandatory 2-Step Verification
  app.post('/api/admin/auth/login', async (req, res) => {
    const limit = authRateLimit(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: `Too many sign-in attempts. Please wait ${limit.retryAfterSec}s.`
      });
    }

    const firebaseIdToken = String(req.body?.firebaseIdToken || '').trim();
    if (!firebaseIdToken) {
      logSecurityEvent({
        type: 'ADMIN_PASSWORD_LOGIN_BLOCKED',
        severity: 'warn',
        ip: getClientIp(req),
        route: '/api/admin/auth/login',
        detail: 'Blocked non-Google login attempt against Google-only Admin Portal.'
      });
      return res.status(403).json({
        ok: false,
        code: 'GOOGLE_AUTH_REQUIRED',
        error: 'Admin Portal requires signing in with an authorized Google / Gmail account and 2-Step Verification.'
      });
    }

    const verifiedUser = await verifyFirebaseIdToken(firebaseIdToken, deps.getFirebaseApiKey());
    if (!verifiedUser || !verifiedUser.emailVerified) {
      logSecurityEvent({
        type: 'ADMIN_GOOGLE_VERIFY_FAILED',
        severity: 'warn',
        ip: getClientIp(req),
        route: '/api/admin/auth/login',
        detail: 'Invalid or unverified Google ID token submitted to Admin Portal.'
      });
      return res.status(401).json({
        ok: false,
        code: 'INVALID_GOOGLE_TOKEN',
        error: 'Could not verify your Google account. Ensure your email is verified and try again.'
      });
    }

    const email = normalizeAdminId(verifiedUser.email);

    const lockout = checkAccountLockout(email);
    if (lockout.locked) {
      return res.status(429).json({
        ok: false,
        code: 'ACCOUNT_LOCKED',
        error: `This account is temporarily locked due to repeated failed verification attempts. Retry in ${lockout.retryAfterSec}s.`
      });
    }

    // Hydrate TOTP wrapping key, staff & MFA stores from Firestore security_config if container restarted
    const primaryOwners = getPrimaryOwnerEmails();
    const isPrimaryOwner = primaryOwners.has(email);

    await ensureTotpKeyHydratedFromCloud(firebaseIdToken);

    if (readStaffUsers().length === 0) {
      const cloudStaff = await fetchSecurityConfigFromFirestore<StoredStaffUser[]>(
        'admin_users',
        firebaseIdToken
      );
      if (Array.isArray(cloudStaff) && cloudStaff.length > 0) {
        writeStaffUsers(cloudStaff);
      }
    }
    if (Object.keys(readMfaStore()).length === 0) {
      const cloudMfa = await fetchSecurityConfigFromFirestore<Record<string, StoredGoogleMfaRecord>>(
        'admin_mfa',
        firebaseIdToken
      );
      if (cloudMfa && typeof cloudMfa === 'object' && Object.keys(cloudMfa).length > 0) {
        writeMfaStore(cloudMfa);
      }
    }

    let userId = 'owner';
    let fullName = verifiedUser.displayName || 'Primary Owner';
    let staffRole: StaffRole = 'super_admin';
    let allowedTabs: string[] = [...ALL_PORTAL_TABS];

    if (!isPrimaryOwner) {
      const staffUsers = readStaffUsers();
      const matched = staffUsers.find((u) => timingSafeStringEqual(email, u.email));
      if (!matched) {
        logSecurityEvent({
          type: 'ADMIN_GOOGLE_UNAUTHORIZED',
          severity: 'warn',
          ip: getClientIp(req),
          actor: email,
          route: '/api/admin/auth/login',
          detail: `Unauthorized Google account "${email}" attempted to sign in to Admin Portal.`
        });
        return res.status(403).json({
          ok: false,
          code: 'UNAUTHORIZED_GOOGLE_ACCOUNT',
          error: 'Access denied. This account is not authorized.'
        });
      }
      if (!matched.active) {
        logSecurityEvent({
          type: 'ADMIN_SUSPENDED_LOGIN_BLOCKED',
          severity: 'warn',
          ip: getClientIp(req),
          actor: email,
          route: '/api/admin/auth/login',
          detail: `Suspended staff account "${email}" attempted to sign in.`
        });
        return res.status(403).json({
          ok: false,
          code: 'ACCOUNT_SUSPENDED',
          error: 'This account has been suspended. Please contact your Super Admin.'
        });
      }
      userId = matched.id;
      fullName = matched.fullName || verifiedUser.displayName || email;
      staffRole = matched.staffRole;
      allowedTabs = matched.allowedTabs;
    }

    // Mandatory 2-Step Verification check for ALL accounts (including isveenkaur07@gmail.com)
    const mfaStore = readMfaStore();
    const existingMfa = mfaStore[email];
    const existingSecretReadable = Boolean(
      existingMfa?.totpEnabled &&
        existingMfa?.totpSecretEnc &&
        decryptTotpSecret(existingMfa.totpSecretEnc)
    );

    if (existingSecretReadable) {
      const challenge = signMfaChallengeToken(
        {
          stage: 'verify',
          sub: email,
          userId,
          fullName,
          staffRole,
          allowedTabs,
          isPrimaryOwner,
          method: 'google'
        },
        MFA_VERIFY_TTL_MS
      );
      return res.json({
        ok: true,
        mfaRequired: true,
        mfaChallengeToken: challenge.challengeToken,
        expiresAt: challenge.expiresAt,
        email,
        fullName
      });
    }

    const hadUnreadableSecret = Boolean(existingMfa?.totpEnabled && existingMfa?.totpSecretEnc);
    if (hadUnreadableSecret) {
      logSecurityEvent({
        type: 'ADMIN_2FA_KEY_MISMATCH_REENROLL',
        severity: 'warn',
        ip: getClientIp(req),
        actor: email,
        route: '/api/admin/auth/login',
        detail:
          'Stored 2FA secret could not be decrypted with the current server key after restart; prompting verified Google user to re-link Authenticator App.'
      });
    }

    // First-time sign-in (or post-2FA-reset / server key rotation): require mandatory 2-Step Verification enrollment BEFORE granting portal access
    const secret = generateTotpSecret();
    const otpauthUri = buildOtpAuthUri(email, secret, 'GFK Holidays Admin');
    const qrCodeDataUrl = await generateLocalQrDataUrl(otpauthUri);
    pendingTotpSecrets.set(email, {
      secret,
      expiresAt: Date.now() + MFA_SETUP_TTL_MS
    });

    const challenge = signMfaChallengeToken(
      {
        stage: 'setup',
        sub: email,
        userId,
        fullName,
        staffRole,
        allowedTabs,
        isPrimaryOwner,
        method: 'google'
      },
      MFA_SETUP_TTL_MS
    );

    return res.json({
      ok: true,
      mfaSetupRequired: true,
      mfaChallengeToken: challenge.challengeToken,
      expiresAt: challenge.expiresAt,
      email,
      fullName,
      secret,
      otpauthUri,
      qrCodeDataUrl,
      issuer: 'GFK Holidays Admin',
      ...(hadUnreadableSecret
        ? {
            mfaReenrollNotice:
              'Your previous 2-Step Verification key was rotated after a server restart. Scan this fresh QR code in your Authenticator App to re-link your device — future restarts will preserve this key automatically.'
          }
        : {})
    });
  });

  // Step 2A (First-Time Login): Complete Mandatory 2-Step Verification Enrollment & Issue Verified Session
  app.post('/api/admin/auth/complete-2fa-setup', async (req, res) => {
    const limit = authRateLimit(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: `Too many verification attempts. Please wait ${limit.retryAfterSec}s.`
      });
    }

    const challengeToken = String(req.body?.mfaChallengeToken || '').trim();
    const rawCode = String(req.body?.code || '').trim();
    const fbToken = extractFirebaseAuthToken(req);

    const challenge = verifyMfaChallengeToken(challengeToken);
    if (!challenge || challenge.stage !== 'setup') {
      return res.status(401).json({
        ok: false,
        code: 'MFA_CHALLENGE_EXPIRED',
        error: 'Your 2-Step Verification setup session expired. Please sign in with Google again.'
      });
    }

    const email = normalizeAdminId(challenge.sub);
    const lockout = checkAccountLockout(email);
    if (lockout.locked) {
      return res.status(429).json({
        ok: false,
        code: 'ACCOUNT_LOCKED',
        error: `Account temporarily locked. Retry in ${lockout.retryAfterSec}s.`
      });
    }

    const pending = pendingTotpSecrets.get(email);
    if (!pending || pending.expiresAt <= Date.now()) {
      pendingTotpSecrets.delete(email);
      return res.status(401).json({
        ok: false,
        code: 'MFA_SETUP_EXPIRED',
        error: 'Your 2-Step Verification setup key expired. Please sign in with Google again.'
      });
    }

    const check = verifyTotpCode(pending.secret, rawCode, `setup:${email}`);
    if (!check.valid) {
      recordAccountFailure(email, req);
      return res.status(400).json({
        ok: false,
        code: 'INVALID_2FA_CODE',
        error: 'That 6-digit authenticator code did not match. Check your phone clock and try again.'
      });
    }

    pendingTotpSecrets.delete(email);
    clearAccountFailures(email);

    const encryptedSecret = encryptTotpSecret(pending.secret);
    const { plaintextCodes, hashedCodes } = generateBackupCodes(8);
    const nowIso = new Date().toISOString();

    const mfaStore = readMfaStore();
    mfaStore[email] = {
      email,
      totpEnabled: true,
      totpSecretEnc: encryptedSecret,
      totpBackupCodes: hashedCodes,
      enrolledAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: nowIso
    };
    writeMfaStore(mfaStore);
    await persistAutoTotpKeyToCloud(fbToken);
    await syncSecurityConfigToFirestore('admin_mfa', mfaStore, fbToken);

    if (!challenge.isPrimaryOwner) {
      const users = readStaffUsers();
      const idx = users.findIndex((u) => u.id === challenge.userId);
      if (idx >= 0) {
        users[idx].lastLoginAt = nowIso;
        writeStaffUsers(users);
      }
    }

    const { token, expiresAt } = signAdminSession({
      sub: email,
      userId: challenge.userId,
      fullName: challenge.fullName,
      staffRole: challenge.staffRole,
      allowedTabs: challenge.allowedTabs,
      isPrimaryOwner: challenge.isPrimaryOwner,
      method: 'google',
      mfaVerified: true
    });
    const csrf = rotateCsrfSession(req, res);

    logSecurityEvent({
      type: 'ADMIN_2FA_ENROLLED_AND_SIGNED_IN',
      severity: 'info',
      ip: getClientIp(req),
      actor: email,
      route: '/api/admin/auth/complete-2fa-setup',
      detail: 'Completed mandatory 2-Step Verification enrollment via Google Sign-In.'
    });

    return res.json({
      ok: true,
      token,
      expiresAt,
      adminId: email,
      email,
      userId: challenge.userId,
      fullName: challenge.fullName,
      staffRole: challenge.staffRole,
      allowedTabs: challenge.allowedTabs,
      isPrimaryOwner: challenge.isPrimaryOwner,
      method: 'google',
      mfaVerified: true,
      backupCodes: plaintextCodes,
      csrfToken: csrf.csrfToken,
      csrfExpiresAt: csrf.expiresAt
    });
  });

  // Step 2B (Returning Login): Verify 6-digit Authenticator App code or single-use backup code
  app.post('/api/admin/auth/verify-totp', async (req, res) => {
    const limit = authRateLimit(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: `Too many verification attempts. Please wait ${limit.retryAfterSec}s.`
      });
    }

    const challengeToken = String(req.body?.mfaChallengeToken || '').trim();
    const rawCode = String(req.body?.code || '').trim();
    const fbToken = extractFirebaseAuthToken(req);

    const challenge = verifyMfaChallengeToken(challengeToken);
    if (!challenge || challenge.stage !== 'verify') {
      return res.status(401).json({
        ok: false,
        code: 'MFA_CHALLENGE_EXPIRED',
        error: 'Your 2-Step Verification window expired. Please sign in with Google again.'
      });
    }

    const email = normalizeAdminId(challenge.sub);
    const lockout = checkAccountLockout(email);
    if (lockout.locked) {
      return res.status(429).json({
        ok: false,
        code: 'ACCOUNT_LOCKED',
        error: `Account temporarily locked. Retry in ${lockout.retryAfterSec}s.`
      });
    }

    const mfaStore = readMfaStore();
    const record = mfaStore[email];
    if (!record || !record.totpEnabled || !record.totpSecretEnc) {
      return res.status(401).json({
        ok: false,
        code: 'MFA_REENROLL_REQUIRED',
        error: '2-Step Verification needs to be set up again. Please sign in with Google.'
      });
    }

    let verified = false;
    let usedBackupCode = false;
    await ensureTotpKeyHydratedFromCloud(fbToken);
    const secret = decryptTotpSecret(record.totpSecretEnc);

    if (secret && verifyTotpCode(secret, rawCode, `google-mfa:${email}`).valid) {
      verified = true;
    } else if (Array.isArray(record.totpBackupCodes) && record.totpBackupCodes.length > 0) {
      const backupCheck = consumeBackupCode(rawCode, record.totpBackupCodes);
      if (backupCheck.matched) {
        verified = true;
        usedBackupCode = true;
        record.totpBackupCodes = backupCheck.remaining;
      }
    }

    if (!verified && !secret) {
      // Server key changed after restart and stored TOTP secret cannot be decrypted — do not lock out the user
      return res.status(409).json({
        ok: false,
        code: 'MFA_REENROLL_REQUIRED',
        error:
          'Your 2-Step Verification key was rotated after a server restart. Click "Switch Google Account" and sign in with Google again to scan a fresh QR code.'
      });
    }

    if (!verified) {
      recordAccountFailure(email, req);
      logSecurityEvent({
        type: 'ADMIN_2FA_FAILED',
        severity: 'warn',
        ip: getClientIp(req),
        actor: email,
        route: '/api/admin/auth/verify-totp',
        detail: 'Invalid 2-Step Verification authenticator or backup code submitted.'
      });
      return res.status(401).json({
        ok: false,
        code: 'INVALID_2FA_CODE',
        error: 'Invalid 6-digit authenticator code or backup code.'
      });
    }

    clearAccountFailures(email);
    const nowIso = new Date().toISOString();
    record.lastLoginAt = nowIso;
    record.updatedAt = nowIso;
    mfaStore[email] = record;
    writeMfaStore(mfaStore);
    await syncSecurityConfigToFirestore('admin_mfa', mfaStore, fbToken);

    if (!challenge.isPrimaryOwner) {
      const users = readStaffUsers();
      const idx = users.findIndex((u) => u.id === challenge.userId && u.active);
      if (idx < 0) {
        return res.status(403).json({
          ok: false,
          code: 'ACCOUNT_SUSPENDED',
          error: 'This account is no longer active.'
        });
      }
      users[idx].lastLoginAt = nowIso;
      writeStaffUsers(users);
    }

    const { token, expiresAt } = signAdminSession({
      sub: email,
      userId: challenge.userId,
      fullName: challenge.fullName,
      staffRole: challenge.staffRole,
      allowedTabs: challenge.allowedTabs,
      isPrimaryOwner: challenge.isPrimaryOwner,
      method: 'google',
      mfaVerified: true
    });
    const csrf = rotateCsrfSession(req, res);

    logSecurityEvent({
      type: 'ADMIN_2FA_VERIFIED',
      severity: 'info',
      ip: getClientIp(req),
      actor: email,
      route: '/api/admin/auth/verify-totp',
      detail: usedBackupCode
        ? '2-Step Verification passed using single-use backup code.'
        : '2-Step Verification passed via Authenticator App.'
    });

    return res.json({
      ok: true,
      token,
      expiresAt,
      adminId: email,
      email,
      userId: challenge.userId,
      fullName: challenge.fullName,
      staffRole: challenge.staffRole,
      allowedTabs: challenge.allowedTabs,
      isPrimaryOwner: challenge.isPrimaryOwner,
      method: 'google',
      mfaVerified: true,
      usedBackupCode,
      csrfToken: csrf.csrfToken,
      csrfExpiresAt: csrf.expiresAt
    });
  });

  // Switch / Rotate Authenticator Device Step 1: Generate new local QR code & secret
  app.post('/api/admin/auth/totp/setup', requireAdminAuth, async (req, res) => {
    const session = getAdminSession(req)!;
    const email = normalizeAdminId(session.sub);
    const secret = generateTotpSecret();
    const otpauthUri = buildOtpAuthUri(email, secret, 'GFK Holidays Admin');
    const qrCodeDataUrl = await generateLocalQrDataUrl(otpauthUri);
    pendingTotpSecrets.set(`rotate:${email}`, {
      secret,
      expiresAt: Date.now() + MFA_SETUP_TTL_MS
    });
    return res.json({
      ok: true,
      secret,
      otpauthUri,
      qrCodeDataUrl,
      issuer: 'GFK Holidays Admin',
      account: email
    });
  });

  // Switch / Rotate Authenticator Device Step 2: Verify current + new 6-digit code & rotate backup codes
  app.post('/api/admin/auth/totp/enable', requireAdminAuth, async (req, res) => {
    const session = getAdminSession(req)!;
    const fbToken = extractFirebaseAuthToken(req);
    const email = normalizeAdminId(session.sub);
    const currentCode = String(req.body?.currentCode || '').trim();
    const newCode = String(req.body?.code || '').trim();

    const pending = pendingTotpSecrets.get(`rotate:${email}`);
    if (!pending || pending.expiresAt <= Date.now()) {
      pendingTotpSecrets.delete(`rotate:${email}`);
      return res.status(400).json({
        ok: false,
        error: '2-Step Verification setup expired. Click "Switch Authenticator App" again.'
      });
    }

    const mfaStore = readMfaStore();
    const existing = mfaStore[email];
    if (existing?.totpEnabled && existing.totpSecretEnc) {
      const currentSecret = decryptTotpSecret(existing.totpSecretEnc);
      const currentValid = Boolean(
        currentSecret && currentCode && verifyTotpCode(currentSecret, currentCode, `rotcur:${email}`).valid
      );
      if (!currentValid) {
        return res.status(401).json({
          ok: false,
          error: 'Enter a valid 6-digit code from your current Authenticator App first.'
        });
      }
    }

    const newCheck = verifyTotpCode(pending.secret, newCode, `rotnew:${email}`);
    if (!newCheck.valid) {
      return res.status(400).json({
        ok: false,
        error: 'The 6-digit code from your new Authenticator App did not match.'
      });
    }

    pendingTotpSecrets.delete(`rotate:${email}`);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const encryptedSecret = encryptTotpSecret(pending.secret);
    const { plaintextCodes, hashedCodes } = generateBackupCodes(8);

    mfaStore[email] = {
      email,
      totpEnabled: true,
      totpSecretEnc: encryptedSecret,
      totpBackupCodes: hashedCodes,
      enrolledAt: existing?.enrolledAt || nowIso,
      updatedAt: nowIso,
      lastLoginAt: existing?.lastLoginAt || nowIso,
      tokenValidAfter: nowMs
    };
    writeMfaStore(mfaStore);
    await persistAutoTotpKeyToCloud(fbToken);
    await syncSecurityConfigToFirestore('admin_mfa', mfaStore, fbToken);

    const refreshed = signAdminSession({
      sub: email,
      userId: session.userId,
      fullName: session.fullName,
      staffRole: session.staffRole,
      allowedTabs: session.allowedTabs,
      isPrimaryOwner: session.isPrimaryOwner,
      method: 'google',
      mfaVerified: true
    });
    const csrf = rotateCsrfSession(req, res);

    logSecurityEvent({
      type: 'ADMIN_2FA_ROTATED',
      severity: 'info',
      ip: getClientIp(req),
      actor: email,
      route: '/api/admin/auth/totp/enable',
      detail: 'Rotated Authenticator App 2FA secret and regenerated single-use backup codes.'
    });

    return res.json({
      ok: true,
      totpEnabled: true,
      backupCodes: plaintextCodes,
      token: refreshed.token,
      expiresAt: refreshed.expiresAt,
      csrfToken: csrf.csrfToken,
      csrfExpiresAt: csrf.expiresAt
    });
  });

  // Regenerate 8 fresh single-use backup codes (requires live 6-digit code)
  app.post('/api/admin/auth/totp/regenerate-backup-codes', requireAdminAuth, async (req, res) => {
    const session = getAdminSession(req)!;
    const fbToken = extractFirebaseAuthToken(req);
    const email = normalizeAdminId(session.sub);
    const code = String(req.body?.code || '').trim();

    const mfaStore = readMfaStore();
    const existing = mfaStore[email];
    const secret = existing?.totpSecretEnc ? decryptTotpSecret(existing.totpSecretEnc) : null;
    if (!existing?.totpEnabled || !secret || !verifyTotpCode(secret, code, `regen:${email}`).valid) {
      return res.status(401).json({
        ok: false,
        error: 'Enter a valid 6-digit Authenticator App code to regenerate backup codes.'
      });
    }

    const { plaintextCodes, hashedCodes } = generateBackupCodes(8);
    mfaStore[email] = {
      ...existing,
      totpBackupCodes: hashedCodes,
      updatedAt: new Date().toISOString()
    };
    writeMfaStore(mfaStore);
    await syncSecurityConfigToFirestore('admin_mfa', mfaStore, fbToken);

    logSecurityEvent({
      type: 'ADMIN_2FA_BACKUP_CODES_REGENERATED',
      severity: 'info',
      ip: getClientIp(req),
      actor: email,
      route: '/api/admin/auth/totp/regenerate-backup-codes',
      detail: 'Regenerated 8 single-use 2FA recovery codes.'
    });

    return res.json({ ok: true, backupCodes: plaintextCodes });
  });

  // 2-Step Verification is mandatory — cannot be turned off
  app.post('/api/admin/auth/totp/disable', requireAdminAuth, (_req, res) => {
    return res.status(403).json({
      ok: false,
      code: 'MFA_MANDATORY',
      error:
        '2-Step Verification is mandatory for all Admin Portal accounts and cannot be disabled. Use "Switch Authenticator App" to move to a new phone.'
    });
  });

  // Disabled legacy password reset/change endpoints (Google account passwords are managed by Google)
  app.post('/api/admin/auth/request-reset', (_req, res) => {
    return res.status(410).json({
      ok: false,
      code: 'GOOGLE_AUTH_REQUIRED',
      error: 'Admin Portal sign-in is linked to your Google / Gmail account. Manage your password in Google Account Security.'
    });
  });

  app.post('/api/admin/auth/confirm-reset', (_req, res) => {
    return res.status(410).json({
      ok: false,
      code: 'GOOGLE_AUTH_REQUIRED',
      error: 'Admin Portal sign-in is linked to your Google / Gmail account.'
    });
  });

  const legacyPasswordDisabled = (_req: express.Request, res: express.Response) => {
    return res.status(410).json({
      ok: false,
      code: 'GOOGLE_AUTH_REQUIRED',
      error: 'Admin Portal uses Google / Gmail Sign-In with mandatory 2-Step Verification (no local password).'
    });
  };
  app.post('/api/admin/auth/change-credentials', requireAdminAuth, legacyPasswordDisabled);
  app.post('/api/admin/auth/change-passcode', requireAdminAuth, legacyPasswordDisabled);

  // Sign-Out (revokes active Bearer token and clears CSRF session cookie immediately)
  app.post('/api/admin/auth/logout', (req, res) => {
    const session = getAdminSession(req);
    if (session?.jti) {
      pruneRevokedTokens();
      revokedTokenJtis.set(session.jti, session.exp);
    }
    clearCsrfSession(req, res);
    return res.json({ ok: true });
  });

  // --- ACCOUNT MANAGEMENT (AUTHORIZED GOOGLE / GMAIL USERS — SUPER ADMIN ONLY) ---

  app.get('/api/admin/users', requireSuperAdmin, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let staffUsers = readStaffUsers();
    let mfaStore = readMfaStore();
    const fbToken = extractFirebaseAuthToken(req);

    if (staffUsers.length === 0 && fbToken) {
      const cloudStaff = await fetchSecurityConfigFromFirestore<StoredStaffUser[]>(
        'admin_users',
        fbToken
      );
      if (Array.isArray(cloudStaff) && cloudStaff.length > 0) {
        writeStaffUsers(cloudStaff);
        staffUsers = readStaffUsers();
      }
    }
    if (Object.keys(mfaStore).length === 0 && fbToken) {
      const cloudMfa = await fetchSecurityConfigFromFirestore<Record<string, StoredGoogleMfaRecord>>(
        'admin_mfa',
        fbToken
      );
      if (cloudMfa && typeof cloudMfa === 'object' && Object.keys(cloudMfa).length > 0) {
        writeMfaStore(cloudMfa);
        mfaStore = readMfaStore();
      }
    }

    const ownerMfa = mfaStore[PRIMARY_OWNER_EMAIL];
    const primaryOwner = {
      email: PRIMARY_OWNER_EMAIL,
      fullName: 'Primary Owner',
      department: 'Executive Administration',
      staffRole: 'super_admin' as StaffRole,
      active: true,
      totpEnabled: Boolean(ownerMfa?.totpEnabled && ownerMfa?.totpSecretEnc),
      backupCodesRemaining: Array.isArray(ownerMfa?.totpBackupCodes)
        ? ownerMfa!.totpBackupCodes!.length
        : 0,
      lastLoginAt: ownerMfa?.lastLoginAt || null
    };

    const users = staffUsers.map((u) => sanitizeStaffUser(u, mfaStore[u.email]));
    return res.json({ ok: true, primaryOwner, users });
  });

  app.post('/api/admin/users', requireSuperAdmin, async (req, res) => {
    const session = getAdminSession(req)!;
    const fbToken = extractFirebaseAuthToken(req);
    const email = normalizeAdminId(req.body?.email ?? req.body?.employeeId);
    const fullName = String(req.body?.fullName || '').trim().slice(0, 80);
    const department = String(req.body?.department || 'Operations').trim().slice(0, 60);
    const staffRole = normalizeStaffRole(req.body?.staffRole);
    const allowedTabs = normalizeAllowedTabs(req.body?.allowedTabs, staffRole);

    if (!isValidEmail(email)) {
      return res.status(400).json({
        ok: false,
        error: 'Enter a valid Google / Gmail email address (e.g. staff@gfkholdings.com or name@gmail.com).'
      });
    }
    if (!fullName || fullName.length < 2) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter the user full name.'
      });
    }

    const primaryOwners = getPrimaryOwnerEmails();
    const existingUsers = readStaffUsers();
    if (primaryOwners.has(email) || existingUsers.some((u) => u.email === email)) {
      return res.status(409).json({
        ok: false,
        error: 'This Google email address already has Admin Portal access.'
      });
    }

    const newUser: StoredStaffUser = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      email,
      employeeId: email,
      fullName,
      department: department || 'Operations',
      staffRole,
      allowedTabs,
      active: true,
      createdAt: new Date().toISOString(),
      createdBy: session.sub
    };

    existingUsers.push(newUser);
    writeStaffUsers(existingUsers);
    await syncSecurityConfigToFirestore('admin_users', readStaffUsers(), fbToken);
    await syncAdminUserDocInFirestore(newUser, fbToken);

    logSecurityEvent({
      type: 'ADMIN_USER_ADDED',
      severity: 'info',
      ip: getClientIp(req),
      actor: session.sub,
      route: '/api/admin/users',
      detail: `Authorized Google account "${email}" with role "${staffRole}".`
    });

    const mfaStore = readMfaStore();
    return res.status(201).json({
      ok: true,
      user: sanitizeStaffUser(newUser, mfaStore[email])
    });
  });

  app.patch('/api/admin/users/:id', requireSuperAdmin, async (req, res) => {
    const session = getAdminSession(req)!;
    const fbToken = extractFirebaseAuthToken(req);
    const targetId = String(req.params.id || '').trim();
    const users = readStaffUsers();
    const idx = users.findIndex((u) => u.id === targetId);
    if (idx < 0) {
      return res.status(404).json({ ok: false, error: 'User account not found.' });
    }

    const current = users[idx];
    const nextRole =
      req.body?.staffRole !== undefined ? normalizeStaffRole(req.body.staffRole) : current.staffRole;
    const nextActive =
      req.body?.active !== undefined ? Boolean(req.body.active) : current.active;

    if (session.userId === current.id && (!nextActive || nextRole !== 'super_admin')) {
      return res.status(400).json({
        ok: false,
        error: 'You cannot suspend or remove Super Admin access from your own currently signed-in account.'
      });
    }

    const nextFullName =
      req.body?.fullName !== undefined
        ? String(req.body.fullName || '').trim().slice(0, 80)
        : current.fullName;
    if (!nextFullName || nextFullName.length < 2) {
      return res.status(400).json({ ok: false, error: 'User full name is required.' });
    }

    const nextDepartment =
      req.body?.department !== undefined
        ? String(req.body.department || '').trim().slice(0, 60) || 'Operations'
        : current.department;

    const nextAllowedTabs =
      req.body?.allowedTabs !== undefined || req.body?.staffRole !== undefined
        ? normalizeAllowedTabs(
            req.body?.allowedTabs !== undefined ? req.body.allowedTabs : undefined,
            nextRole
          )
        : current.allowedTabs;

    const nowMs = Date.now();
    users[idx] = {
      ...current,
      fullName: nextFullName,
      department: nextDepartment,
      staffRole: nextRole,
      allowedTabs: nextAllowedTabs,
      active: nextActive,
      ...(!nextActive ? { tokenValidAfter: nowMs } : {}),
      updatedAt: new Date(nowMs).toISOString()
    };

    writeStaffUsers(users);
    await syncSecurityConfigToFirestore('admin_users', readStaffUsers(), fbToken);
    await syncAdminUserDocInFirestore(users[idx], fbToken);

    logSecurityEvent({
      type: 'ADMIN_USER_UPDATED',
      severity: 'info',
      ip: getClientIp(req),
      actor: session.sub,
      route: `/api/admin/users/${targetId}`,
      detail: `Updated user "${current.email}" (role=${nextRole}, active=${nextActive}).`
    });

    const mfaStore = readMfaStore();
    return res.json({ ok: true, user: sanitizeStaffUser(users[idx], mfaStore[current.email]) });
  });

  // Super Admin can reset a team member's 2-Step Verification if they lose their Authenticator device
  app.post('/api/admin/users/:id/reset-2fa', requireSuperAdmin, async (req, res) => {
    const session = getAdminSession(req)!;
    const fbToken = extractFirebaseAuthToken(req);
    const targetId = String(req.params.id || '').trim();
    const users = readStaffUsers();
    const idx = users.findIndex((u) => u.id === targetId);
    if (idx < 0) {
      return res.status(404).json({ ok: false, error: 'User account not found.' });
    }

    const target = users[idx];
    const nowMs = Date.now();
    const mfaStore = readMfaStore();
    mfaStore[target.email] = {
      email: target.email,
      totpEnabled: false,
      updatedAt: new Date(nowMs).toISOString(),
      tokenValidAfter: nowMs
    };
    writeMfaStore(mfaStore);
    users[idx] = { ...target, tokenValidAfter: nowMs, updatedAt: new Date(nowMs).toISOString() };
    writeStaffUsers(users);

    await syncSecurityConfigToFirestore('admin_mfa', mfaStore, fbToken);
    await syncSecurityConfigToFirestore('admin_users', readStaffUsers(), fbToken);

    logSecurityEvent({
      type: 'ADMIN_USER_2FA_RESET',
      severity: 'warn',
      ip: getClientIp(req),
      actor: session.sub,
      route: `/api/admin/users/${targetId}/reset-2fa`,
      detail: `Reset 2-Step Verification for "${target.email}". User must re-enroll on next Google Sign-In.`
    });

    return res.json({
      ok: true,
      user: sanitizeStaffUser(users[idx], mfaStore[target.email])
    });
  });

  app.delete('/api/admin/users/:id', requireSuperAdmin, async (req, res) => {
    const session = getAdminSession(req)!;
    const fbToken = extractFirebaseAuthToken(req);
    const targetId = String(req.params.id || '').trim();
    if (session.userId === targetId) {
      return res.status(400).json({
        ok: false,
        error: 'You cannot remove your own currently signed-in account.'
      });
    }
    const users = readStaffUsers();
    const target = users.find((u) => u.id === targetId);
    if (!target) {
      return res.status(404).json({ ok: false, error: 'User account not found.' });
    }
    const nextUsers = users.filter((u) => u.id !== targetId);
    writeStaffUsers(nextUsers);

    const mfaStore = readMfaStore();
    delete mfaStore[target.email];
    writeMfaStore(mfaStore);

    await syncSecurityConfigToFirestore('admin_users', readStaffUsers(), fbToken);
    await syncSecurityConfigToFirestore('admin_mfa', mfaStore, fbToken);
    await deleteAdminUserDocInFirestore(target.email, fbToken);

    logSecurityEvent({
      type: 'ADMIN_USER_REMOVED',
      severity: 'warn',
      ip: getClientIp(req),
      actor: session.sub,
      route: `/api/admin/users/${targetId}`,
      detail: `Removed authorized Google user "${target.email}" from Admin Portal.`
    });

    return res.json({ ok: true });
  });

  // B2B Agent Login (strict server-side password or verified Google email check — zero fallback to another agency)
  app.post('/api/auth/agent-login', async (req, res) => {
    const limit = authRateLimit(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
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

    const lockout = checkAccountLockout(`agent:${email}`);
    if (lockout.locked) {
      return res.status(429).json({
        ok: false,
        code: 'ACCOUNT_LOCKED',
        error: `Too many failed login attempts. Retry in ${lockout.retryAfterSec}s.`
      });
    }

    const matched = agents.find(
      (a) => a && typeof a.email === 'string' && a.email.trim().toLowerCase() === email
    );
    if (!matched) {
      recordAccountFailure(`agent:${email}`, req);
      return res.status(401).json({
        ok: false,
        error: 'Invalid B2B partner email or password.'
      });
    }

    const storedPassword = String(matched.password || '').trim();
    if (!storedPassword || !timingSafeStringEqual(password, storedPassword)) {
      recordAccountFailure(`agent:${email}`, req);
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

    clearAccountFailures(`agent:${email}`);
    return res.json({ ok: true, agent: sanitizeAgentRecord(matched) });
  });
}
