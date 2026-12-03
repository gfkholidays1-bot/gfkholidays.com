import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import path from 'path';
import type express from 'express';

const DEFAULT_ALLOWED_HOST_PATTERNS = [
  'gfkholidays.com',
  '.gfkholidays.com',
  'aistudio.google.com',
  '.aistudio.google.com'
];

let auditLogPath = path.join(process.cwd(), 'data', 'security-audit.log');

export function configureSecurityAuditDir(dataDir: string): void {
  auditLogPath = path.join(dataDir, 'security-audit.log');
}

export function getClientIp(req: express.Request): string {
  const forwarded = String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  const candidate = forwarded || req.ip || req.socket?.remoteAddress || 'unknown';
  return candidate.replace(/^::ffff:/, '');
}

export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = String(ipRaw || '').trim().replace(/^::ffff:/, '');
  const version = net.isIP(ip);
  if (version === 0) return true;

  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  // IPv6 private/local checks
  const lower = ip.toLowerCase();
  if (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('ff')
  ) {
    return true;
  }
  return false;
}

export function parseConfiguredAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const raw = String(process.env.ALLOWED_ORIGINS || '').trim();
  if (raw) {
    for (const entry of raw.split(',')) {
      const cleaned = entry.trim();
      if (!cleaned) continue;
      try {
        const parsed = new URL(cleaned);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          origins.add(parsed.origin.toLowerCase());
        }
      } catch {
        // Allow bare hostname entries like "booking.gfkholidays.com"
        const bare = cleaned.toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
        if (/^[a-z0-9.-]+(:\d+)?$/.test(bare)) {
          origins.add(`https://${bare}`);
          origins.add(`http://${bare}`);
        }
      }
    }
  }
  if (process.env.APP_URL) {
    try {
      const parsed = new URL(process.env.APP_URL);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignore invalid APP_URL
    }
  }
  return origins;
}

export function isAllowedOrigin(rawOrigin: string, reqHost?: string): boolean {
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

    const normalizedOrigin = parsed.origin.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const currentHost = String(reqHost || '').split(':')[0].toLowerCase();

    // 1. Exact match against same-origin request host
    if (currentHost && host === currentHost) return true;

    // 2. Exact match against ALLOWED_ORIGINS / APP_URL env vars
    const configuredOrigins = parseConfiguredAllowedOrigins();
    if (configuredOrigins.has(normalizedOrigin)) return true;

    // 3. Local loopback allowed for local dev / automated local verification
    if (host === 'localhost' || host === '127.0.0.1') return true;

    // 4. First-party GFK Holidays & AI Studio preview hostnames
    for (const pattern of DEFAULT_ALLOWED_HOST_PATTERNS) {
      if (pattern.startsWith('.')) {
        if (host.endsWith(pattern)) return true;
      } else if (host === pattern) {
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

export function isHttpsConnection(req: express.Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https' || Boolean(req.secure);
}

/**
 * Applies hardened, iframe-compatible browser security headers (CSP, HSTS, nosniff, Referrer-Policy,
 * Permissions-Policy, COOP, X-Permitted-Cross-Domain-Policies).
 */
export function buildSecurityHeadersMiddleware(): express.RequestHandler {
  const isProd = process.env.NODE_ENV === 'production';

  // Keep CSP strict on object/base/form targets while allowing Vite dev HMR/inline scripts,
  // Stripe Checkout, Google Fonts, Firebase Auth/Firestore, and configured media CDNs.
  const cspDirectives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self' https://checkout.stripe.com https://*.stripe.com",
    isProd
      ? "script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com https://js.stripe.com https://m.stripe.network https://www.gstatic.com https://*.firebaseapp.com"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://js.stripe.com https://m.stripe.network https://www.gstatic.com https://*.firebaseapp.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https: http://localhost:* http://127.0.0.1:*",
    "media-src 'self' data: blob: https: http://localhost:* http://127.0.0.1:*",
    "connect-src 'self' https://*.googleapis.com https://accounts.google.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.stripe.com https://checkout.stripe.com https://r.stripe.com https://m.stripe.network https://open.er-api.com https://api.frankfurter.app https://ipwho.is https://api.bigdatacloud.net https://nominatim.openstreetmap.org wss: ws:",
    "frame-src 'self' https://checkout.stripe.com https://js.stripe.com https://hooks.stripe.com https://m.stripe.network https://accounts.google.com https://*.firebaseapp.com https://*.googleusercontent.com https://www.youtube.com https://player.vimeo.com",
    // Iframe-compatible framing policy (supports AI Studio preview + same-origin without X-Frame-Options: DENY)
    "frame-ancestors 'self' https://aistudio.google.com https://*.aistudio.google.com https://*.google.com https://*.googleusercontent.com"
  ].join('; ');

  return (req, res, next) => {
    res.setHeader('Content-Security-Policy', cspDirectives);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(self), payment=(self)');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (isHttpsConnection(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}

export interface SecurityAuditEvent {
  type: string;
  severity: 'info' | 'warn' | 'high' | 'critical';
  ip?: string;
  actor?: string;
  route?: string;
  detail: string;
  meta?: Record<string, unknown>;
}

export function logSecurityEvent(event: SecurityAuditEvent): void {
  const entry = {
    ts: new Date().toISOString(),
    id: crypto.randomBytes(6).toString('hex'),
    ...event
  };
  if (event.severity === 'high' || event.severity === 'critical') {
    console.warn(`[SECURITY:${event.severity.toUpperCase()}] ${event.type} — ${event.detail}`, {
      ip: event.ip,
      actor: event.actor,
      route: event.route
    });
  }
  try {
    const dir = path.dirname(auditLogPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(auditLogPath)) {
      const stat = fs.statSync(auditLogPath);
      if (stat.size > 2 * 1024 * 1024) {
        const rotated = `${auditLogPath}.prev`;
        try {
          if (fs.existsSync(rotated)) fs.unlinkSync(rotated);
          fs.renameSync(auditLogPath, rotated);
        } catch {
          // Ignore rotation failure
        }
      }
    }
    fs.appendFileSync(auditLogPath, `${JSON.stringify(entry)}\n`, {
      encoding: 'utf-8',
      mode: 0o600
    });
  } catch {
    // Non-fatal logging fallback
  }
}

export function sanitizeErrorMessage(err: unknown, fallback = 'An unexpected server error occurred.'): string {
  if (process.env.NODE_ENV === 'production') {
    return fallback;
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  if (!msg || msg.length > 220 || /\/app\/|\/home\/|\/usr\/|ENOENT|EACCES|stack/i.test(msg)) {
    return fallback;
  }
  return msg;
}

/**
 * Validates binary magic bytes for uploaded images.
 * Strictly permits ONLY raster formats (PNG, JPEG, WebP, GIF) and explicitly rejects SVG/HTML/XML/scripts.
 */
export function detectImageMagicBytes(buf: Buffer): { valid: boolean; mime?: string; ext?: string } {
  if (!Buffer.isBuffer(buf) || buf.length < 12) {
    return { valid: false };
  }

  // Reject any text/XML/SVG/HTML header prefixes outright
  const headText = buf.subarray(0, Math.min(buf.length, 256)).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script')
  ) {
    return { valid: false };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { valid: true, mime: 'image/png', ext: 'png' };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { valid: true, mime: 'image/jpeg', ext: 'jpg' };
  }

  // GIF87a or GIF89a
  const gifSig = buf.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return { valid: true, mime: 'image/gif', ext: 'gif' };
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, mime: 'image/webp', ext: 'webp' };
  }

  return { valid: false };
}

/**
 * Validates binary magic bytes for uploaded videos (MP4/MOV ISO BMFF, WebM/EBML, Ogg).
 */
export function detectVideoMagicBytes(buf: Buffer): { valid: boolean; mime?: string; ext?: string } {
  if (!Buffer.isBuffer(buf) || buf.length < 12) {
    return { valid: false };
  }

  // MP4 / MOV: offset 4..8 == 'ftyp'
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand.startsWith('qt')) {
      return { valid: true, mime: 'video/quicktime', ext: 'mov' };
    }
    return { valid: true, mime: 'video/mp4', ext: 'mp4' };
  }

  // WebM / Matroska EBML header: 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { valid: true, mime: 'video/webm', ext: 'webm' };
  }

  // Ogg container: OggS
  if (buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return { valid: true, mime: 'video/ogg', ext: 'ogg' };
  }

  return { valid: false };
}

/**
 * Confines a file path strictly inside baseDir, throwing if traversal escapes the directory.
 */
export function resolveConfinedPath(baseDir: string, fileName: string): string {
  const safeBase = path.resolve(baseDir);
  const resolved = path.resolve(safeBase, fileName);
  if (resolved !== safeBase && !resolved.startsWith(safeBase + path.sep)) {
    throw new Error('Path traversal blocked');
  }
  return resolved;
}

/**
 * Sanitizes transactional email HTML by removing active script/embed tags, inline event handlers,
 * and dangerous URI schemes while preserving clean transactional invoice formatting.
 */
export function sanitizeEmailHtml(rawHtml: string): string {
  if (!rawHtml) return '';
  return rawHtml
    .replace(/<\s*(script|iframe|object|embed|applet|form|base|link|meta)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|applet|form|base|link|meta)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html)[^"']*\2/gi, '$1="#"');
}
