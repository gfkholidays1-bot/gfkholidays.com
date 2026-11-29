import type express from 'express';

const DEFAULT_FX_RATES: Record<string, number> = {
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

export function registerFxGeoRoutes(app: express.Express) {
  let cachedFxBundle: {
    rates: Record<string, number>;
    source: string;
    updatedAt: string;
    fetchedAt: number;
  } | null = null;

  const handleGetFxRate = async (req: express.Request, res: express.Response) => {
    const base = String(req.query.base || 'MYR').toUpperCase();
    const target = String(req.query.target || 'INR').toUpperCase();
    const force = req.query.force === '1' || req.query.force === 'true';
    const ttlSec = Math.max(30, Math.min(3600, Number(req.query.ttlSec) || 120));
    const ttlMs = ttlSec * 1000;

    if (
      !force &&
      base === 'MYR' &&
      cachedFxBundle &&
      Date.now() - cachedFxBundle.fetchedAt < ttlMs
    ) {
      return res.json({
        ok: true,
        base,
        target,
        rate: cachedFxBundle.rates[target] ?? DEFAULT_FX_RATES[target] ?? 1,
        rates: cachedFxBundle.rates,
        source: cachedFxBundle.source,
        updatedAt: cachedFxBundle.updatedAt,
        ttlSec
      });
    }

    const wantedTargets = ['INR', 'USD', 'SGD', 'GBP', 'EUR', 'AED', 'AUD'];

    const xeApiId = process.env.XE_API_ID;
    const xeApiKey = process.env.XE_API_KEY;
    if (xeApiId && xeApiKey) {
      try {
        const authToken = Buffer.from(`${xeApiId}:${xeApiKey}`).toString('base64');
        const xeRes = await fetch(
          `https://xecdapi.xe.com/v1/convert_from.json/?from=${encodeURIComponent(base)}&to=${wantedTargets.join(',')}&amount=1`,
          {
            headers: {
              Authorization: `Basic ${authToken}`,
              Accept: 'application/json'
            }
          }
        );
        if (xeRes.ok) {
          const xeJson: any = await xeRes.json();
          const ratesMap: Record<string, number> = { ...DEFAULT_FX_RATES, MYR: 1 };
          if (Array.isArray(xeJson?.to)) {
            for (const row of xeJson.to) {
              const code = String(row?.quotecurrency || '').toUpperCase();
              const val = Number(row?.mid);
              if (code && val > 0) ratesMap[code] = Number(val.toFixed(4));
            }
          }
          if (ratesMap.INR > 5) {
            cachedFxBundle = {
              rates: ratesMap,
              source: 'Treasury API',
              updatedAt: xeJson?.timestamp || new Date().toISOString(),
              fetchedAt: Date.now()
            };
            return res.json({
              ok: true,
              base,
              target,
              rate: ratesMap[target] ?? 1,
              rates: ratesMap,
              source: cachedFxBundle.source,
              updatedAt: cachedFxBundle.updatedAt,
              ttlSec
            });
          }
        }
      } catch (_e) {}
    }

    const providers = [
      {
        name: 'Treasury Mid-Market Feed',
        url: `https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`
      },
      {
        name: 'European Central Reference Feed',
        url: `https://api.frankfurter.app/latest?from=${encodeURIComponent(base)}&to=INR,USD,SGD,GBP,EUR,AUD`
      }
    ];

    for (const provider of providers) {
      try {
        const r = await fetch(provider.url);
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
            return res.json({
              ok: true,
              base,
              target,
              rate: ratesMap[target] ?? 1,
              rates: ratesMap,
              source: cachedFxBundle.source,
              updatedAt: cachedFxBundle.updatedAt,
              ttlSec
            });
          }
        }
      } catch (_e) {}
    }

    const fallbackRates = cachedFxBundle?.rates || DEFAULT_FX_RATES;
    return res.json({
      ok: true,
      base,
      target,
      rate: fallbackRates[target] ?? 1,
      rates: fallbackRates,
      source: cachedFxBundle?.source || 'Treasury Reference Fallback',
      updatedAt: cachedFxBundle?.updatedAt || new Date().toISOString(),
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

      if (headerCountry && headerCountry !== 'XX' && headerCountry !== 'T1' && headerCountry.length === 2) {
        return res.json({
          ok: true,
          countryCode: headerCountry,
          countryName: headerCountry,
          currency: mapCountryToCurrency(headerCountry),
          source: 'edge-header'
        });
      }

      const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const rawIp = forwarded || req.socket.remoteAddress || '';
      const isLocalIp =
        !rawIp ||
        rawIp === '::1' ||
        rawIp === '127.0.0.1' ||
        rawIp.startsWith('10.') ||
        rawIp.startsWith('192.168.') ||
        rawIp.startsWith('172.');

      const lookupUrl = isLocalIp
        ? 'https://ipwho.is/'
        : `https://ipwho.is/${encodeURIComponent(rawIp)}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1600);
      try {
        const geoRes = await fetch(lookupUrl, { signal: controller.signal });
        if (geoRes.ok) {
          const geoJson: any = await geoRes.json();
          const cc = String(geoJson?.country_code || '').toUpperCase();
          if (cc && cc.length === 2) {
            return res.json({
              ok: true,
              countryCode: cc,
              countryName: String(geoJson?.country || cc),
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
          if (cc && cc.length === 2) {
            return res.json({
              ok: true,
              countryCode: cc,
              countryName: String(bdcJson?.countryName || cc),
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
          if (cc && cc.length === 2) {
            return res.json({
              ok: true,
              countryCode: cc,
              countryName: String(nomJson?.address?.country || cc),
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
