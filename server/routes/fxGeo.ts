import type express from 'express';
import { isPrivateOrReservedIp } from '../lib/securityAudit';

export const ALLOWED_FX_CURRENCIES = new Set([
  'MYR',
  'INR',
  'USD',
  'SGD',
  'GBP',
  'EUR',
  'AED',
  'AUD'
]);

export const DEFAULT_FX_RATES: Record<string, number> = {
  MYR: 1,
  INR: 19.65,
  USD: 0.228,
  SGD: 0.304,
  GBP: 0.178,
  EUR: 0.212,
  AED: 0.838,
  AUD: 0.348
};

const EURO_COUNTRIES = new Set([
  'DE', 'FR', 'IT', 'ES', 'NL', 'BE', 'AT', 'PT', 'IE', 'FI',
  'GR', 'LU', 'SK', 'SI', 'EE', 'LV', 'LT', 'MT', 'CY', 'HR'
]);

function mapCountryToCurrency(cc: string): string {
  const code = String(cc || '').trim().toUpperCase();
  if (code === 'IN') return 'INR';
  if (code === 'MY') return 'MYR';
  if (code === 'SG') return 'SGD';
  if (code === 'GB' || code === 'UK') return 'GBP';
  if (code === 'AE') return 'AED';
  if (code === 'AU') return 'AUD';
  if (EURO_COUNTRIES.has(code)) return 'EUR';
  return 'USD';
}

let cachedFxBundle: {
  rates: Record<string, number>;
  source: string;
  updatedAt: string;
  fetchedAt: number;
} | null = null;

async function fetchLiveMyrFxBundle(force = false, ttlMs = 120_000): Promise<{
  rates: Record<string, number>;
  source: string;
  updatedAt: string;
}> {
  if (!force && cachedFxBundle && Date.now() - cachedFxBundle.fetchedAt < ttlMs) {
    return {
      rates: cachedFxBundle.rates,
      source: cachedFxBundle.source,
      updatedAt: cachedFxBundle.updatedAt
    };
  }

  const base = 'MYR';
  const wantedTargets = ['INR', 'USD', 'SGD', 'GBP', 'EUR', 'AED', 'AUD'];

  const xeApiId = process.env.XE_API_ID;
  const xeApiKey = process.env.XE_API_KEY;
  if (xeApiId && xeApiKey) {
    try {
      const authToken = Buffer.from(`${xeApiId}:${xeApiKey}`).toString('base64');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        const xeRes = await fetch(
          `https://xecdapi.xe.com/v1/convert_from.json/?from=${base}&to=${wantedTargets.join(',')}&amount=1`,
          {
            headers: {
              Authorization: `Basic ${authToken}`,
              Accept: 'application/json'
            },
            signal: controller.signal
          }
        );
        if (xeRes.ok) {
          const xeJson: any = await xeRes.json();
          const ratesMap: Record<string, number> = { ...DEFAULT_FX_RATES, MYR: 1 };
          if (Array.isArray(xeJson?.to)) {
            for (const row of xeJson.to) {
              const code = String(row?.quotecurrency || '').toUpperCase();
              const val = Number(row?.mid);
              if (ALLOWED_FX_CURRENCIES.has(code) && val > 0) {
                ratesMap[code] = Number(val.toFixed(4));
              }
            }
          }
          if (ratesMap.INR > 5) {
            cachedFxBundle = {
              rates: ratesMap,
              source: 'Treasury API',
              updatedAt: xeJson?.timestamp || new Date().toISOString(),
              fetchedAt: Date.now()
            };
            return {
              rates: cachedFxBundle.rates,
              source: cachedFxBundle.source,
              updatedAt: cachedFxBundle.updatedAt
            };
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (_e) {}
  }

  const providers = [
    {
      name: 'Treasury Mid-Market Feed',
      url: `https://open.er-api.com/v6/latest/${base}`
    },
    {
      name: 'European Central Reference Feed',
      url: `https://api.frankfurter.app/latest?from=${base}&to=INR,USD,SGD,GBP,EUR,AUD`
    }
  ];

  for (const provider of providers) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        const r = await fetch(provider.url, { signal: controller.signal });
        if (r.ok) {
          const json: any = await r.json();
          const rawRates = json?.rates || {};
          if (Number(rawRates?.INR) > 5) {
            const ratesMap: Record<string, number> = { ...DEFAULT_FX_RATES, MYR: 1 };
            for (const code of wantedTargets) {
              const val = Number(rawRates[code]);
              if (val > 0) ratesMap[code] = Number(val.toFixed(4));
            }
            if (!rawRates.AED && ratesMap.USD > 0) {
              ratesMap.AED = Number((ratesMap.USD * 3.6725).toFixed(4));
            }
            cachedFxBundle = {
              rates: ratesMap,
              source: provider.name,
              updatedAt: new Date().toISOString(),
              fetchedAt: Date.now()
            };
            return {
              rates: cachedFxBundle.rates,
              source: cachedFxBundle.source,
              updatedAt: cachedFxBundle.updatedAt
            };
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (_e) {}
  }

  return {
    rates: cachedFxBundle?.rates || DEFAULT_FX_RATES,
    source: cachedFxBundle?.source || 'Treasury Reference Fallback',
    updatedAt: cachedFxBundle?.updatedAt || new Date().toISOString()
  };
}

/**
 * Returns trusted server-side MYR FX rates (with optional admin settings FX markup applied)
 * so checkout and payment verification never trust client-supplied exchange rates.
 */
export async function getAuthoritativeFxRate(
  targetCurrency: string,
  globalSettings?: Record<string, any>
): Promise<{ rate: number; currency: string; source: string }> {
  const cleanTarget = String(targetCurrency || 'MYR').trim().toUpperCase();
  const currency = ALLOWED_FX_CURRENCIES.has(cleanTarget) ? cleanTarget : 'MYR';
  if (currency === 'MYR') {
    return { rate: 1, currency: 'MYR', source: 'base' };
  }

  const bundle = await fetchLiveMyrFxBundle(false, 120_000);
  let baseRate = bundle.rates[currency] ?? DEFAULT_FX_RATES[currency] ?? 1;

  if (globalSettings && typeof globalSettings === 'object') {
    if (currency === 'INR') {
      if (globalSettings.fxUseManualRate && Number(globalSettings.fxManualRateOverride) > 5) {
        baseRate = Number(globalSettings.fxManualRateOverride);
      } else {
        const pct = Math.max(0, Math.min(25, Number(globalSettings.fxMarkupPercent) || 0));
        const flat = Math.max(0, Math.min(10, Number(globalSettings.fxMarkupInr) || 0));
        baseRate = baseRate * (1 + pct / 100) + flat;
      }
    } else {
      const intlPct = Math.max(0, Math.min(25, Number(globalSettings.fxIntlMarkupPercent) || 0));
      baseRate = baseRate * (1 + intlPct / 100);
    }
  }

  return {
    rate: Number(baseRate.toFixed(4)),
    currency,
    source: bundle.source
  };
}

export function registerFxGeoRoutes(app: express.Express) {
  const handleGetFxRate = async (req: express.Request, res: express.Response) => {
    const rawBase = String(req.query.base || 'MYR').trim().toUpperCase();
    const rawTarget = String(req.query.target || 'INR').trim().toUpperCase();
    if (!ALLOWED_FX_CURRENCIES.has(rawBase) || !ALLOWED_FX_CURRENCIES.has(rawTarget)) {
      return res.status(400).json({
        ok: false,
        error: 'Unsupported currency code.'
      });
    }

    const base = rawBase;
    const target = rawTarget;
    const force = req.query.force === '1' || req.query.force === 'true';
    const ttlSec = Math.max(30, Math.min(3600, Number(req.query.ttlSec) || 120));
    const ttlMs = ttlSec * 1000;

    const bundle = await fetchLiveMyrFxBundle(force, ttlMs);
    const rates = bundle.rates;
    const baseRate = rates[base] || 1;
    const targetRate = rates[target] || 1;
    const computedRate = base === 'MYR' ? targetRate : Number((targetRate / baseRate).toFixed(4));

    return res.json({
      ok: true,
      base,
      target,
      rate: computedRate,
      rates,
      source: bundle.source,
      updatedAt: bundle.updatedAt,
      ttlSec
    });
  };

  app.get('/api/fx-rate', handleGetFxRate);
  app.get('/api/xe-rate', handleGetFxRate);

  app.get('/api/geo-currency', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const headerCountry = String(
        req.headers['cf-ipcountry'] ||
          req.headers['x-vercel-ip-country'] ||
          req.headers['x-appengine-country'] ||
          req.headers['x-country-code'] ||
          req.headers['fly-country'] ||
          ''
      )
        .trim()
        .toUpperCase();

      if (
        headerCountry &&
        headerCountry !== 'XX' &&
        headerCountry !== 'T1' &&
        /^[A-Z]{2}$/.test(headerCountry)
      ) {
        return res.json({
          ok: true,
          countryCode: headerCountry,
          countryName: headerCountry,
          currency: mapCountryToCurrency(headerCountry),
          source: 'edge-header'
        });
      }

      const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const rawIp = (forwarded || req.socket.remoteAddress || '').replace(/^::ffff:/, '').trim();

      // Strictly validate IP with net.isIP() and block private/reserved/metadata IPs from outbound lookup
      const lookupUrl = isPrivateOrReservedIp(rawIp)
        ? 'https://ipwho.is/'
        : `https://ipwho.is/${encodeURIComponent(rawIp)}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1600);
      try {
        const geoRes = await fetch(lookupUrl, { signal: controller.signal });
        if (geoRes.ok) {
          const geoJson: any = await geoRes.json();
          const cc = String(geoJson?.country_code || '').toUpperCase();
          if (/^[A-Z]{2}$/.test(cc)) {
            return res.json({
              ok: true,
              countryCode: cc,
              countryName: String(geoJson?.country || cc).slice(0, 80),
              currency: mapCountryToCurrency(cc),
              source: 'ip-geo'
            });
          }
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch (_e) {}

    return res.json({
      ok: false,
      countryCode: '',
      countryName: '',
      currency: '',
      source: 'unavailable'
    });
  });

  app.get('/api/reverse-geocode', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      return res.status(400).json({ ok: false, error: 'Invalid latitude or longitude' });
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2200);
      try {
        const bdcRes = await fetch(
          `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
            String(lat)
          )}&longitude=${encodeURIComponent(String(lon))}&localityLanguage=en`,
          { signal: controller.signal }
        );
        if (bdcRes.ok) {
          const bdcJson: any = await bdcRes.json();
          const cc = String(bdcJson?.countryCode || '').trim().toUpperCase();
          if (/^[A-Z]{2}$/.test(cc)) {
            return res.json({
              ok: true,
              countryCode: cc,
              countryName: String(bdcJson?.countryName || cc).slice(0, 80),
              currency: mapCountryToCurrency(cc),
              source: 'browser-geolocation'
            });
          }
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch (_e) {}

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      try {
        const nomRes = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
            String(lat)
          )}&lon=${encodeURIComponent(String(lon))}&zoom=3`,
          {
            signal: controller.signal,
            headers: { 'User-Agent': 'GFK-Holidays-Web/1.0' }
          }
        );
        if (nomRes.ok) {
          const nomJson: any = await nomRes.json();
          const cc = String(nomJson?.address?.country_code || '').trim().toUpperCase();
          if (/^[A-Z]{2}$/.test(cc)) {
            return res.json({
              ok: true,
              countryCode: cc,
              countryName: String(nomJson?.address?.country || cc).slice(0, 80),
              currency: mapCountryToCurrency(cc),
              source: 'browser-geolocation'
            });
          }
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch (_e) {}

    return res.json({
      ok: false,
      countryCode: '',
      countryName: '',
      currency: '',
      source: 'unavailable'
    });
  });
}
