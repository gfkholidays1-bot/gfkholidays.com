import crypto from 'crypto';
import type express from 'express';
import { createRateLimiter, getAdminSession, requireAdminAuth } from '../lib/adminAuth';
import { signBookingAccessToken } from '../lib/pricingAndCoupons';
import { getClientIp, logSecurityEvent, sanitizeErrorMessage } from '../lib/securityAudit';

export interface CustomerAccessSupportDeps {
  getCollections: () => Record<string, { data: any[]; updatedAt: number }>;
  saveStore: () => void;
  getFirebaseApiKey: () => string;
  saveFirestoreDoc: (
    collectionName: string,
    docId: string,
    payload: Record<string, any>
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteFirestoreDoc: (
    collectionName: string,
    docId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  runFirestoreQuery: (collectionName: string, limit?: number) => Promise<any[] | null>;
  sendSystemEmail: (params: {
    to: string;
    subject: string;
    html: string;
    text: string;
    replyTo?: string;
    categoryKey?: string;
    categoryLabel?: string;
    bookingId?: string;
  }) => Promise<{ ok: boolean; provider?: string; error?: string; code?: string }>;
}

interface OtpChallengeRecord {
  email: string;
  purpose: 'checkout' | 'login';
  salt: string;
  otpHash: string;
  expiresAt: number;
  createdAt: number;
  attempts: number;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_RESEND_COOLDOWN_MS = 45 * 1000; // 45 seconds
const OTP_MAX_ATTEMPTS = 5;

const SIGNING_SECRET =
  process.env.CUSTOMER_TOKEN_SECRET ||
  process.env.BOOKING_TOKEN_SECRET ||
  process.env.ADMIN_JWT_SECRET ||
  crypto.randomBytes(32).toString('hex');

const otpStore = new Map<string, OtpChallengeRecord>();

function stripText(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hashOtp(email: string, purpose: string, code: string, salt: string): string {
  return crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${email}|${purpose}|${salt}|${code}`)
    .digest('hex');
}

function signScopedToken(payload: Record<string, any>, ttlMs: number): { token: string; exp: number } {
  const exp = Date.now() + ttlMs;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(body).digest('base64url');
  return { token: `${body}.${sig}`, exp };
}

export function verifyScopedToken(
  token: string | undefined,
  expectedType: 'checkout_email' | 'customer_session' | 'review_purchase'
): Record<string, any> | null {
  try {
    const clean = String(token || '').trim();
    const parts = clean.split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', SIGNING_SECRET).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
    if (!decoded || decoded.typ !== expectedType) return null;
    if (!decoded.exp || Date.now() > Number(decoded.exp)) return null;
    return decoded;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdTokenViaRest(
  idToken: string,
  apiKey: string
): Promise<{ email: string; name?: string } | null> {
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
    const data: any = await res.json().catch(() => null);
    const user = Array.isArray(data?.users) ? data.users[0] : null;
    const email = String(user?.email || '').trim().toLowerCase();
    if (!email || !EMAIL_REGEX.test(email)) return null;
    return {
      email,
      name: typeof user?.displayName === 'string' ? user.displayName : undefined
    };
  } catch {
    return null;
  }
}

const ISOLATED_ADMIN_EMAIL = 'isveenkaur07@gmail.com';

export async function resolveAuthenticatedCustomer(
  req: express.Request,
  apiKey: string
): Promise<{ email: string; method: 'google' | 'email_otp'; name?: string } | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null;
  const rawToken = authHeader.slice(7).trim();
  if (!rawToken || rawToken.length > 8192) return null;

  // 1. Check signed Email OTP customer session token first (fast, local HMAC)
  const otpPayload = verifyScopedToken(rawToken, 'customer_session');
  if (
    otpPayload &&
    typeof otpPayload.email === 'string' &&
    EMAIL_REGEX.test(otpPayload.email) &&
    otpPayload.email.toLowerCase() !== ISOLATED_ADMIN_EMAIL
  ) {
    return { email: otpPayload.email.toLowerCase(), method: 'email_otp' };
  }

  // 2. Check Firebase Auth Google ID token via Identity Toolkit REST API (zero IAM required)
  const fbUser = await verifyFirebaseIdTokenViaRest(rawToken, apiKey);
  if (fbUser && fbUser.email.toLowerCase() !== ISOLATED_ADMIN_EMAIL) {
    return { email: fbUser.email, method: 'google', name: fbUser.name };
  }

  return null;
}

function isConfirmedPaidBooking(b: any): boolean {
  if (!b || typeof b !== 'object') return false;
  const status = String(b.status || '').toUpperCase();
  const payStatus = String(b.paymentStatus || '').toUpperCase();
  if (status === 'CANCELLED' || status === 'REJECTED') return false;
  return (
    status === 'CONFIRMED' ||
    status === 'PAID' ||
    status === 'COMPLETED' ||
    payStatus === 'PAID' ||
    payStatus === 'PARTIAL_DEPOSIT' ||
    payStatus === 'CREDIT_CHARGED'
  );
}

function sanitizeBookingForCustomer(booking: any) {
  if (!booking || typeof booking !== 'object') return null;
  const {
    adminNotes: _adminNotes,
    internalMargin: _internalMargin,
    supplierCostMyr: _supplierCostMyr,
    supplierNetCostMyr: _supplierNetCostMyr,
    gfkMarginMyr: _gfkMarginMyr,
    agentCommissionMyr: _agentCommissionMyr,
    ...customerSafe
  } = booking;
  return customerSafe;
}

export function registerCustomerAccessAndSupportRoutes(
  app: express.Express,
  deps: CustomerAccessSupportDeps
) {
  const otpSendLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, maxAttempts: 8 });
  const otpVerifyLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, maxAttempts: 15 });
  const reviewVerifyLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 15 });
  const reviewSubmitLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 6 });
  const supportSubmitLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 8 });

  // Helper to get fresh bookings (memory store + live Firestore fallback if empty)
  const loadAllBookings = async (): Promise<any[]> => {
    const cols = deps.getCollections();
    const mem = Array.isArray(cols.bookings?.data) ? cols.bookings.data : [];
    if (mem.length > 0) return mem;
    const remote = await deps.runFirestoreQuery('bookings', 500);
    if (Array.isArray(remote) && remote.length > 0) {
      cols.bookings = { data: remote, updatedAt: Date.now() };
      return remote;
    }
    return mem;
  };

  const loadAllReviews = async (): Promise<any[]> => {
    const cols = deps.getCollections();
    const mem = Array.isArray(cols.reviews?.data) ? cols.reviews.data : [];
    const remote = await deps.runFirestoreQuery('reviews', 500);
    if (Array.isArray(remote) && remote.length > 0) {
      const byId = new Map<string, any>();
      for (const item of [...mem, ...remote]) {
        if (item?.id) byId.set(String(item.id), item);
      }
      return Array.from(byId.values());
    }
    return mem;
  };

  // ---------------------------------------------------------------------------
  // 1. 6-DIGIT SMTP EMAIL OTP (Guest Checkout Step 1 + Private My Bookings Login)
  // ---------------------------------------------------------------------------
  app.post('/api/auth/otp/send', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const limit = otpSendLimiter(req);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      return res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: `Too many verification code requests. Please retry in ${limit.retryAfterSec}s.`
      });
    }

    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 160);
    const purpose: 'checkout' | 'login' =
      req.body?.purpose === 'login' || req.body?.purpose === 'customer_login'
        ? 'login'
        : 'checkout';

    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_EMAIL',
        error: 'Please enter a valid email address.'
      });
    }

    if (email === ISOLATED_ADMIN_EMAIL) {
      return res.status(403).json({
        ok: false,
        code: 'ADMIN_ACCOUNT_ISOLATED',
        error: 'Admin accounts are isolated from customer checkout. Please use a visitor email address.'
      });
    }

    const key = `${purpose}:${email}`;
    const existing = otpStore.get(key);
    if (existing && Date.now() - existing.createdAt < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - existing.createdAt)) / 1000);
      return res.status(429).json({
        ok: false,
        code: 'OTP_COOLDOWN',
        retryAfterSec: waitSec,
        error: `Please wait ${waitSec}s before requesting a new code.`
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtp(email, purpose, code, salt);
    const now = Date.now();

    const heading =
      purpose === 'login'
        ? 'Your GFK Holidays Sign-In Code'
        : 'Verify Your Email to Continue Checkout';
    const subline =
      purpose === 'login'
        ? 'Use the 6-digit code below to unlock your private My Bookings & E-Vouchers vault:'
        : 'Enter this 6-digit verification code on the checkout page to continue booking your Malaysia experience:';

    const emailHtml = `
      <div style="font-family:'Plus Jakarta Sans',Arial,sans-serif;max-width:520px;margin:0 auto;padding:28px;border:1px solid #e2e8f0;border-radius:16px;background:#ffffff;color:#0f172a;">
        <div style="font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#059669;margin-bottom:8px;">
          GFK Holidays Malaysia
        </div>
        <h2 style="margin:0 0 10px;font-size:20px;line-height:1.3;color:#0f172a;">${escapeHtml(heading)}</h2>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;">${escapeHtml(subline)}</p>
        <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:18px;text-align:center;margin-bottom:20px;">
          <div style="font-family:monospace;font-size:32px;font-weight:900;letter-spacing:10px;color:#0f172a;">${code}</div>
        </div>
        <p style="margin:0;font-size:12px;color:#64748b;line-height:1.5;">
          This single-use code expires in <strong>10 minutes</strong>. If you did not request this code, you can safely ignore this email.
        </p>
      </div>
    `;
    const emailText = `${heading}\n\n${subline}\n\nVerification Code: ${code}\n\nThis code expires in 10 minutes.`;

    const dispatch = await deps.sendSystemEmail({
      to: email,
      subject:
        purpose === 'login'
          ? `${code} is your GFK Holidays My Bookings sign-in code`
          : `${code} is your GFK Holidays checkout verification code`,
      html: emailHtml,
      text: emailText,
      categoryKey: 'otp_verification',
      categoryLabel: purpose === 'login' ? 'Customer Sign-In OTP' : 'Checkout Email OTP'
    });

    if (!dispatch.ok) {
      return res.status(dispatch.code === 'SMTP_NOT_CONFIGURED' ? 503 : 502).json({
        ok: false,
        code: dispatch.code || 'OTP_EMAIL_FAILED',
        error:
          dispatch.code === 'SMTP_NOT_CONFIGURED'
            ? 'Email verification server (SMTP) is not configured yet. Please configure SMTP in Admin Portal → Email Routing.'
            : dispatch.error || 'Could not deliver verification email. Please check your email address and try again.'
      });
    }

    // Store hashed challenge ONLY after SMTP dispatch succeeds
    otpStore.set(key, {
      email,
      purpose,
      salt,
      otpHash,
      expiresAt: now + OTP_TTL_MS,
      createdAt: now,
      attempts: 0
    });

    // Periodically prune expired challenges
    if (otpStore.size > 300) {
      for (const [k, rec] of otpStore.entries()) {
        if (now > rec.expiresAt) otpStore.delete(k);
      }
    }

    return res.json({
      ok: true,
      email,
      purpose,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendCooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000)
    });
  });

  app.post('/api/auth/otp/verify', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const limit = otpVerifyLimiter(req);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      return res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: `Too many verification attempts. Please retry in ${limit.retryAfterSec}s.`
      });
    }

    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 160);
    const code = String(req.body?.code || '').replace(/\D/g, '').slice(0, 6);
    const purpose: 'checkout' | 'login' =
      req.body?.purpose === 'login' || req.body?.purpose === 'customer_login'
        ? 'login'
        : 'checkout';

    if (!EMAIL_REGEX.test(email) || code.length !== 6) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_OTP_FORMAT',
        error: 'Please enter the full 6-digit code sent to your email.'
      });
    }

    if (email === ISOLATED_ADMIN_EMAIL) {
      return res.status(403).json({
        ok: false,
        code: 'ADMIN_ACCOUNT_ISOLATED',
        error: 'Admin accounts cannot be verified on customer storefront checkout.'
      });
    }

    const key = `${purpose}:${email}`;
    const record = otpStore.get(key);
    if (!record) {
      return res.status(400).json({
        ok: false,
        code: 'OTP_NOT_FOUND',
        error: 'Verification code expired or not requested. Please request a fresh 6-digit code.'
      });
    }

    if (Date.now() > record.expiresAt) {
      otpStore.delete(key);
      return res.status(400).json({
        ok: false,
        code: 'OTP_EXPIRED',
        error: 'This verification code has expired. Please request a new code.'
      });
    }

    if (record.attempts >= OTP_MAX_ATTEMPTS) {
      otpStore.delete(key);
      return res.status(429).json({
        ok: false,
        code: 'OTP_LOCKED',
        error: 'Too many incorrect attempts. Please request a fresh 6-digit code.'
      });
    }

    const candidateHash = hashOtp(email, purpose, code, record.salt);
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(record.otpHash, 'hex');
    const valid = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!valid) {
      record.attempts += 1;
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - record.attempts);
      if (remaining === 0) otpStore.delete(key);
      return res.status(400).json({
        ok: false,
        code: 'OTP_INVALID',
        error:
          remaining > 0
            ? `Incorrect 6-digit code. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`
            : 'Too many incorrect attempts. Please request a new code.'
      });
    }

    // Consume immediately (single-use)
    otpStore.delete(key);

    if (purpose === 'login') {
      const signed = signScopedToken({ typ: 'customer_session', email }, 24 * 60 * 60 * 1000);
      return res.json({
        ok: true,
        email,
        purpose: 'login',
        token: signed.token,
        sessionToken: signed.token,
        expiresAt: signed.exp
      });
    }

    const signedCheckout = signScopedToken({ typ: 'checkout_email', email }, 45 * 60 * 1000);
    return res.json({
      ok: true,
      email,
      purpose: 'checkout',
      token: signedCheckout.token,
      emailVerificationToken: signedCheckout.token,
      expiresAt: signedCheckout.exp
    });
  });

  // ---------------------------------------------------------------------------
  // 2. STRICT LOGIN-GATED PRIVATE "MY BOOKINGS" VAULT
  // ---------------------------------------------------------------------------
  app.get('/api/customer/bookings', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const customer = await resolveAuthenticatedCustomer(req, deps.getFirebaseApiKey());
    if (!customer) {
      return res.status(401).json({
        ok: false,
        code: 'CUSTOMER_AUTH_REQUIRED',
        error: 'Please sign in with Google or Email OTP to view your private bookings.'
      });
    }

    const allBookings = await loadAllBookings();
    const mine = allBookings
      .filter((b: any) => String(b?.email || '').trim().toLowerCase() === customer.email)
      .sort((a: any, b: any) =>
        String(b?.createdAt || b?.date || '').localeCompare(String(a?.createdAt || a?.date || ''))
      )
      .map((b: any) => sanitizeBookingForCustomer(b))
      .filter(Boolean);

    const accessTokens: Record<string, string> = {};
    for (const b of mine) {
      if (b?.id) {
        accessTokens[String(b.id)] = signBookingAccessToken(String(b.id), customer.email);
      }
    }

    return res.json({
      ok: true,
      email: customer.email,
      authMethod: customer.method,
      bookings: mine,
      accessTokens
    });
  });

  // ---------------------------------------------------------------------------
  // 3. STRICT PURCHASE-VERIFIED CUSTOMER REVIEWS ONLY
  // ---------------------------------------------------------------------------
  app.get('/api/reviews/eligible', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const productId = stripText(req.query?.productId, 128);
    if (!productId) {
      return res.json({ ok: true, eligible: false });
    }
    const customer = await resolveAuthenticatedCustomer(req, deps.getFirebaseApiKey());
    if (!customer) {
      return res.json({ ok: true, eligible: false, requiresSignInOrRef: true });
    }

    const [allBookings, allReviews] = await Promise.all([loadAllBookings(), loadAllReviews()]);
    const reviewedRefs = new Set(
      allReviews
        .filter((r: any) => r && r.productId === productId && r.bookingRef)
        .map((r: any) => String(r.bookingRef).trim().toUpperCase())
    );

    const matchingBookings = allBookings.filter(
      (b: any) =>
        String(b?.email || '').trim().toLowerCase() === customer.email &&
        String(b?.pkgId || '').trim() === productId &&
        isConfirmedPaidBooking(b)
    );

    const unreviewed = matchingBookings.find(
      (b: any) => !reviewedRefs.has(String(b?.id || '').trim().toUpperCase())
    );

    if (!unreviewed) {
      return res.json({
        ok: true,
        eligible: false,
        alreadyReviewed: matchingBookings.length > 0,
        email: customer.email
      });
    }

    const signed = signScopedToken(
      {
        typ: 'review_purchase',
        productId,
        bookingRef: String(unreviewed.id).trim().toUpperCase(),
        email: customer.email
      },
      30 * 60 * 1000
    );

    return res.json({
      ok: true,
      eligible: true,
      bookingRef: String(unreviewed.id).trim().toUpperCase(),
      customerName: String(unreviewed.client || customer.name || '').trim(),
      country: String(unreviewed.originCountry || '').trim(),
      reviewToken: signed.token
    });
  });

  app.post('/api/reviews/verify-purchase', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const limit = reviewVerifyLimiter(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Too many verification attempts. Please retry in ${limit.retryAfterSec}s.`
      });
    }

    const productId = stripText(req.body?.productId, 128);
    const bookingRef = stripText(req.body?.bookingRef, 80).toUpperCase();
    const emailInput = stripText(req.body?.email, 160).toLowerCase();

    if (!productId) {
      return res.status(400).json({ ok: false, error: 'Missing experience ID.' });
    }

    const customer = await resolveAuthenticatedCustomer(req, deps.getFirebaseApiKey());
    const [allBookings, allReviews] = await Promise.all([loadAllBookings(), loadAllReviews()]);

    let matchedBooking: any = null;
    let verifiedEmail = '';

    if (customer && !bookingRef) {
      matchedBooking = allBookings.find(
        (b: any) =>
          String(b?.email || '').trim().toLowerCase() === customer.email &&
          String(b?.pkgId || '').trim() === productId &&
          isConfirmedPaidBooking(b)
      );
      verifiedEmail = customer.email;
    } else {
      const targetEmail = customer?.email || emailInput;
      if (!bookingRef || !EMAIL_REGEX.test(targetEmail)) {
        return res.status(400).json({
          ok: false,
          error: 'Please enter both your Booking Reference ID and the email address used for your purchase.'
        });
      }
      matchedBooking = allBookings.find(
        (b: any) =>
          String(b?.id || '').trim().toUpperCase() === bookingRef &&
          String(b?.email || '').trim().toLowerCase() === targetEmail
      );
      verifiedEmail = targetEmail;
    }

    if (!matchedBooking) {
      return res.status(403).json({
        ok: false,
        code: 'PURCHASE_NOT_FOUND',
        error:
          'We could not find a confirmed booking matching those details. Only travelers who purchased this service can leave a review.'
      });
    }

    if (String(matchedBooking.pkgId || '').trim() !== productId) {
      return res.status(403).json({
        ok: false,
        code: 'WRONG_PRODUCT',
        error: 'This booking reference belongs to a different GFK Holidays service. Please open that service page to review it.'
      });
    }

    if (!isConfirmedPaidBooking(matchedBooking)) {
      return res.status(403).json({
        ok: false,
        code: 'BOOKING_NOT_CONFIRMED',
        error: 'Reviews unlock once your booking payment is confirmed.'
      });
    }

    const normalizedRef = String(matchedBooking.id).trim().toUpperCase();
    const duplicate = allReviews.find(
      (r: any) =>
        r &&
        String(r.productId || '').trim() === productId &&
        String(r.bookingRef || '').trim().toUpperCase() === normalizedRef
    );
    if (duplicate) {
      return res.status(409).json({
        ok: false,
        code: 'ALREADY_REVIEWED',
        error: 'A review has already been submitted for this booking reference. Thank you for your feedback!'
      });
    }

    const signed = signScopedToken(
      {
        typ: 'review_purchase',
        productId,
        bookingRef: normalizedRef,
        email: verifiedEmail
      },
      30 * 60 * 1000
    );

    return res.json({
      ok: true,
      eligible: true,
      bookingRef: normalizedRef,
      customerName: String(matchedBooking.client || '').trim(),
      country: String(matchedBooking.originCountry || '').trim(),
      reviewToken: signed.token
    });
  });

  app.post('/api/reviews/submit', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const limit = reviewSubmitLimiter(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Too many review submissions. Please retry in ${limit.retryAfterSec}s.`
      });
    }

    try {
      const body = req.body || {};
      if (typeof body.website === 'string' && body.website.trim().length > 0) {
        return res.status(200).json({ ok: true, id: 'accepted', status: 'pending', bookingRefMatched: false });
      }

      const productId = stripText(body.productId, 128);
      const productTitle = stripText(body.productTitle, 200);
      const rawProductType = stripText(body.productType, 32).toLowerCase();
      const productType = ['package', 'ticket', 'hotel', 'transport', 'general'].includes(rawProductType)
        ? rawProductType
        : 'general';
      const userName = stripText(body.userName, 120);
      const country = stripText(body.country, 80);
      const title = stripText(body.title, 140);
      const comment = stripText(body.comment, 2000);
      const ratingNum = Number(body.rating);
      const reviewToken = String(body.reviewToken || '').trim();

      if (!productId || !userName || userName.length < 2) {
        return res.status(400).json({ ok: false, error: 'Please provide your name and the experience you are reviewing.' });
      }
      if (!Number.isFinite(ratingNum) || ratingNum < 1 || ratingNum > 5) {
        return res.status(400).json({ ok: false, error: 'Please choose a star rating between 1 and 5.' });
      }
      if (!comment || comment.length < 10) {
        return res.status(400).json({ ok: false, error: 'Please share at least 10 characters about your experience.' });
      }

      // Mandatory purchase verification: verify signed reviewToken bound to productId + real bookingRef
      const verifiedToken = verifyScopedToken(reviewToken, 'review_purchase');
      let verifiedBookingRef = '';

      if (verifiedToken && verifiedToken.productId === productId && verifiedToken.bookingRef) {
        verifiedBookingRef = String(verifiedToken.bookingRef).trim().toUpperCase();
      } else {
        // Fallback: allow direct check if signed-in buyer or bookingRef+email passed directly
        const customer = await resolveAuthenticatedCustomer(req, deps.getFirebaseApiKey());
        const bookingRefInput = stripText(body.bookingRef, 80).toUpperCase();
        const emailInput = stripText(body.email, 160).toLowerCase();
        const allBookings = await loadAllBookings();
        const match = allBookings.find((b: any) => {
          if (String(b?.pkgId || '').trim() !== productId || !isConfirmedPaidBooking(b)) return false;
          const bEmail = String(b?.email || '').trim().toLowerCase();
          const bId = String(b?.id || '').trim().toUpperCase();
          if (customer && bEmail === customer.email) {
            return !bookingRefInput || bId === bookingRefInput;
          }
          return Boolean(bookingRefInput && emailInput && bId === bookingRefInput && bEmail === emailInput);
        });
        if (match) {
          verifiedBookingRef = String(match.id).trim().toUpperCase();
        }
      }

      if (!verifiedBookingRef) {
        return res.status(403).json({
          ok: false,
          code: 'PURCHASE_VERIFICATION_REQUIRED',
          error:
            'Only verified buyers who purchased this experience can submit a review. Please verify your Booking Reference and email first.'
        });
      }

      const allReviews = await loadAllReviews();
      const duplicate = allReviews.find(
        (r: any) =>
          r &&
          String(r.productId || '').trim() === productId &&
          String(r.bookingRef || '').trim().toUpperCase() === verifiedBookingRef
      );
      if (duplicate) {
        return res.status(409).json({
          ok: false,
          code: 'ALREADY_REVIEWED',
          error: 'A review has already been submitted for this booking reference.'
        });
      }

      const now = new Date();
      const reviewId = `rev_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`;
      const reviewPayload: Record<string, any> = {
        id: reviewId,
        productId,
        userName,
        rating: Math.round(ratingNum * 10) / 10,
        comment,
        date: now.toISOString().slice(0, 10),
        createdAt: now.toISOString(),
        status: 'pending',
        verifiedBooking: true,
        purchaseVerified: true,
        verifiedBookingId: verifiedBookingRef,
        bookingRef: verifiedBookingRef,
        source: 'verified_booking',
        featured: false
      };
      if (productTitle) reviewPayload.productTitle = productTitle;
      if (productType) reviewPayload.productType = productType;
      if (country) reviewPayload.country = country;
      if (title) reviewPayload.title = title;

      const fsSave = await deps.saveFirestoreDoc('reviews', reviewId, reviewPayload);
      const cols = deps.getCollections();
      if (!cols.reviews) {
        cols.reviews = { data: [], updatedAt: Date.now() };
      }
      cols.reviews.data = [
        reviewPayload,
        ...cols.reviews.data.filter((r: any) => r?.id !== reviewId)
      ].slice(0, 500);
      cols.reviews.updatedAt = Date.now();
      deps.saveStore();

      return res.status(201).json({
        ok: true,
        id: reviewId,
        status: 'pending',
        bookingRefMatched: true,
        persistedToFirestore: fsSave.ok
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: sanitizeErrorMessage(err, 'Unable to submit your review right now. Please try again.')
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 4. ADMIN-MANAGED HELP CENTER & BOOKING SUPPORT DESK
  // ---------------------------------------------------------------------------
  app.get('/api/help/articles', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cols = deps.getCollections();
    let list = Array.isArray(cols.help_articles?.data) ? cols.help_articles.data : [];
    if (list.length === 0) {
      const remote = await deps.runFirestoreQuery('help_articles', 200);
      if (Array.isArray(remote) && remote.length > 0) {
        cols.help_articles = { data: remote, updatedAt: Date.now() };
        list = remote;
      }
    }
    const published = list
      .filter((a: any) => a && a.published !== false && a.question && a.answer)
      .sort((a: any, b: any) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
    return res.json({ ok: true, articles: published });
  });

  app.post('/api/support/tickets', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const limit = supportSubmitLimiter(req);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Too many support requests. Please retry in ${limit.retryAfterSec}s.`
      });
    }

    const body = req.body || {};
    const customerName = stripText(body.customerName, 120);
    const customerEmail = stripText(body.customerEmail, 160).toLowerCase();
    const customerPhone = stripText(body.customerPhone, 40);
    const bookingRef = stripText(body.bookingRef, 80).toUpperCase();
    const category = stripText(body.category, 80) || 'General Support';
    const subject = stripText(body.subject, 160);
    const message = stripText(body.message, 3000);

    if (!customerName || customerName.length < 2) {
      return res.status(400).json({ ok: false, error: 'Please enter your full name.' });
    }
    if (!EMAIL_REGEX.test(customerEmail)) {
      return res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
    }
    if (!subject || subject.length < 3 || !message || message.length < 10) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter a subject and at least 10 characters describing how we can help.'
      });
    }

    let bookingMatched = false;
    if (bookingRef) {
      const allBookings = await loadAllBookings();
      bookingMatched = allBookings.some(
        (b: any) => String(b?.id || '').trim().toUpperCase() === bookingRef
      );
    }

    const nowIso = new Date().toISOString();
    const randomCode = String(crypto.randomInt(100000, 999999));
    const ticketId = `sup_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const ticketCode = `SUP-${randomCode}`;

    const ticketRecord: Record<string, any> = {
      id: ticketId,
      ticketCode,
      customerName,
      customerEmail,
      ...(customerPhone ? { customerPhone } : {}),
      ...(bookingRef ? { bookingRef } : {}),
      bookingMatched,
      category,
      subject,
      message,
      status: 'OPEN',
      createdAt: nowIso,
      updatedAt: nowIso
    };

    const cols = deps.getCollections();
    if (!cols.support_tickets) {
      cols.support_tickets = { data: [], updatedAt: Date.now() };
    }
    cols.support_tickets.data = [ticketRecord, ...cols.support_tickets.data].slice(0, 500);
    cols.support_tickets.updatedAt = Date.now();
    deps.saveStore();
    await deps.saveFirestoreDoc('support_tickets', ticketId, ticketRecord);

    // Send confirmation receipt to customer & alert to GFK Support Desk (non-blocking)
    const settingsDoc =
      cols.settings?.data?.find((d: any) => d?.id === 'global') || cols.settings?.data?.[0] || {};
    const deskEmail =
      String(settingsDoc?.helpCenterConfig?.supportEmail || settingsDoc?.bookingEmail || 'booking@gfkholidays.com').trim();

    deps
      .sendSystemEmail({
        to: customerEmail,
        subject: `[${ticketCode}] Support Request Received — GFK Holidays`,
        html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:14px;">
          <p style="font-size:12px;font-weight:800;color:#059669;text-transform:uppercase;margin:0 0 8px;">GFK Holidays Support Desk</p>
          <h2 style="margin:0 0 12px;color:#0f172a;">We received your request (${escapeHtml(ticketCode)})</h2>
          <p style="color:#475569;font-size:14px;">Hi ${escapeHtml(customerName)}, our Kuala Lumpur Operations Desk has received your message and will reply shortly.</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px;font-size:13px;color:#334155;margin:16px 0;">
            <div><strong>Ticket ID:</strong> ${escapeHtml(ticketCode)}</div>
            <div><strong>Category:</strong> ${escapeHtml(category)}</div>
            ${bookingRef ? `<div><strong>Booking Ref:</strong> ${escapeHtml(bookingRef)}</div>` : ''}
            <div><strong>Subject:</strong> ${escapeHtml(subject)}</div>
          </div>
          <p style="color:#64748b;font-size:12px;">Need urgent help for travel today? Reply directly to this email or WhatsApp our 24/7 duty desk.</p>
        </div>`,
        text: `GFK Holidays Support Desk\nTicket ID: ${ticketCode}\nSubject: ${subject}\n${bookingRef ? `Booking Ref: ${bookingRef}\n` : ''}\nWe received your request and will reply shortly.`,
        categoryKey: 'support_ticket',
        categoryLabel: 'Help Center Support Receipt',
        bookingId: bookingRef || undefined
      })
      .catch(() => {});

    if (EMAIL_REGEX.test(deskEmail)) {
      deps
        .sendSystemEmail({
          to: deskEmail,
          replyTo: customerEmail,
          subject: `[New Support ${ticketCode}] ${bookingRef ? `[Ref ${bookingRef}] ` : ''}${subject}`,
          html: `<div style="font-family:sans-serif;max-width:580px;padding:20px;border:1px solid #e2e8f0;border-radius:12px;">
            <h3 style="margin:0 0 10px;">New Help Center Ticket ${escapeHtml(ticketCode)}</h3>
            <p style="font-size:13px;color:#334155;">
              <strong>Customer:</strong> ${escapeHtml(customerName)} (${escapeHtml(customerEmail)})<br/>
              ${customerPhone ? `<strong>Phone:</strong> ${escapeHtml(customerPhone)}<br/>` : ''}
              <strong>Category:</strong> ${escapeHtml(category)}<br/>
              ${bookingRef ? `<strong>Booking Ref:</strong> ${escapeHtml(bookingRef)} (${bookingMatched ? 'Matched in bookings' : 'Unmatched'})<br/>` : ''}
            </p>
            <div style="background:#f8fafc;padding:14px;border-radius:8px;white-space:pre-wrap;font-size:13px;">${escapeHtml(message)}</div>
          </div>`,
          text: `New Ticket ${ticketCode}\nFrom: ${customerName} (${customerEmail})\nBooking Ref: ${bookingRef || 'None'}\nSubject: ${subject}\n\n${message}`,
          categoryKey: 'support_ticket_ops',
          categoryLabel: 'Help Center Ops Alert',
          bookingId: bookingRef || undefined
        })
        .catch(() => {});
    }

    return res.status(201).json({
      ok: true,
      ticket: {
        id: ticketId,
        ticketCode,
        bookingMatched,
        status: 'OPEN',
        createdAt: nowIso
      }
    });
  });

  app.get('/api/admin/support/tickets', requireAdminAuth, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cols = deps.getCollections();
    const mem = Array.isArray(cols.support_tickets?.data) ? cols.support_tickets.data : [];
    const remote = await deps.runFirestoreQuery('support_tickets', 300);
    const mergedMap = new Map<string, any>();
    for (const item of [...mem, ...(Array.isArray(remote) ? remote : [])]) {
      if (item?.id) mergedMap.set(String(item.id), item);
    }
    const tickets = Array.from(mergedMap.values()).sort((a, b) =>
      String(b?.createdAt || '').localeCompare(String(a?.createdAt || ''))
    );
    cols.support_tickets = { data: tickets, updatedAt: Date.now() };
    return res.json({ ok: true, tickets });
  });

  app.post('/api/admin/support/tickets/:id/reply', requireAdminAuth, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = getAdminSession(req);
    const id = stripText(req.params.id, 128);
    const replyText = stripText(req.body?.adminReply, 4000);
    const rawStatus = String(req.body?.status || '').toUpperCase();
    const nextStatus =
      rawStatus === 'OPEN' || rawStatus === 'IN_PROGRESS' || rawStatus === 'RESOLVED'
        ? rawStatus
        : replyText
        ? 'RESOLVED'
        : 'IN_PROGRESS';
    const sendEmailFlag = req.body?.sendEmail !== false;

    const cols = deps.getCollections();
    const list = Array.isArray(cols.support_tickets?.data) ? cols.support_tickets.data : [];
    const idx = list.findIndex((t: any) => String(t?.id || '') === id);
    if (idx === -1) {
      return res.status(404).json({ ok: false, error: 'Support ticket not found.' });
    }

    const existing = list[idx];
    const nowIso = new Date().toISOString();
    const updated = {
      ...existing,
      status: nextStatus,
      ...(replyText ? { adminReply: replyText, repliedAt: nowIso, repliedBy: session?.sub || 'admin' } : {}),
      updatedAt: nowIso
    };

    list[idx] = updated;
    cols.support_tickets = { data: list, updatedAt: Date.now() };
    deps.saveStore();
    await deps.saveFirestoreDoc('support_tickets', id, updated);

    let emailed = false;
    if (sendEmailFlag && replyText && EMAIL_REGEX.test(String(updated.customerEmail || ''))) {
      const mailRes = await deps.sendSystemEmail({
        to: updated.customerEmail,
        subject: `Re: [${updated.ticketCode}] ${updated.subject}`,
        html: `<div style="font-family:sans-serif;max-width:580px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:14px;">
          <p style="font-size:12px;font-weight:800;color:#059669;text-transform:uppercase;margin:0 0 8px;">GFK Holidays Support Reply</p>
          <h2 style="margin:0 0 12px;color:#0f172a;">Update on Ticket ${escapeHtml(updated.ticketCode)}</h2>
          <p style="font-size:13px;color:#475569;">Hi ${escapeHtml(updated.customerName || 'Traveler')},</p>
          <div style="background:#f8fafc;border-left:3px solid #059669;border-radius:8px;padding:14px;font-size:14px;color:#0f172a;white-space:pre-wrap;margin:14px 0;">${escapeHtml(replyText)}</div>
          ${updated.bookingRef ? `<p style="font-size:12px;color:#64748b;">Booking Reference: <strong>${escapeHtml(updated.bookingRef)}</strong></p>` : ''}
          <p style="font-size:12px;color:#64748b;">Status: <strong>${escapeHtml(nextStatus.replace('_', ' '))}</strong></p>
        </div>`,
        text: `GFK Holidays Support Reply (${updated.ticketCode})\n\n${replyText}\n\nStatus: ${nextStatus}`,
        categoryKey: 'support_reply',
        categoryLabel: 'Admin Support Ticket Reply',
        bookingId: updated.bookingRef || undefined
      });
      emailed = mailRes.ok;
    }

    logSecurityEvent({
      type: 'ADMIN_SUPPORT_REPLY',
      severity: 'info',
      ip: getClientIp(req),
      actor: session?.sub || 'admin',
      route: req.originalUrl,
      detail: `Updated support ticket ${updated.ticketCode} to ${nextStatus}`,
      meta: { ticketId: id, emailed }
    });

    return res.json({ ok: true, ticket: updated, emailed });
  });

  app.delete('/api/admin/support/tickets/:id', requireAdminAuth, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const id = stripText(req.params.id, 128);
    const cols = deps.getCollections();
    const list = Array.isArray(cols.support_tickets?.data) ? cols.support_tickets.data : [];
    cols.support_tickets = {
      data: list.filter((t: any) => String(t?.id || '') !== id),
      updatedAt: Date.now()
    };
    deps.saveStore();
    await deps.deleteFirestoreDoc('support_tickets', id);
    return res.json({ ok: true, id });
  });
}
