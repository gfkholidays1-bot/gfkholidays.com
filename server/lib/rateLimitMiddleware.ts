import type express from 'express';
import { isAdminRequest } from './adminAuth';
import { getClientIp, logSecurityEvent } from './securityAudit';

export interface RateLimitTierConfig {
  id: 'auth_strict' | 'auth_global' | 'checkout' | 'webhook' | 'admin' | 'general';
  windowMs: number;
  maxRequests: number;
  message: string;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

const AUTH_EXACT_OR_PREFIX_PATHS = [
  '/admin/auth/login',
  '/admin/auth/verify-totp',
  '/admin/auth/complete-2fa-setup',
  '/admin/auth/setup',
  '/admin/auth/request-reset',
  '/admin/auth/confirm-reset',
  '/admin/auth/totp/',
  '/auth/agent-login'
];

const CHECKOUT_EXACT_OR_PREFIX_PATHS = [
  '/create-stripe-checkout',
  '/verify-stripe-session',
  '/stripe-cancel-release',
  '/payments/create-intent',
  '/payments/confirm-intent',
  '/holds/acquire',
  '/holds/verify',
  '/holds/complete',
  '/holds/release',
  '/coupons/validate',
  '/bookings/lookup',
  '/suppliers/book'
];

function isAuthRoute(apiPath: string): boolean {
  return AUTH_EXACT_OR_PREFIX_PATHS.some((prefix) =>
    prefix.endsWith('/') ? apiPath.startsWith(prefix) : apiPath === prefix
  );
}

function isCheckoutRoute(apiPath: string, method: string): boolean {
  if (CHECKOUT_EXACT_OR_PREFIX_PATHS.some((p) => apiPath === p)) {
    return true;
  }
  if (apiPath === '/cms/bookings' && method.toUpperCase() === 'POST') {
    return true;
  }
  return false;
}

function isWebhookRoute(apiPath: string): boolean {
  return apiPath === '/webhooks/stripe' || apiPath === '/webhooks/globaltix';
}

function createWindowCounter(config: RateLimitTierConfig) {
  const buckets = new Map<string, BucketEntry>();
  let ops = 0;

  const prune = (now: number) => {
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  };

  return (key: string) => {
    const now = Date.now();
    ops += 1;
    if (ops % 250 === 0 || buckets.size > 10000) {
      prune(now);
    }

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      const resetAt = now + config.windowMs;
      buckets.set(key, { count: 1, resetAt });
      return {
        allowed: true,
        limit: config.maxRequests,
        remaining: Math.max(0, config.maxRequests - 1),
        resetAt,
        retryAfterSec: 0
      };
    }

    if (existing.count >= config.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      return {
        allowed: false,
        limit: config.maxRequests,
        remaining: 0,
        resetAt: existing.resetAt,
        retryAfterSec
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      limit: config.maxRequests,
      remaining: Math.max(0, config.maxRequests - existing.count),
      resetAt: existing.resetAt,
      retryAfterSec: 0
    };
  };
}

function applyRateLimitHeaders(
  res: express.Response,
  result: { allowed: boolean; limit: number; remaining: number; resetAt: number; retryAfterSec: number },
  policyName: string
) {
  const resetEpochSec = Math.ceil(result.resetAt / 1000);
  res.setHeader('X-RateLimit-Limit', String(result.limit));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  res.setHeader('X-RateLimit-Reset', String(resetEpochSec));
  res.setHeader('X-RateLimit-Policy', policyName);
  res.setHeader('RateLimit-Limit', String(result.limit));
  res.setHeader('RateLimit-Remaining', String(result.remaining));
  res.setHeader('RateLimit-Reset', String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))));
  if (!result.allowed && result.retryAfterSec > 0) {
    res.setHeader('Retry-After', String(result.retryAfterSec));
  }
}

/**
 * Unified server-side API rate limiting middleware mounted on `/api`.
 * Applies strict brute-force & credential-stuffing limits on authentication routes,
 * anti-abuse limits on checkout/booking/payment routes, and baseline DoS ceilings across all API endpoints.
 */
export function buildApiRateLimiterMiddleware(): express.RequestHandler {
  const authStrictConfig: RateLimitTierConfig = {
    id: 'auth_strict',
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 10,
    message: 'Too many authentication attempts. Please wait before trying again.'
  };

  const authGlobalConfig: RateLimitTierConfig = {
    id: 'auth_global',
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 35,
    message: 'Too many authentication requests from this network. Please wait before trying again.'
  };

  const checkoutConfig: RateLimitTierConfig = {
    id: 'checkout',
    windowMs: 10 * 60 * 1000, // 10 minutes
    maxRequests: 25,
    message: 'Too many checkout or booking requests. Please pause briefly and try again.'
  };

  const webhookConfig: RateLimitTierConfig = {
    id: 'webhook',
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 120,
    message: 'Webhook rate limit exceeded.'
  };

  const adminConfig: RateLimitTierConfig = {
    id: 'admin',
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 600,
    message: 'Admin API rate limit exceeded.'
  };

  const generalConfig: RateLimitTierConfig = {
    id: 'general',
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 180,
    message: 'Too many API requests. Please wait a moment and try again.'
  };

  const checkAuthStrict = createWindowCounter(authStrictConfig);
  const checkAuthGlobal = createWindowCounter(authGlobalConfig);
  const checkCheckout = createWindowCounter(checkoutConfig);
  const checkWebhook = createWindowCounter(webhookConfig);
  const checkAdmin = createWindowCounter(adminConfig);
  const checkGeneral = createWindowCounter(generalConfig);

  const reject = (
    req: express.Request,
    res: express.Response,
    tier: RateLimitTierConfig,
    result: { allowed: boolean; limit: number; remaining: number; resetAt: number; retryAfterSec: number }
  ) => {
    applyRateLimitHeaders(res, result, tier.id);
    logSecurityEvent({
      type: 'RATE_LIMIT_EXCEEDED',
      severity: tier.id === 'auth_strict' || tier.id === 'auth_global' ? 'high' : 'warn',
      ip: getClientIp(req),
      route: req.originalUrl,
      detail: `Rate limit exceeded on tier "${tier.id}" (${tier.maxRequests} req / ${Math.round(tier.windowMs / 1000)}s).`,
      meta: { tier: tier.id, retryAfterSec: result.retryAfterSec, method: req.method }
    });
    return res.status(429).json({
      ok: false,
      code: 'RATE_LIMITED',
      tier: tier.id,
      retryAfterSec: result.retryAfterSec,
      error: `${tier.message} (Retry in ${result.retryAfterSec}s)`
    });
  };

  return (req, res, next) => {
    // Allow long-lived SSE event stream connection without counting as request flood
    if (req.path === '/cms-stream') {
      return next();
    }

    const ip = getClientIp(req);
    const apiPath = req.path || '/';
    const method = req.method.toUpperCase();

    // 1. Webhooks (Stripe / GlobalTix)
    if (isWebhookRoute(apiPath)) {
      const resCheck = checkWebhook(`webhook:${ip}:${apiPath}`);
      if (!resCheck.allowed) return reject(req, res, webhookConfig, resCheck);
      applyRateLimitHeaders(res, resCheck, webhookConfig.id);
      return next();
    }

    // 2. Authentication & 2FA routes — ALWAYS rate limited strictly (never bypassed)
    if (isAuthRoute(apiPath)) {
      const globalCheck = checkAuthGlobal(`auth-global:${ip}`);
      if (!globalCheck.allowed) return reject(req, res, authGlobalConfig, globalCheck);

      const strictCheck = checkAuthStrict(`auth-route:${ip}:${apiPath}`);
      if (!strictCheck.allowed) return reject(req, res, authStrictConfig, strictCheck);

      applyRateLimitHeaders(res, strictCheck, authStrictConfig.id);
      return next();
    }

    // 3. Checkout, payment, holds, coupon, lookup, & guest booking routes — strict anti-abuse ceiling
    const verifiedAdmin = isAdminRequest(req);
    if (!verifiedAdmin && isCheckoutRoute(apiPath, method)) {
      const checkoutRes = checkCheckout(`checkout:${ip}:${apiPath}`);
      if (!checkoutRes.allowed) return reject(req, res, checkoutConfig, checkoutRes);
      applyRateLimitHeaders(res, checkoutRes, checkoutConfig.id);
      return next();
    }

    // 4. Verified authenticated Admin traffic gets a generous but bounded ceiling
    if (verifiedAdmin) {
      const adminRes = checkAdmin(`admin:${ip}`);
      if (!adminRes.allowed) return reject(req, res, adminConfig, adminRes);
      applyRateLimitHeaders(res, adminRes, adminConfig.id);
      return next();
    }

    // 5. All remaining API endpoints (including catalog, FX, geo, media, CSRF token, etc.)
    const generalRes = checkGeneral(`general:${ip}`);
    if (!generalRes.allowed) return reject(req, res, generalConfig, generalRes);
    applyRateLimitHeaders(res, generalRes, generalConfig.id);
    return next();
  };
}
