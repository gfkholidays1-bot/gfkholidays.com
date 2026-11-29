import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type express from 'express';
import { clearCsrfSession, rotateCsrfSession } from './csrfProtection';

const OWNER_ADMIN_EMAILS = new Set(['isveenkaur07@gmail.com']);
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

// Slow memory-hard password hashing parameters (scrypt N=16384, r=8, p=1, 256-bit random salt, 512-bit key)
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const SALT_BYTES = 32;

const ADMIN_ID_PATTERN = /^[a-z0-9._@-]{3,64}$/;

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

// Precomputed dummy salt/hash used for constant-time scrypt execution when an ID does not match
const DUMMY_SALT = crypto.randomBytes(SALT_BYTES).toString('hex');
const DUMMY_HASH = crypto
  .scryptSync('dummy-timing-equalizer-secret', DUMMY_SALT, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM
  })
  .toString('hex');

interface ScryptHashMeta {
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

interface StoredAdminAuth extends ScryptHashMeta {
  adminId: string;
  fullName?: string;
  claimedAt: string;
  updatedAt?: string;
}

export interface StoredStaffUser extends ScryptHashMeta {
  id: string;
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
}

export interface SanitizedStaffUser {
  id: string;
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
}

export interface AdminSessionPayload {
  sub: string;
  userId: string;
  fullName: string;
  role: 'admin';
  staffRole: StaffRole;
  allowedTabs: string[];
  isPrimaryOwner: boolean;
  method: 'credentials' | 'google';
  jti: string;
  iat: number;
  exp: number;
}

export interface AdminAuthDeps {
  dataDir: string;
  getFirebaseApiKey: () => string;
  getFirestoreBaseUrl?: () => { baseUrl: string; apiKey: string };
  getAgents: () => any[];
}

// Per-process HMAC signing secret (prefers env secret; falls back to cryptographically random 32-byte key)
const SESSION_SIGNING_KEY: Buffer = process.env.ADMIN_SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.ADMIN_SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const revokedTokenJtis = new Map<string, number>();

// Live staff lookup hook populated when registerAdminAuthRoutes runs so suspended/deleted staff are revoked immediately
let liveStaffActiveCheck: ((userId: string) => StoredStaffUser | null) | null = null;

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

export function sanitizeStaffUser(user: StoredStaffUser): SanitizedStaffUser {
  return {
    id: user.id,
    employeeId: user.employeeId,
    fullName: user.fullName,
    department: user.department,
    staffRole: user.staffRole,
    allowedTabs: user.allowedTabs,
    active: Boolean(user.active),
    createdAt: user.createdAt,
    ...(user.updatedAt ? { updatedAt: user.updatedAt } : {}),
    ...(user.createdBy ? { createdBy: user.createdBy } : {}),
    ...(user.lastLoginAt ? { lastLoginAt: user.lastLoginAt } : {})
  };
}

/**
 * Derives a slow, salted scrypt hash from a plaintext password.
 * The plaintext password is NEVER persisted — only the random salt, parameters, and derived key hash are returned.
 */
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

function signAdminSession(input: {
  sub: string;
  userId: string;
  fullName: string;
  staffRole: StaffRole;
  allowedTabs: string[];
  isPrimaryOwner: boolean;
  method: 'credentials' | 'google';
}): { token: string; expiresAt: number } {
  const now = Date.now();
  const payload: AdminSessionPayload = {
    sub: input.sub,
    userId: input.userId,
    fullName: input.fullName,
    role: 'admin',
    staffRole: input.staffRole,
    allowedTabs: input.allowedTabs,
    isPrimaryOwner: input.isPrimaryOwner,
    method: input.method,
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
    if (!parsed || parsed.role !== 'admin' || !parsed.exp || parsed.exp <= Date.now()) {
      return null;
    }
    if (parsed.jti && revokedTokenJtis.has(parsed.jti)) {
      return null;
    }
    // Live check for employee accounts: immediately revoke if suspended or removed, and sync live role/tabs
    if (parsed.userId && parsed.userId.startsWith('emp_') && liveStaffActiveCheck) {
      const liveUser = liveStaffActiveCheck(parsed.userId);
      if (!liveUser || !liveUser.active) {
        return null;
      }
      return {
        ...parsed,
        sub: liveUser.employeeId,
        fullName: liveUser.fullName,
        staffRole: liveUser.staffRole,
        allowedTabs: liveUser.allowedTabs
      };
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
      isPrimaryOwner: parsed.isPrimaryOwner ?? true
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
      error: 'Admin sign-in is required for this action.'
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
      error: 'Admin sign-in is required for this action.'
    });
  }
  if (session.staffRole !== 'super_admin') {
    return res.status(403).json({
      ok: false,
      code: 'SUPER_ADMIN_REQUIRED',
      error: 'Only a Super Admin can manage company staff accounts.'
    });
  }
  return next();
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
  const staffFilePath = path.join(deps.dataDir, 'admin-users.json');
  const authRateLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 12 });

  const extractFirebaseAuthToken = (req: express.Request): string => {
    const fromHeader = String(req.headers['x-firebase-auth'] || '').trim();
    if (fromHeader) return fromHeader;
    const fromBody = String((req.body as any)?.firebaseIdToken || '').trim();
    return fromBody;
  };

  // Persists ONLY salted slow scrypt hash JSON (never plaintext passwords) to Firestore security_config/{docId}
  // using the verified Owner Firebase ID token against strict firestore.rules (isAdmin() only).
  const syncSecurityConfigToFirestore = async (
    docId: 'admin_auth' | 'admin_users',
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
    docId: 'admin_auth' | 'admin_users',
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

  const ensureDataDir = () => {
    if (!fs.existsSync(deps.dataDir)) {
      fs.mkdirSync(deps.dataDir, { recursive: true });
    }
  };

  const readStoredAdminAuth = (): StoredAdminAuth | null => {
    try {
      if (fs.existsSync(authFilePath)) {
        const parsed = JSON.parse(fs.readFileSync(authFilePath, 'utf-8'));
        if (parsed?.salt && parsed?.hash) {
          return {
            adminId: normalizeAdminId(parsed.adminId || 'admin'),
            fullName: parsed.fullName ? String(parsed.fullName) : 'Primary Admin',
            algorithm: 'scrypt',
            scryptParams: {
              N: Number(parsed.scryptParams?.N) || SCRYPT_N,
              r: Number(parsed.scryptParams?.r) || SCRYPT_R,
              p: Number(parsed.scryptParams?.p) || SCRYPT_P,
              keyLen: Number(parsed.scryptParams?.keyLen) || SCRYPT_KEY_LEN
            },
            salt: String(parsed.salt),
            hash: String(parsed.hash),
            claimedAt: String(parsed.claimedAt || new Date().toISOString()),
            updatedAt: parsed.updatedAt ? String(parsed.updatedAt) : undefined
          };
        }
      }
    } catch {
      // Ignore malformed file
    }
    return null;
  };

  // Stores ONLY Admin ID + scrypt parameters + random salt + derived hash (never plaintext password)
  const writeStoredAdminAuth = (record: StoredAdminAuth) => {
    ensureDataDir();
    const safeRecord: StoredAdminAuth = {
      adminId: record.adminId,
      fullName: record.fullName || 'Primary Admin',
      algorithm: 'scrypt',
      scryptParams: record.scryptParams,
      salt: record.salt,
      hash: record.hash,
      claimedAt: record.claimedAt,
      ...(record.updatedAt ? { updatedAt: record.updatedAt } : {})
    };
    fs.writeFileSync(authFilePath, JSON.stringify(safeRecord, null, 2), {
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
            .filter((u) => u && u.id && u.employeeId && u.salt && u.hash)
            .map((u) => {
              const role = normalizeStaffRole(u.staffRole);
              return {
                id: String(u.id),
                employeeId: normalizeAdminId(u.employeeId),
                fullName: String(u.fullName || u.employeeId).trim(),
                department: String(u.department || 'Operations').trim(),
                staffRole: role,
                allowedTabs: normalizeAllowedTabs(u.allowedTabs, role),
                active: u.active !== false,
                algorithm: 'scrypt' as const,
                scryptParams: {
                  N: Number(u.scryptParams?.N) || SCRYPT_N,
                  r: Number(u.scryptParams?.r) || SCRYPT_R,
                  p: Number(u.scryptParams?.p) || SCRYPT_P,
                  keyLen: Number(u.scryptParams?.keyLen) || SCRYPT_KEY_LEN
                },
                salt: String(u.salt),
                hash: String(u.hash),
                createdAt: String(u.createdAt || new Date().toISOString()),
                ...(u.updatedAt ? { updatedAt: String(u.updatedAt) } : {}),
                ...(u.createdBy ? { createdBy: String(u.createdBy) } : {}),
                ...(u.lastLoginAt ? { lastLoginAt: String(u.lastLoginAt) } : {})
              };
            });
        }
      }
    } catch {
      // Ignore malformed file
    }
    return [];
  };

  const writeStaffUsers = (users: StoredStaffUser[]) => {
    ensureDataDir();
    // Explicitly whitelist fields so plaintext passwords can NEVER be persisted
    const safeList: StoredStaffUser[] = users.map((u) => ({
      id: u.id,
      employeeId: u.employeeId,
      fullName: u.fullName,
      department: u.department,
      staffRole: u.staffRole,
      allowedTabs: u.allowedTabs,
      active: Boolean(u.active),
      algorithm: 'scrypt',
      scryptParams: u.scryptParams,
      salt: u.salt,
      hash: u.hash,
      createdAt: u.createdAt,
      ...(u.updatedAt ? { updatedAt: u.updatedAt } : {}),
      ...(u.createdBy ? { createdBy: u.createdBy } : {}),
      ...(u.lastLoginAt ? { lastLoginAt: u.lastLoginAt } : {})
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

  const getEnvAdminId = (): string => normalizeAdminId(process.env.ADMIN_ID || 'admin');
  const getEnvPasscode = (): string => String(process.env.ADMIN_PASSCODE || '').trim();

  // Check Admin Portal lock & active staff profile
  app.get('/api/admin/auth/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = getAdminSession(req);
    const fbToken = extractFirebaseAuthToken(req);

    let stored = readStoredAdminAuth();
    let staffList = readStaffUsers();

    // Hydrate from Firestore security_config if local server disk was reset and Owner Firebase token is present
    if (session?.isPrimaryOwner && fbToken) {
      if (!stored) {
        const cloudAuth = await fetchSecurityConfigFromFirestore<StoredAdminAuth>(
          'admin_auth',
          fbToken
        );
        if (cloudAuth?.salt && cloudAuth?.hash && cloudAuth?.adminId) {
          writeStoredAdminAuth(cloudAuth);
          stored = readStoredAdminAuth();
        }
      }
      if (staffList.length === 0) {
        const cloudStaff = await fetchSecurityConfigFromFirestore<StoredStaffUser[]>(
          'admin_users',
          fbToken
        );
        if (Array.isArray(cloudStaff) && cloudStaff.length > 0) {
          writeStaffUsers(cloudStaff);
          staffList = readStaffUsers();
        }
      }
    }

    const hasBootstrapEnv = Boolean(getEnvPasscode());

    return res.json({
      ok: true,
      configured: Boolean(stored) || hasBootstrapEnv || staffList.some((u) => u.active),
      authenticated: Boolean(session),
      authMethod: session?.method || null,
      // Only expose account metadata to an already-authenticated session
      ...(session
        ? {
            adminId: session.sub,
            userId: session.userId,
            fullName: session.fullName,
            staffRole: session.staffRole,
            allowedTabs: session.allowedTabs,
            isPrimaryOwner: session.isPrimaryOwner,
            canChangeAdminId: session.isPrimaryOwner,
            hasStoredDbPassword: Boolean(stored),
            requiresCurrentPassword:
              session.method !== 'google' &&
              (!session.isPrimaryOwner || Boolean(stored)),
            updatedAt: session.isPrimaryOwner
              ? stored?.updatedAt || stored?.claimedAt || null
              : staffList.find((u) => u.id === session.userId)?.updatedAt || null
          }
        : {}),
      adminEmailHint: 'Owner Google Sign-In enabled'
    });
  });

  // One-time first-run Primary Admin setup (stores ONLY salted slow scrypt hash; locks once claimed)
  app.post('/api/admin/auth/setup', (req, res) => {
    const limit = authRateLimit(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Too many attempts. Please wait ${limit.retryAfterSec}s before trying again.`
      });
    }

    if (readStoredAdminAuth() || getEnvPasscode() || readStaffUsers().length > 0) {
      return res.status(409).json({
        ok: false,
        error: 'Admin credentials are already configured. Please sign in with your ID and password.'
      });
    }

    const adminId = normalizeAdminId(req.body?.adminId);
    const password = String(req.body?.password ?? req.body?.passcode ?? '').trim();

    if (!isValidAdminId(adminId)) {
      return res.status(400).json({
        ok: false,
        error: 'Admin ID must be 3–64 characters using letters, numbers, dots, underscores, hyphens, or @.'
      });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        ok: false,
        error: 'Choose a strong password of at least 8 characters.'
      });
    }

    const hashed = hashPasswordSlow(password);
    writeStoredAdminAuth({
      adminId,
      fullName: 'Primary Admin',
      algorithm: hashed.algorithm,
      scryptParams: hashed.scryptParams,
      salt: hashed.salt,
      hash: hashed.hash,
      claimedAt: new Date().toISOString()
    });

    const { token, expiresAt } = signAdminSession({
      sub: adminId,
      userId: 'owner',
      fullName: 'Primary Admin',
      staffRole: 'super_admin',
      allowedTabs: [...ALL_PORTAL_TABS],
      isPrimaryOwner: true,
      method: 'credentials'
    });
    const csrf = rotateCsrfSession(req, res);
    return res.json({
      ok: true,
      token,
      expiresAt,
      adminId,
      fullName: 'Primary Admin',
      staffRole: 'super_admin',
      allowedTabs: [...ALL_PORTAL_TABS],
      method: 'credentials',
      csrfToken: csrf.csrfToken,
      csrfExpiresAt: csrf.expiresAt
    });
  });

  // Unified Admin & Company Employee Sign-In (works completely standalone outside Google Workspace)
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
      if (
        !verifiedUser ||
        !verifiedUser.emailVerified ||
        !OWNER_ADMIN_EMAILS.has(verifiedUser.email)
      ) {
        return res.status(403).json({
          ok: false,
          error: 'This Google account is not authorized to access the Admin Portal.'
        });
      }
      // Hydrate Primary Admin & Staff salted hashes from Firestore security_config if container restarted
      if (!readStoredAdminAuth()) {
        const cloudAuth = await fetchSecurityConfigFromFirestore<StoredAdminAuth>(
          'admin_auth',
          firebaseIdToken
        );
        if (cloudAuth?.salt && cloudAuth?.hash && cloudAuth?.adminId) {
          writeStoredAdminAuth(cloudAuth);
        }
      }
      if (readStaffUsers().length === 0) {
        const cloudStaff = await fetchSecurityConfigFromFirestore<StoredStaffUser[]>(
          'admin_users',
          firebaseIdToken
        );
        if (Array.isArray(cloudStaff) && cloudStaff.length > 0) {
          writeStaffUsers(cloudStaff);
        }
      }
      const hydratedStored = readStoredAdminAuth();
      const { token, expiresAt } = signAdminSession({
        sub: hydratedStored?.adminId || verifiedUser.email,
        userId: 'owner',
        fullName: hydratedStored?.fullName || 'Owner Admin',
        staffRole: 'super_admin',
        allowedTabs: [...ALL_PORTAL_TABS],
        isPrimaryOwner: true,
        method: 'google'
      });
      const csrf = rotateCsrfSession(req, res);
      return res.json({
        ok: true,
        token,
        expiresAt,
        adminId: hydratedStored?.adminId || verifiedUser.email,
        fullName: hydratedStored?.fullName || 'Owner Admin',
        staffRole: 'super_admin',
        allowedTabs: [...ALL_PORTAL_TABS],
        method: 'google',
        email: verifiedUser.email,
        csrfToken: csrf.csrfToken,
        csrfExpiresAt: csrf.expiresAt
      });
    }

    const loginId = normalizeAdminId(req.body?.adminId ?? req.body?.employeeId);
    const password = String(req.body?.password ?? req.body?.passcode ?? '').trim();
    if (!loginId || !password) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter both your ID and password.'
      });
    }

    const stored = readStoredAdminAuth();
    const envPasscode = getEnvPasscode();
    const staffUsers = readStaffUsers();

    if (!stored && !envPasscode && staffUsers.length === 0) {
      return res.status(400).json({
        ok: false,
        code: 'SETUP_REQUIRED',
        error: 'Admin ID and password have not been set up yet.'
      });
    }

    // 1. Check Primary Super Admin (stored salted scrypt hash supersedes bootstrap env secret once rotated)
    if (stored) {
      if (timingSafeStringEqual(loginId, stored.adminId)) {
        if (!verifySlowPasswordHash(password, stored)) {
          return res.status(401).json({ ok: false, error: 'Invalid ID or password.' });
        }
        const { token, expiresAt } = signAdminSession({
          sub: stored.adminId,
          userId: 'owner',
          fullName: stored.fullName || 'Primary Admin',
          staffRole: 'super_admin',
          allowedTabs: [...ALL_PORTAL_TABS],
          isPrimaryOwner: true,
          method: 'credentials'
        });
        const csrf = rotateCsrfSession(req, res);
        return res.json({
          ok: true,
          token,
          expiresAt,
          adminId: stored.adminId,
          fullName: stored.fullName || 'Primary Admin',
          staffRole: 'super_admin',
          allowedTabs: [...ALL_PORTAL_TABS],
          method: 'credentials',
          csrfToken: csrf.csrfToken,
          csrfExpiresAt: csrf.expiresAt
        });
      }
    } else if (envPasscode) {
      // Bootstrap primary login before in-app rotation
      if (timingSafeStringEqual(loginId, getEnvAdminId())) {
        if (!timingSafeStringEqual(password, envPasscode)) {
          return res.status(401).json({ ok: false, error: 'Invalid ID or password.' });
        }
        const { token, expiresAt } = signAdminSession({
          sub: getEnvAdminId(),
          userId: 'owner',
          fullName: 'Primary Admin',
          staffRole: 'super_admin',
          allowedTabs: [...ALL_PORTAL_TABS],
          isPrimaryOwner: true,
          method: 'credentials'
        });
        const csrf = rotateCsrfSession(req, res);
        return res.json({
          ok: true,
          token,
          expiresAt,
          adminId: getEnvAdminId(),
          fullName: 'Primary Admin',
          staffRole: 'super_admin',
          allowedTabs: [...ALL_PORTAL_TABS],
          method: 'credentials',
          csrfToken: csrf.csrfToken,
          csrfExpiresAt: csrf.expiresAt
        });
      }
    }

    // 2. Check Company Staff / Employee Directory (salted slow scrypt hash per employee)
    const matchedEmployee = staffUsers.find((u) => timingSafeStringEqual(loginId, u.employeeId));
    if (matchedEmployee) {
      const passOk = verifySlowPasswordHash(password, matchedEmployee);
      if (!passOk) {
        return res.status(401).json({ ok: false, error: 'Invalid ID or password.' });
      }
      if (!matchedEmployee.active) {
        return res.status(403).json({
          ok: false,
          error: 'This employee account is suspended. Please contact your Super Admin.'
        });
      }
      matchedEmployee.lastLoginAt = new Date().toISOString();
      writeStaffUsers(staffUsers);

      const { token, expiresAt } = signAdminSession({
        sub: matchedEmployee.employeeId,
        userId: matchedEmployee.id,
        fullName: matchedEmployee.fullName,
        staffRole: matchedEmployee.staffRole,
        allowedTabs: matchedEmployee.allowedTabs,
        isPrimaryOwner: false,
        method: 'credentials'
      });
      const csrf = rotateCsrfSession(req, res);
      return res.json({
        ok: true,
        token,
        expiresAt,
        adminId: matchedEmployee.employeeId,
        userId: matchedEmployee.id,
        fullName: matchedEmployee.fullName,
        staffRole: matchedEmployee.staffRole,
        allowedTabs: matchedEmployee.allowedTabs,
        method: 'credentials',
        csrfToken: csrf.csrfToken,
        csrfExpiresAt: csrf.expiresAt
      });
    }

    // Constant-time dummy scrypt execution when ID does not match any account
    verifySlowPasswordHash(password, {
      salt: DUMMY_SALT,
      hash: DUMMY_HASH,
      scryptParams: { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, keyLen: SCRYPT_KEY_LEN }
    });
    return res.status(401).json({ ok: false, error: 'Invalid ID or password.' });
  });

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

  // Self-service password/ID rotation & first-time database credential setup
  const handleChangeCredentials = async (req: express.Request, res: express.Response) => {
    const session = getAdminSession(req);
    if (!session) {
      return res.status(401).json({ ok: false, error: 'Admin sign-in is required.' });
    }

    const fbToken = extractFirebaseAuthToken(req);
    const currentPassword = String(req.body?.currentPassword || '').trim();
    const newPassword = String(req.body?.newPassword ?? req.body?.newPasscode ?? '').trim();
    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({
        ok: false,
        error: 'New password must be between 8 and 128 characters.'
      });
    }

    // A) Company Employee rotating their own password
    if (!session.isPrimaryOwner && session.userId.startsWith('emp_')) {
      const staffUsers = readStaffUsers();
      const idx = staffUsers.findIndex((u) => u.id === session.userId);
      if (idx < 0 || !staffUsers[idx].active) {
        return res.status(403).json({ ok: false, error: 'Active employee account not found.' });
      }
      if (!currentPassword || !verifySlowPasswordHash(currentPassword, staffUsers[idx])) {
        return res.status(401).json({ ok: false, error: 'Current password is incorrect.' });
      }
      const hashed = hashPasswordSlow(newPassword);
      staffUsers[idx] = {
        ...staffUsers[idx],
        algorithm: hashed.algorithm,
        scryptParams: hashed.scryptParams,
        salt: hashed.salt,
        hash: hashed.hash,
        updatedAt: new Date().toISOString()
      };
      writeStaffUsers(staffUsers);
      const syncedToFirestore = await syncSecurityConfigToFirestore(
        'admin_users',
        readStaffUsers(),
        fbToken
      );

      const refreshed = signAdminSession({
        sub: staffUsers[idx].employeeId,
        userId: staffUsers[idx].id,
        fullName: staffUsers[idx].fullName,
        staffRole: staffUsers[idx].staffRole,
        allowedTabs: staffUsers[idx].allowedTabs,
        isPrimaryOwner: false,
        method: 'credentials'
      });
      const csrf = rotateCsrfSession(req, res);
      return res.json({
        ok: true,
        adminId: staffUsers[idx].employeeId,
        syncedToFirestore,
        token: refreshed.token,
        expiresAt: refreshed.expiresAt,
        csrfToken: csrf.csrfToken,
        csrfExpiresAt: csrf.expiresAt
      });
    }

    // B) Primary Owner / Super Admin setting or rotating permanent Admin ID & Password directly in the database
    const existing = readStoredAdminAuth();
    const nextAdminId = normalizeAdminId(
      req.body?.newAdminId || existing?.adminId || getEnvAdminId()
    );

    // Require currentPassword ONLY after permanent database credentials already exist
    // (First-time setup by an already-authenticated Primary Owner or Owner Google sign-in does not require an old password)
    if (session.method !== 'google' && existing) {
      const verifiedAgainstStored = currentPassword
        ? verifySlowPasswordHash(currentPassword, existing)
        : false;
      if (!verifiedAgainstStored) {
        return res.status(401).json({ ok: false, error: 'Current password is incorrect.' });
      }
    }

    if (!isValidAdminId(nextAdminId)) {
      return res.status(400).json({
        ok: false,
        error: 'Admin ID must be 3–64 characters using letters, numbers, dots, underscores, hyphens, or @.'
      });
    }

    // Ensure new Primary Admin ID does not collide with an existing employee ID
    const staffCollision = readStaffUsers().some((u) => u.employeeId === nextAdminId);
    if (staffCollision) {
      return res.status(409).json({
        ok: false,
        error: 'That ID is already assigned to a company employee. Choose a different Admin ID.'
      });
    }

    const hashed = hashPasswordSlow(newPassword);
    const nextRecord: StoredAdminAuth = {
      adminId: nextAdminId,
      fullName: existing?.fullName || 'Primary Admin',
      algorithm: hashed.algorithm,
      scryptParams: hashed.scryptParams,
      salt: hashed.salt,
      hash: hashed.hash,
      claimedAt: existing?.claimedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    writeStoredAdminAuth(nextRecord);
    const syncedToFirestore = await syncSecurityConfigToFirestore(
      'admin_auth',
      nextRecord,
      fbToken
    );

    const refreshed = signAdminSession({
      sub: nextAdminId,
      userId: 'owner',
      fullName: nextRecord.fullName || 'Primary Admin',
      staffRole: 'super_admin',
      allowedTabs: [...ALL_PORTAL_TABS],
      isPrimaryOwner: true,
      method: session.method
    });
    const csrf = rotateCsrfSession(req, res);
    return res.json({
      ok: true,
      adminId: nextAdminId,
      hasStoredDbPassword: true,
      syncedToFirestore,
      token: refreshed.token,
      expiresAt: refreshed.expiresAt,
      csrfToken: csrf.csrfToken,
      csrfExpiresAt: csrf.expiresAt
    });
  };

  app.post('/api/admin/auth/change-credentials', requireAdminAuth, handleChangeCredentials);
  app.post('/api/admin/auth/change-passcode', requireAdminAuth, handleChangeCredentials);

  // --- COMPANY STAFF & EMPLOYEE DIRECTORY (STANDALONE, SUPER ADMIN ONLY, SALTED SLOW SCRYPT HASHES) ---

  app.get('/api/admin/users', requireSuperAdmin, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let staffUsers = readStaffUsers();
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
    const users = staffUsers.map(sanitizeStaffUser);
    return res.json({ ok: true, users });
  });

  app.post('/api/admin/users', requireSuperAdmin, async (req, res) => {
    const session = getAdminSession(req)!;
    const fbToken = extractFirebaseAuthToken(req);
    const employeeId = normalizeAdminId(req.body?.employeeId);
    const fullName = String(req.body?.fullName || '').trim().slice(0, 80);
    const department = String(req.body?.department || 'Operations').trim().slice(0, 60);
    const staffRole = normalizeStaffRole(req.body?.staffRole);
    const allowedTabs = normalizeAllowedTabs(req.body?.allowedTabs, staffRole);
    const password = String(req.body?.password || '').trim();

    if (!isValidAdminId(employeeId)) {
      return res.status(400).json({
        ok: false,
        error: 'Employee ID must be 3–64 characters using letters, numbers, dots, underscores, hyphens, or @.'
      });
    }
    if (!fullName || fullName.length < 2) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter the employee full name.'
      });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        ok: false,
        error: 'Initial password must be at least 8 characters.'
      });
    }

    const storedPrimary = readStoredAdminAuth();
    const primaryId = storedPrimary ? storedPrimary.adminId : getEnvPasscode() ? getEnvAdminId() : '';
    const existingUsers = readStaffUsers();

    if (
      (primaryId && primaryId === employeeId) ||
      existingUsers.some((u) => u.employeeId === employeeId)
    ) {
      return res.status(409).json({
        ok: false,
        error: 'An account with this Employee ID already exists.'
      });
    }

    const hashed = hashPasswordSlow(password);
    const newUser: StoredStaffUser = {
      id: `emp_${crypto.randomBytes(8).toString('hex')}`,
      employeeId,
      fullName,
      department: department || 'Operations',
      staffRole,
      allowedTabs,
      active: true,
      algorithm: hashed.algorithm,
      scryptParams: hashed.scryptParams,
      salt: hashed.salt,
      hash: hashed.hash,
      createdAt: new Date().toISOString(),
      createdBy: session.sub
    };

    existingUsers.push(newUser);
    writeStaffUsers(existingUsers);
    await syncSecurityConfigToFirestore('admin_users', readStaffUsers(), fbToken);

    return res.status(201).json({
      ok: true,
      user: sanitizeStaffUser(newUser)
    });
  });

  app.patch('/api/admin/users/:id', requireSuperAdmin, async (req, res) => {
    const session = getAdminSession(req)!;
    const fbToken = extractFirebaseAuthToken(req);
    const targetId = String(req.params.id || '').trim();
    const users = readStaffUsers();
    const idx = users.findIndex((u) => u.id === targetId);
    if (idx < 0) {
      return res.status(404).json({ ok: false, error: 'Employee account not found.' });
    }

    const current = users[idx];
    const nextRole =
      req.body?.staffRole !== undefined ? normalizeStaffRole(req.body.staffRole) : current.staffRole;
    const nextActive =
      req.body?.active !== undefined ? Boolean(req.body.active) : current.active;

    // Prevent a Super Admin employee from locking themselves out
    if (session.userId === current.id && (!nextActive || nextRole !== 'super_admin')) {
      return res.status(400).json({
        ok: false,
        error: 'You cannot suspend or remove Super Admin access from your own signed-in account.'
      });
    }

    const nextFullName =
      req.body?.fullName !== undefined
        ? String(req.body.fullName || '').trim().slice(0, 80)
        : current.fullName;
    if (!nextFullName || nextFullName.length < 2) {
      return res.status(400).json({ ok: false, error: 'Employee full name is required.' });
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

    let passwordUpdate: ScryptHashMeta | null = null;
    if (req.body?.newPassword !== undefined && String(req.body.newPassword).trim() !== '') {
      const nextPass = String(req.body.newPassword).trim();
      if (nextPass.length < 8 || nextPass.length > 128) {
        return res.status(400).json({
          ok: false,
          error: 'Reset password must be between 8 and 128 characters.'
        });
      }
      passwordUpdate = hashPasswordSlow(nextPass);
    }

    users[idx] = {
      ...current,
      fullName: nextFullName,
      department: nextDepartment,
      staffRole: nextRole,
      allowedTabs: nextAllowedTabs,
      active: nextActive,
      ...(passwordUpdate
        ? {
            algorithm: passwordUpdate.algorithm,
            scryptParams: passwordUpdate.scryptParams,
            salt: passwordUpdate.salt,
            hash: passwordUpdate.hash
          }
        : {}),
      updatedAt: new Date().toISOString()
    };

    writeStaffUsers(users);
    await syncSecurityConfigToFirestore('admin_users', readStaffUsers(), fbToken);
    return res.json({ ok: true, user: sanitizeStaffUser(users[idx]) });
  });

  app.delete('/api/admin/users/:id', requireSuperAdmin, async (req, res) => {
    const session = getAdminSession(req)!;
    const fbToken = extractFirebaseAuthToken(req);
    const targetId = String(req.params.id || '').trim();
    if (session.userId === targetId) {
      return res.status(400).json({
        ok: false,
        error: 'You cannot delete your own currently signed-in account.'
      });
    }
    const users = readStaffUsers();
    const nextUsers = users.filter((u) => u.id !== targetId);
    if (nextUsers.length === users.length) {
      return res.status(404).json({ ok: false, error: 'Employee account not found.' });
    }
    writeStaffUsers(nextUsers);
    await syncSecurityConfigToFirestore('admin_users', readStaffUsers(), fbToken);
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
