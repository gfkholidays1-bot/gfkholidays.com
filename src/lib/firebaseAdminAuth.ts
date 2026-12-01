import QRCode from 'qrcode';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db } from './firebase';

export const PRIMARY_OWNER_EMAIL = 'isveenkaur07@gmail.com';
export const FIREBASE_DIRECT_TOKEN_PREFIX = 'firebase_direct_mfa:';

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

export interface FirebaseDirectBackupHash {
  salt: string;
  hash: string;
}

interface StoredFirebaseMfaRecord {
  email: string;
  totpEnabled: boolean;
  totpSecret: string;
  totpBackupCodes: FirebaseDirectBackupHash[];
  enrolledAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface FirebaseDirectAdminProfile {
  email: string;
  userId: string;
  fullName: string;
  department: string;
  staffRole: StaffRole;
  allowedTabs: string[];
  isPrimaryOwner: boolean;
}

export interface FirebaseDirectStaffUser {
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

export interface FirebaseDirectPrimaryOwnerInfo {
  email: string;
  fullName: string;
  department: string;
  staffRole: StaffRole;
  active: boolean;
  totpEnabled: boolean;
  backupCodesRemaining: number;
  lastLoginAt?: string | null;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MFA_DOC_ID = 'admin_mfa_firebase';
const STAFF_TABS_DOC_ID = 'admin_users_tabs';

export function isBackendApiMissing(res: Response): boolean {
  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  return res.status === 404 || !ct.includes('application/json');
}

function normalizeEmail(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

function bytesToBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function base32ToBytes(input: string): Uint8Array {
  const cleaned = String(input || '')
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateClientTotpSecret(): string {
  const randomBytes = new Uint8Array(20);
  crypto.getRandomValues(randomBytes);
  return bytesToBase32(randomBytes);
}

export function buildClientOtpAuthUri(
  email: string,
  secretBase32: string,
  issuer = 'GFK Holidays Admin'
): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secretBase32)}&issuer=${iss}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_SECONDS}`;
}

export async function generateClientQrDataUrl(otpauthUri: string): Promise<string> {
  try {
    return await QRCode.toDataURL(otpauthUri, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: 'M'
    });
  } catch {
    return '';
  }
}

async function computeTotpAtCounter(secretBase32: string, counter: number): Promise<string> {
  const keyBytes = base32ToBytes(secretBase32);
  const msg = new Uint8Array(8);
  let c = Math.floor(counter);
  for (let i = 7; i >= 0; i--) {
    msg[i] = c & 0xff;
    c = Math.floor(c / 256);
  }
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', cryptoKey, msg);
  const sig = new Uint8Array(sigBuf);
  const offset = sig[sig.length - 1] & 0x0f;
  const binCode =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(binCode % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

export async function verifyClientTotpCode(secretBase32: string, rawCode: string): Promise<boolean> {
  const clean = String(rawCode || '').replace(/\s|-/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const currentCounter = Math.floor(Date.now() / 1000 / TOTP_STEP_SECONDS);
  for (const drift of [-1, 0, 1]) {
    const expected = await computeTotpAtCounter(secretBase32, currentCounter + drift);
    if (expected === clean) return true;
  }
  return false;
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

export async function generateClientBackupCodes(
  count = 8
): Promise<{ plaintextCodes: string[]; hashedCodes: FirebaseDirectBackupHash[] }> {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const plaintextCodes: string[] = [];
  const hashedCodes: FirebaseDirectBackupHash[] = [];

  for (let i = 0; i < count; i++) {
    const rnd = new Uint8Array(8);
    crypto.getRandomValues(rnd);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += charset[rnd[j] % charset.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plaintextCodes.push(formatted);

    const saltBytes = new Uint8Array(12);
    crypto.getRandomValues(saltBytes);
    const salt = bytesToHex(saltBytes);
    const hash = await sha256Hex(`${salt}:${raw}`);
    hashedCodes.push({ salt, hash });
  }
  return { plaintextCodes, hashedCodes };
}

async function consumeClientBackupCode(
  rawCode: string,
  stored: FirebaseDirectBackupHash[]
): Promise<{ matched: boolean; remaining: FirebaseDirectBackupHash[] }> {
  const normalized = String(rawCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (normalized.length < 6 || !Array.isArray(stored) || stored.length === 0) {
    return { matched: false, remaining: stored || [] };
  }
  for (let i = 0; i < stored.length; i++) {
    const item = stored[i];
    if (!item?.salt || !item?.hash) continue;
    const candidate = await sha256Hex(`${item.salt}:${normalized}`);
    if (candidate === item.hash) {
      return {
        matched: true,
        remaining: [...stored.slice(0, i), ...stored.slice(i + 1)]
      };
    }
  }
  return { matched: false, remaining: stored };
}

async function readMfaStoreFromFirestore(): Promise<Record<string, StoredFirebaseMfaRecord>> {
  try {
    const snap = await getDoc(doc(db, 'security_config', MFA_DOC_ID));
    if (!snap.exists()) return {};
    const raw = snap.data()?.payloadJson;
    if (typeof raw !== 'string' || !raw.trim()) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function writeMfaStoreToFirestore(
  store: Record<string, StoredFirebaseMfaRecord>
): Promise<void> {
  await setDoc(doc(db, 'security_config', MFA_DOC_ID), {
    id: MFA_DOC_ID,
    payloadJson: JSON.stringify(store),
    updatedAt: new Date().toISOString()
  });
}

async function readCustomTabsMapFromFirestore(): Promise<
  Record<string, { allowedTabs: string[]; createdAt?: string; createdBy?: string }>
> {
  try {
    const snap = await getDoc(doc(db, 'security_config', STAFF_TABS_DOC_ID));
    if (!snap.exists()) return {};
    const raw = snap.data()?.payloadJson;
    if (typeof raw !== 'string' || !raw.trim()) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeCustomTabsMapToFirestore(
  map: Record<string, { allowedTabs: string[]; createdAt?: string; createdBy?: string }>
): Promise<void> {
  try {
    await setDoc(doc(db, 'security_config', STAFF_TABS_DOC_ID), {
      id: STAFF_TABS_DOC_ID,
      payloadJson: JSON.stringify(map),
      updatedAt: new Date().toISOString()
    });
  } catch {
    // Non-fatal fallback
  }
}

export async function beginFirebaseDirectAdminLogin(user: User): Promise<
  | {
      ok: false;
      error: string;
    }
  | {
      ok: true;
      stage: 'setup';
      profile: FirebaseDirectAdminProfile;
      secret: string;
      otpauthUri: string;
      qrCodeDataUrl: string;
    }
  | {
      ok: true;
      stage: 'verify';
      profile: FirebaseDirectAdminProfile;
    }
> {
  const email = normalizeEmail(user.email);
  if (!email || !user.emailVerified) {
    return {
      ok: false,
      error: 'Could not verify your Google email address. Please sign in with a verified Google account.'
    };
  }

  const isPrimaryOwner = email === PRIMARY_OWNER_EMAIL;
  let profile: FirebaseDirectAdminProfile;

  if (isPrimaryOwner) {
    profile = {
      email,
      userId: 'owner',
      fullName: user.displayName || 'Primary Owner',
      department: 'Executive',
      staffRole: 'super_admin',
      allowedTabs: [...ALL_PORTAL_TABS],
      isPrimaryOwner: true
    };
  } else {
    try {
      const userSnap = await getDoc(doc(db, 'admin_users', email));
      if (!userSnap.exists()) {
        return {
          ok: false,
          error: `Access denied for ${email}. Only ${PRIMARY_OWNER_EMAIL} and users added in Account Management are permitted.`
        };
      }
      const data = userSnap.data() as any;
      if (!data?.active) {
        return {
          ok: false,
          error: 'This account has been suspended. Please contact your Super Admin.'
        };
      }
      const staffRole: StaffRole =
        data.staffRole === 'super_admin' ||
        data.staffRole === 'operations' ||
        data.staffRole === 'accounts' ||
        data.staffRole === 'catalog'
          ? data.staffRole
          : 'operations';
      const tabsMap = await readCustomTabsMapFromFirestore();
      const customTabs = tabsMap[email]?.allowedTabs;
      profile = {
        email,
        userId: `usr_${email}`,
        fullName: String(data.fullName || user.displayName || email),
        department: String(data.department || 'Operations'),
        staffRole,
        allowedTabs:
          staffRole === 'super_admin'
            ? [...ALL_PORTAL_TABS]
            : Array.isArray(customTabs) && customTabs.length > 0
            ? customTabs
            : [...DEFAULT_TABS_BY_ROLE[staffRole]],
        isPrimaryOwner: false
      };
    } catch {
      return {
        ok: false,
        error: `Access denied for ${email}. Only ${PRIMARY_OWNER_EMAIL} and users added in Account Management are permitted.`
      };
    }
  }

  const mfaStore = await readMfaStoreFromFirestore();
  const existing = mfaStore[email];

  if (existing?.totpEnabled && existing?.totpSecret) {
    return {
      ok: true,
      stage: 'verify',
      profile
    };
  }

  const secret = generateClientTotpSecret();
  const otpauthUri = buildClientOtpAuthUri(email, secret, 'GFK Holidays Admin');
  const qrCodeDataUrl = await generateClientQrDataUrl(otpauthUri);

  return {
    ok: true,
    stage: 'setup',
    profile,
    secret,
    otpauthUri,
    qrCodeDataUrl
  };
}

export async function completeFirebaseDirect2faSetup(params: {
  profile: FirebaseDirectAdminProfile;
  secret: string;
  code: string;
}): Promise<
  | { ok: false; error: string }
  | {
      ok: true;
      token: string;
      expiresAt: number;
      backupCodes: string[];
      profile: FirebaseDirectAdminProfile;
    }
> {
  const valid = await verifyClientTotpCode(params.secret, params.code);
  if (!valid) {
    return {
      ok: false,
      error: 'That 6-digit authenticator code did not match. Check your phone clock and try again.'
    };
  }

  const { plaintextCodes, hashedCodes } = await generateClientBackupCodes(8);
  const nowIso = new Date().toISOString();
  const store = await readMfaStoreFromFirestore();
  store[params.profile.email] = {
    email: params.profile.email,
    totpEnabled: true,
    totpSecret: params.secret,
    totpBackupCodes: hashedCodes,
    enrolledAt: nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso
  };
  await writeMfaStoreToFirestore(store);

  return {
    ok: true,
    token: `${FIREBASE_DIRECT_TOKEN_PREFIX}${params.profile.email}`,
    expiresAt: Date.now() + SESSION_TTL_MS,
    backupCodes: plaintextCodes,
    profile: params.profile
  };
}

export async function verifyFirebaseDirect2fa(params: {
  profile: FirebaseDirectAdminProfile;
  code: string;
}): Promise<
  | { ok: false; error: string }
  | {
      ok: true;
      token: string;
      expiresAt: number;
      profile: FirebaseDirectAdminProfile;
    }
> {
  const store = await readMfaStoreFromFirestore();
  const record = store[params.profile.email];
  if (!record || !record.totpEnabled || !record.totpSecret) {
    return {
      ok: false,
      error: '2-Step Verification needs to be set up again. Please click Switch Google Account and sign in again.'
    };
  }

  let verified = await verifyClientTotpCode(record.totpSecret, params.code);
  if (!verified && Array.isArray(record.totpBackupCodes) && record.totpBackupCodes.length > 0) {
    const check = await consumeClientBackupCode(params.code, record.totpBackupCodes);
    if (check.matched) {
      verified = true;
      record.totpBackupCodes = check.remaining;
    }
  }

  if (!verified) {
    return {
      ok: false,
      error: 'Invalid 6-digit authenticator code or backup code.'
    };
  }

  const nowIso = new Date().toISOString();
  record.lastLoginAt = nowIso;
  record.updatedAt = nowIso;
  store[params.profile.email] = record;
  await writeMfaStoreToFirestore(store);

  return {
    ok: true,
    token: `${FIREBASE_DIRECT_TOKEN_PREFIX}${params.profile.email}`,
    expiresAt: Date.now() + SESSION_TTL_MS,
    profile: params.profile
  };
}

export async function getFirebaseDirectMyMfaStatus(): Promise<{
  email: string;
  fullName: string;
  staffRole: string;
  isPrimaryOwner: boolean;
  backupCodesRemaining: number;
  updatedAt: string | null;
} | null> {
  const user = auth.currentUser;
  const email = normalizeEmail(user?.email);
  if (!email) return null;
  const store = await readMfaStoreFromFirestore();
  const rec = store[email];
  const isPrimaryOwner = email === PRIMARY_OWNER_EMAIL;
  let staffRole = 'super_admin';
  let fullName = user?.displayName || (isPrimaryOwner ? 'Primary Owner' : email);

  if (!isPrimaryOwner) {
    try {
      const snap = await getDoc(doc(db, 'admin_users', email));
      if (snap.exists()) {
        const d = snap.data() as any;
        staffRole = String(d.staffRole || 'operations');
        fullName = String(d.fullName || fullName);
      }
    } catch {
      // Ignore
    }
  }

  return {
    email,
    fullName,
    staffRole,
    isPrimaryOwner,
    backupCodesRemaining: Array.isArray(rec?.totpBackupCodes) ? rec.totpBackupCodes.length : 0,
    updatedAt: rec?.updatedAt || rec?.enrolledAt || null
  };
}

export async function rotateFirebaseDirectTotp(params: {
  newSecret: string;
  currentCode: string;
  newCode: string;
}): Promise<{ ok: false; error: string } | { ok: true; backupCodes: string[] }> {
  const email = normalizeEmail(auth.currentUser?.email);
  if (!email) return { ok: false, error: 'Not signed in with Google.' };
  const store = await readMfaStoreFromFirestore();
  const rec = store[email];
  if (!rec?.totpSecret) {
    return { ok: false, error: 'Existing 2-Step Verification record not found.' };
  }
  const currentValid = await verifyClientTotpCode(rec.totpSecret, params.currentCode);
  if (!currentValid) {
    return { ok: false, error: 'Your current 6-digit authenticator code did not match.' };
  }
  const nextValid = await verifyClientTotpCode(params.newSecret, params.newCode);
  if (!nextValid) {
    return { ok: false, error: 'Your new Authenticator App 6-digit code did not match.' };
  }
  const { plaintextCodes, hashedCodes } = await generateClientBackupCodes(8);
  const nowIso = new Date().toISOString();
  store[email] = {
    ...rec,
    totpEnabled: true,
    totpSecret: params.newSecret,
    totpBackupCodes: hashedCodes,
    updatedAt: nowIso
  };
  await writeMfaStoreToFirestore(store);
  return { ok: true, backupCodes: plaintextCodes };
}

export async function regenerateFirebaseDirectBackupCodes(
  currentCode: string
): Promise<{ ok: false; error: string } | { ok: true; backupCodes: string[] }> {
  const email = normalizeEmail(auth.currentUser?.email);
  if (!email) return { ok: false, error: 'Not signed in with Google.' };
  const store = await readMfaStoreFromFirestore();
  const rec = store[email];
  if (!rec?.totpSecret) {
    return { ok: false, error: '2-Step Verification is not enrolled.' };
  }
  const valid = await verifyClientTotpCode(rec.totpSecret, currentCode);
  if (!valid) {
    return { ok: false, error: 'Invalid 6-digit Authenticator App code.' };
  }
  const { plaintextCodes, hashedCodes } = await generateClientBackupCodes(8);
  rec.totpBackupCodes = hashedCodes;
  rec.updatedAt = new Date().toISOString();
  store[email] = rec;
  await writeMfaStoreToFirestore(store);
  return { ok: true, backupCodes: plaintextCodes };
}

// Account Management CRUD directly against Firestore (`admin_users/{email}` + `security_config/*`)
export async function listFirebaseDirectUsers(): Promise<{
  primaryOwner: FirebaseDirectPrimaryOwnerInfo;
  users: FirebaseDirectStaffUser[];
}> {
  const [snap, mfaStore, tabsMap] = await Promise.all([
    getDocs(collection(db, 'admin_users')),
    readMfaStoreFromFirestore(),
    readCustomTabsMapFromFirestore()
  ]);

  const ownerMfa = mfaStore[PRIMARY_OWNER_EMAIL];
  const primaryOwner: FirebaseDirectPrimaryOwnerInfo = {
    email: PRIMARY_OWNER_EMAIL,
    fullName: 'Primary Owner',
    department: 'Executive',
    staffRole: 'super_admin',
    active: true,
    totpEnabled: Boolean(ownerMfa?.totpEnabled && ownerMfa?.totpSecret),
    backupCodesRemaining: Array.isArray(ownerMfa?.totpBackupCodes)
      ? ownerMfa.totpBackupCodes.length
      : 0,
    lastLoginAt: ownerMfa?.lastLoginAt || null
  };

  const users: FirebaseDirectStaffUser[] = [];
  snap.forEach((docSnap) => {
    const d = docSnap.data() as any;
    const email = normalizeEmail(d.email || docSnap.id);
    if (!email || email === PRIMARY_OWNER_EMAIL) return;
    const role: StaffRole =
      d.staffRole === 'super_admin' ||
      d.staffRole === 'operations' ||
      d.staffRole === 'accounts' ||
      d.staffRole === 'catalog'
        ? d.staffRole
        : 'operations';
    const mfa = mfaStore[email];
    const meta = tabsMap[email];
    users.push({
      id: `usr_${email}`,
      email,
      employeeId: email,
      fullName: String(d.fullName || email),
      department: String(d.department || 'Operations'),
      staffRole: role,
      allowedTabs:
        role === 'super_admin'
          ? [...ALL_PORTAL_TABS]
          : Array.isArray(meta?.allowedTabs) && meta.allowedTabs.length > 0
          ? meta.allowedTabs
          : [...DEFAULT_TABS_BY_ROLE[role]],
      active: Boolean(d.active),
      totpEnabled: Boolean(mfa?.totpEnabled && mfa?.totpSecret),
      backupCodesRemaining: Array.isArray(mfa?.totpBackupCodes) ? mfa.totpBackupCodes.length : 0,
      createdAt: meta?.createdAt || String(d.updatedAt || new Date().toISOString()),
      updatedAt: String(d.updatedAt || ''),
      createdBy: meta?.createdBy,
      lastLoginAt: mfa?.lastLoginAt
    });
  });

  users.sort((a, b) => a.email.localeCompare(b.email));
  return { primaryOwner, users };
}

export async function addFirebaseDirectUser(input: {
  email: string;
  fullName: string;
  department: string;
  staffRole: StaffRole;
  allowedTabs: string[];
}): Promise<FirebaseDirectStaffUser> {
  const email = normalizeEmail(input.email);
  if (email === PRIMARY_OWNER_EMAIL) {
    throw new Error(`${PRIMARY_OWNER_EMAIL} is already the Primary Owner.`);
  }
  const nowIso = new Date().toISOString();
  const payload = {
    email,
    fullName: input.fullName.trim().slice(0, 160),
    department: (input.department.trim() || 'Operations').slice(0, 100),
    staffRole: input.staffRole,
    active: true,
    updatedAt: nowIso
  };
  await setDoc(doc(db, 'admin_users', email), payload);

  const tabsMap = await readCustomTabsMapFromFirestore();
  tabsMap[email] = {
    allowedTabs:
      input.staffRole === 'super_admin' ? [...ALL_PORTAL_TABS] : input.allowedTabs,
    createdAt: nowIso,
    createdBy: normalizeEmail(auth.currentUser?.email) || PRIMARY_OWNER_EMAIL
  };
  await writeCustomTabsMapToFirestore(tabsMap);

  return {
    id: `usr_${email}`,
    email,
    employeeId: email,
    fullName: payload.fullName,
    department: payload.department,
    staffRole: payload.staffRole,
    allowedTabs: tabsMap[email].allowedTabs,
    active: true,
    totpEnabled: false,
    backupCodesRemaining: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    createdBy: tabsMap[email].createdBy
  };
}

export async function updateFirebaseDirectUser(
  user: FirebaseDirectStaffUser,
  patch: Partial<{
    fullName: string;
    department: string;
    staffRole: StaffRole;
    allowedTabs: string[];
    active: boolean;
  }>
): Promise<FirebaseDirectStaffUser> {
  const nowIso = new Date().toISOString();
  const nextRole = patch.staffRole || user.staffRole;
  const payload = {
    email: user.email,
    fullName: (patch.fullName ?? user.fullName).trim().slice(0, 160),
    department: ((patch.department ?? user.department).trim() || 'Operations').slice(0, 100),
    staffRole: nextRole,
    active: patch.active !== undefined ? Boolean(patch.active) : user.active,
    updatedAt: nowIso
  };
  await setDoc(doc(db, 'admin_users', user.email), payload);

  const nextTabs =
    nextRole === 'super_admin'
      ? [...ALL_PORTAL_TABS]
      : patch.allowedTabs || user.allowedTabs;

  const tabsMap = await readCustomTabsMapFromFirestore();
  tabsMap[user.email] = {
    ...(tabsMap[user.email] || {}),
    allowedTabs: nextTabs,
    createdAt: tabsMap[user.email]?.createdAt || user.createdAt
  };
  await writeCustomTabsMapToFirestore(tabsMap);

  return {
    ...user,
    fullName: payload.fullName,
    department: payload.department,
    staffRole: payload.staffRole,
    allowedTabs: nextTabs,
    active: payload.active,
    updatedAt: nowIso
  };
}

export async function resetFirebaseDirectUser2fa(
  user: FirebaseDirectStaffUser
): Promise<FirebaseDirectStaffUser> {
  const store = await readMfaStoreFromFirestore();
  delete store[user.email];
  await writeMfaStoreToFirestore(store);
  return {
    ...user,
    totpEnabled: false,
    backupCodesRemaining: 0
  };
}

export async function deleteFirebaseDirectUser(user: FirebaseDirectStaffUser): Promise<void> {
  await deleteDoc(doc(db, 'admin_users', user.email));
  const store = await readMfaStoreFromFirestore();
  if (store[user.email]) {
    delete store[user.email];
    await writeMfaStoreToFirestore(store);
  }
  const tabsMap = await readCustomTabsMapFromFirestore();
  if (tabsMap[user.email]) {
    delete tabsMap[user.email];
    await writeCustomTabsMapToFirestore(tabsMap);
  }
}
