import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

// Replay protection: tracks recently accepted (userId:step) pairs so a 6-digit code cannot be replayed
const usedTotpSteps = new Map<string, number>();

let cachedEncryptionKey: Buffer | null = null;
let keyFilePath = path.join(process.cwd(), 'data', '.totp-enc.key');

export function configureTotpKeyDir(dataDir: string): void {
  keyFilePath = path.join(dataDir, '.totp-enc.key');
  cachedEncryptionKey = null;
}

export function hasEnvTotpEncryptionKey(): boolean {
  return Boolean(
    String(process.env.ADMIN_TOTP_ENCRYPTION_KEY || '').trim() ||
      String(process.env.ADMIN_SESSION_SECRET || '').trim()
  );
}

export function getActiveAutoTotpKeyHex(): string | null {
  if (hasEnvTotpEncryptionKey()) return null;
  const key = getTotpEncryptionKey();
  return key.toString('hex');
}

export function hydrateAutoTotpKeyHex(hex: string): boolean {
  if (hasEnvTotpEncryptionKey()) return false;
  const cleaned = String(hex || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleaned)) return false;
  try {
    const dir = path.dirname(keyFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(keyFilePath, cleaned, {
      encoding: 'utf-8',
      mode: 0o600
    });
  } catch {
    // Keep hydrated key in memory even if disk write fails
  }
  cachedEncryptionKey = Buffer.from(cleaned, 'hex');
  return true;
}

export function hasLocalTotpKeyFile(): boolean {
  try {
    if (!fs.existsSync(keyFilePath)) return false;
    const hex = fs.readFileSync(keyFilePath, 'utf-8').trim();
    return /^[0-9a-f]{64}$/i.test(hex);
  } catch {
    return false;
  }
}

function getTotpEncryptionKey(): Buffer {
  if (cachedEncryptionKey) return cachedEncryptionKey;

  const envSecret =
    String(process.env.ADMIN_TOTP_ENCRYPTION_KEY || '').trim() ||
    String(process.env.ADMIN_SESSION_SECRET || '').trim();
  if (envSecret) {
    cachedEncryptionKey = crypto
      .createHash('sha256')
      .update(`gfk-totp-aes256:${envSecret}`)
      .digest();
    return cachedEncryptionKey;
  }

  try {
    const dir = path.dirname(keyFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(keyFilePath)) {
      const hex = fs.readFileSync(keyFilePath, 'utf-8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        cachedEncryptionKey = Buffer.from(hex, 'hex');
        return cachedEncryptionKey;
      }
    }
    const fresh = crypto.randomBytes(32);
    fs.writeFileSync(keyFilePath, fresh.toString('hex'), {
      encoding: 'utf-8',
      mode: 0o600
    });
    cachedEncryptionKey = fresh;
    return cachedEncryptionKey;
  } catch {
    cachedEncryptionKey = crypto.randomBytes(32);
    return cachedEncryptionKey;
  }
}

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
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
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20)); // 160-bit RFC 4226/6238 secret
}

export function buildOtpAuthUri(
  accountLabel: string,
  secretBase32: string,
  issuer = 'GFK Holidays Admin'
): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountLabel)}`;
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS)
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function computeTotpCodeForStep(secretBase32: string, step: number): string {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  const hi = Math.floor(step / 0x100000000);
  const lo = step >>> 0;
  counterBuf.writeUInt32BE(hi, 0);
  counterBuf.writeUInt32BE(lo, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, '0');
}

function pruneUsedTotpSteps() {
  const now = Date.now();
  for (const [k, expiresAt] of usedTotpSteps.entries()) {
    if (expiresAt <= now) usedTotpSteps.delete(k);
  }
}

export function verifyTotpCode(
  secretBase32: string,
  rawCode: string,
  replayNamespace?: string
): { valid: boolean; step?: number } {
  const cleanCode = String(rawCode || '').replace(/[\s-]+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return { valid: false };

  const currentStep = Math.floor(Date.now() / 1000 / TOTP_STEP_SECONDS);
  const codeBuf = Buffer.from(cleanCode, 'utf8');

  for (let delta = -2; delta <= 2; delta++) {
    const step = currentStep + delta;
    const expected = computeTotpCodeForStep(secretBase32, step);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      codeBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(codeBuf, expectedBuf)
    ) {
      if (replayNamespace) {
        pruneUsedTotpSteps();
        const replayKey = `${replayNamespace}:${step}`;
        if (usedTotpSteps.has(replayKey)) {
          return { valid: false };
        }
        usedTotpSteps.set(replayKey, Date.now() + 90_000);
      }
      return { valid: true, step };
    }
  }
  return { valid: false };
}

export function encryptTotpSecret(secretBase32: string): string {
  const key = getTotpEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${authTag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

export function decryptTotpSecret(encrypted: string): string | null {
  try {
    const parts = String(encrypted || '').split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const key = getTotpEncryptionKey();
    const iv = Buffer.from(parts[1], 'base64url');
    const authTag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return plain || null;
  } catch {
    return null;
  }
}

export interface HashedBackupCode {
  salt: string;
  hash: string;
}

export function generateBackupCodes(count = 8): {
  plaintextCodes: string[];
  hashedCodes: HashedBackupCode[];
} {
  const plaintextCodes: string[] = [];
  const hashedCodes: HashedBackupCode[] = [];
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  for (let i = 0; i < count; i++) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += chars[bytes[j] % chars.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plaintextCodes.push(formatted);

    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto
      .scryptSync(raw, salt, 32, { N: 16384, r: 8, p: 1 })
      .toString('hex');
    hashedCodes.push({ salt, hash: derived });
  }
  return { plaintextCodes, hashedCodes };
}

export function consumeBackupCode(
  rawCode: string,
  hashedCodes: HashedBackupCode[]
): { matched: boolean; remaining: HashedBackupCode[] } {
  const normalized = String(rawCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (normalized.length !== 8 || !Array.isArray(hashedCodes) || hashedCodes.length === 0) {
    return { matched: false, remaining: hashedCodes || [] };
  }

  for (let i = 0; i < hashedCodes.length; i++) {
    const entry = hashedCodes[i];
    if (!entry?.salt || !entry?.hash) continue;
    try {
      const derived = crypto.scryptSync(normalized, entry.salt, 32, { N: 16384, r: 8, p: 1 });
      const expected = Buffer.from(entry.hash, 'hex');
      if (derived.length === expected.length && crypto.timingSafeEqual(derived, expected)) {
        const remaining = [...hashedCodes.slice(0, i), ...hashedCodes.slice(i + 1)];
        return { matched: true, remaining };
      }
    } catch {
      // Continue
    }
  }
  return { matched: false, remaining: hashedCodes };
}
