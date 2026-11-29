import { useEffect } from 'react';
import {
  detectGeoCurrency,
  resolveCountryFromCoordinates,
  setDefaultCurrencyByCountry
} from '../lib/currency';

/**
 * Automatically resolves visitor country via Browser Geolocation (with IP fallback)
 * and sets the initial site-wide display currency (INR, MYR, SGD, USD, etc.).
 */
export function useBrowserGeolocationCurrency() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;

    if (!('geolocation' in navigator) || !navigator.geolocation) {
      detectGeoCurrency().catch(() => {});
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        if (cancelled) return;
        const { latitude, longitude } = position.coords;
        const resolved = await resolveCountryFromCoordinates(latitude, longitude);
        if (cancelled) return;

        if (resolved?.countryCode) {
          setDefaultCurrencyByCountry(
            resolved.countryCode,
            resolved.countryName,
            'browser-geolocation'
          );
        } else {
          detectGeoCurrency().catch(() => {});
        }
      },
      () => {
        if (!cancelled) {
          detectGeoCurrency().catch(() => {});
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 6000,
        maximumAge: 300000
      }
    );

    return () => {
      cancelled = true;
    };
  }, []);
}
