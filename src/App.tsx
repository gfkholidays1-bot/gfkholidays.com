import { useState, useEffect, FormEvent, lazy, Suspense } from 'react';
import { Agent, Booking, FlightInquiry } from './types';
import { IMAGE_MAP } from './data';
import { useBrowserGeolocationCurrency } from './hooks/useBrowserGeolocationCurrency';
import { useStorefrontData } from './hooks/useStorefrontData';
import Header from './components/Header';
import Footer from './components/Footer';
import MalaysiaHome from './components/MalaysiaHome';
import type { StripeCheckoutMeta } from './components/CheckoutAndSuccess';
import { FEATURES } from './config/features';
import MobileBottomNav from './components/MobileBottomNav';
import type { UnlockedBookingPaymentPayload } from './components/TripVoucherCenter';

const AuthModal = lazy(() => import('./components/AuthModal'));
const CatalogBrowser = lazy(() => import('./components/CatalogBrowser'));
const ProductDetail = lazy(() => import('./components/ProductDetail'));
const CheckoutForm = lazy(() =>
  import('./components/CheckoutAndSuccess').then((m) => ({ default: m.CheckoutForm }))
);
const BookingSuccess = lazy(() =>
  import('./components/CheckoutAndSuccess').then((m) => ({ default: m.BookingSuccess }))
);
const AgentPortal = lazy(() => import('./components/AgentPortal'));
const AdminPortal = lazy(() => import('./components/AdminPortal'));
const AdminAuthGate = lazy(() => import('./components/AdminAuthGate'));
const MarketplaceBookingSection = lazy(() => import('./components/MarketplaceBookingSection'));
const TripVoucherCenter = lazy(() => import('./components/TripVoucherCenter'));
const TermsAndPoliciesPage = lazy(() => import('./components/TermsAndPoliciesPage'));
import {
  syncFxConfig,
  formatCurrencyValue,
  SupportedCurrency,
  setDefaultCurrencyByCountry,
  useCurrencyRate
} from './lib/currency';
import { isHomeSectionId, scrollToHomeSection } from './lib/homeSections';
import { applyDynamicSeo } from './lib/seo';
import {
  isCompletePackageProduct,
  isHotelProduct,
  isInstantVoucherProduct,
  requiresAvailabilityCheckFirst,
  computeVoucherValidUntil,
  computeStripeSettlementEta,
  saveRecentBookingId
} from './lib/pricing';
import {
  resolveActiveBrandLogo,
  resolveBookingMailDispatch,
  dispatchTransactionalEmail,
  renderTransactionalEmail
} from './lib/mailRouting';
import { formatMyr, generateInvoicePdfBase64, resolveInvoiceModel } from './lib/invoicePdf';
import { getMergedSupplierConfig } from './lib/supplierPricing';
import { clearAdminToken, getAdminAuthHeaders, hasActiveAdminToken } from './lib/adminSession';
import { apiFetch, clearCsrfToken, ensureCsrfToken, getCsrfHeaders } from './lib/csrf';
import {
  ActiveInventoryHold,
  acquireInventoryHold,
  completeInventoryHold,
  getRemainingHoldMs,
  verifyInventoryHold
} from './lib/inventoryHold';
import { Sparkles } from 'lucide-react';

const PUBLIC_SEO_PATHS = new Set([
  '/',
  '/search',
  '/tickets',
  '/hotels',
  '/transport',
  '/flights',
  '/cruises',
  '/restaurants',
  '/marketplaces',
  '/terms',
  '/package',
  '/my-bookings'
]);

export default function App() {
  // Automatically determine user country via Browser Geolocation API and set site-wide default currency
  useBrowserGeolocationCurrency();

  // 1. Core Persistent State Engine (Firestore Collections + Merged Global Settings)
  const {
    packages,
    setPackages,
    transport,
    setTransport,
    hotels,
    setHotels,
    tickets,
    setTickets,
    agents,
    setAgents,
    bookings,
    setBookings,
    allotments,
    setAllotments,
    flightInquiries,
    setFlightInquiries,
    settings,
    setSettings,
    globalSettings
  } = useStorefrontData();

  // Track current region/currency for localized SEO & JSON-LD
  const { currency, geoInfo } = useCurrencyRate();

  // Respect explicit ?region=IN|MY|SG links (used by hreflang tags)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const region = new URLSearchParams(window.location.search).get('region')?.toUpperCase();
    if (region === 'IN') setDefaultCurrencyByCountry('IN', 'India', 'locale-timezone');
    else if (region === 'MY') setDefaultCurrencyByCountry('MY', 'Malaysia', 'locale-timezone');
    else if (region === 'SG') setDefaultCurrencyByCountry('SG', 'Singapore', 'locale-timezone');
  }, []);

  // Warm ProductDetail & CatalogBrowser chunks after initial paint so tapping any photo on mobile opens in 0ms
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      import('./components/ProductDetail').catch(() => {});
      import('./components/CatalogBrowser').catch(() => {});
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  // 2. Navigation State Engine (supports clean crawlable public URLs & /admin)
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (typeof window === 'undefined') return '/';
    const p = window.location.pathname;
    if (p === '/admin' || p.startsWith('/admin/')) return '/admin';
    if (PUBLIC_SEO_PATHS.has(p)) return p;
    return '/';
  });
  const [routeParams, setRouteParams] = useState<any>(() => {
    if (typeof window === 'undefined') return {};
    const search = new URLSearchParams(window.location.search);
    if (window.location.pathname === '/package') {
      const id = search.get('id');
      if (id) return { id };
    }
    if (window.location.pathname === '/my-bookings') {
      const bookingId = search.get('booking_id');
      if (bookingId) return { bookingId };
    }
    return {};
  });
  const [navHistory, setNavHistory] = useState<Array<{ path: string; params?: any }>>([]);

  // 3. Authentication & Sessions State Engine
  const [userRole, setUserRole] = useState<'guest' | 'customer' | 'agent' | 'admin'>('guest');
  const [adminAuthenticated, setAdminAuthenticated] = useState<boolean>(() => hasActiveAdminToken());
  const [currentAgent, setCurrentAgent] = useState<Agent | null>(null);

  // 4. Custom Inline Toast Alert
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [authModalRole, setAuthModalRole] = useState<'customer' | 'agent' | null>(null);

  // Sync dynamic route-specific & region-aware SEO tags, OpenGraph, hreflang & JSON-LD
  useEffect(() => {
    const activeProduct =
      currentPath === '/package' && routeParams?.id
        ? packages.find((p) => p.id === routeParams.id) ||
          transport.find((t) => t.id === routeParams.id) ||
          hotels.find((h) => h.id === routeParams.id) ||
          tickets.find((t) => t.id === routeParams.id)
        : undefined;

    applyDynamicSeo({
      path: currentPath,
      countryCode: geoInfo.countryCode,
      currency,
      globalSettings,
      product: activeProduct,
      imageMap: IMAGE_MAP
    });
  }, [
    currentPath,
    routeParams?.id,
    geoInfo.countryCode,
    currency,
    globalSettings.seoTitle,
    globalSettings.seoDescription,
    globalSettings.seoKeywords,
    packages,
    transport,
    hotels,
    tickets
  ]);

  // Sync Admin-configured FX buffer (+₹1 default INR, +2% international) and auto-refresh interval (120s default)
  useEffect(() => {
    syncFxConfig({
      markupInr:
        globalSettings.fxMarkupInr !== undefined ? Number(globalSettings.fxMarkupInr) : 1,
      markupPercent:
        globalSettings.fxMarkupPercent !== undefined ? Number(globalSettings.fxMarkupPercent) : 0,
      intlMarkupPercent:
        globalSettings.fxIntlMarkupPercent !== undefined
          ? Number(globalSettings.fxIntlMarkupPercent)
          : 2,
      refreshSeconds:
        globalSettings.fxRefreshSeconds !== undefined
          ? Number(globalSettings.fxRefreshSeconds)
          : 120,
      useManualRate: Boolean(globalSettings.fxUseManualRate),
      manualRateOverride: Number(globalSettings.fxManualRateOverride) || 20.65
    });
  }, [
    globalSettings.fxMarkupInr,
    globalSettings.fxMarkupPercent,
    globalSettings.fxIntlMarkupPercent,
    globalSettings.fxRefreshSeconds,
    globalSettings.fxUseManualRate,
    globalSettings.fxManualRateOverride
  ]);

  // Browser URL /admin detection & popstate history sync
  useEffect(() => {
    const syncRouteFromLocation = () => {
      const pathname = window.location.pathname;
      const hash = window.location.hash;
      const searchParams = new URLSearchParams(window.location.search);
      if (
        pathname === '/admin' ||
        pathname.startsWith('/admin/') ||
        hash === '#admin' ||
        hash === '#admin-panel' ||
        searchParams.get('admin') === 'true'
      ) {
        setCurrentPath('/admin');
        return;
      }
      if (PUBLIC_SEO_PATHS.has(pathname)) {
        setCurrentPath(pathname);
        if (pathname === '/package') {
          const pkgId = searchParams.get('id');
          setRouteParams(pkgId ? { id: pkgId } : {});
        } else if (pathname === '/my-bookings') {
          const bookingId = searchParams.get('booking_id');
          const autoOpenStripe = searchParams.get('pay_stripe') === '1';
          setRouteParams(bookingId ? { bookingId, autoOpenStripe } : { autoOpenStripe });
        }
      }
    };

    syncRouteFromLocation();
    window.addEventListener('hashchange', syncRouteFromLocation);
    window.addEventListener('popstate', syncRouteFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncRouteFromLocation);
      window.removeEventListener('popstate', syncRouteFromLocation);
    };
  }, []);

  const fulfillSupplierBookingIfApplicable = async (
    paidBooking: Booking,
    item: any
  ): Promise<Booking> => {
    const provider = paidBooking.supplierProvider || item?.supplierProvider;
    const supplierProductId = paidBooking.supplierProductId || item?.supplierProductId;
    if (!provider || !supplierProductId) return paidBooking;
    if (
      paidBooking.supplierFulfillmentStatus === 'ISSUED' ||
      paidBooking.supplierFulfillmentStatus === 'MANUALLY_RESOLVED'
    ) {
      return paidBooking;
    }

    const supplierCfg = getMergedSupplierConfig(globalSettings);
    if (!supplierCfg.autoIssueOnStripePaid) {
      return {
        ...paidBooking,
        supplierProvider: provider,
        supplierProductId,
        supplierFulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
        supplierErrorMessage: 'Auto-issuance paused in Supplier API Hub — Ops manual issue required.',
        supplierMode: supplierCfg.mode
      };
    }

    try {
      const paxQty = Math.max(1, Number(paidBooking.pax) || Number(paidBooking.adults) || 1);
      const estimatedUnitNet =
        paidBooking.supplierNetCostMyr && paxQty > 0
          ? Math.round(paidBooking.supplierNetCostMyr / paxQty)
          : Number(item?.wholesaleNetMyr) || Math.round((Number(paidBooking.total) || 0) * 0.8 / paxQty);

      const res = await apiFetch('/api/suppliers/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: supplierCfg.mode,
          bookingId: paidBooking.id,
          itemId: paidBooking.pkgId,
          optionName: paidBooking.optionName || '',
          supplierProductId,
          supplierTicketTypeId: paidBooking.supplierTicketTypeId || item?.supplierTicketTypeId,
          travelDate: paidBooking.date || new Date().toISOString().split('T')[0],
          timeSlot: paidBooking.timeSlot || '10:00 AM',
          quantity: paxQty,
          customerName: paidBooking.client || 'Traveler',
          customerEmail: paidBooking.email,
          customerPhone: paidBooking.phone,
          netUnitMyr: estimatedUnitNet,
          questionAnswers: paidBooking.supplierQuestionAnswers || []
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && (data?.supplierReferenceNumber || data?.supplierBookingRef)) {
        const totalSellingMyr = Number(paidBooking.total) || 0;
        const totalNetMyr =
          Number(data.wholesaleNetTotalMyr || data.supplierNetCostMyr || paidBooking.supplierNetCostMyr) || 0;
        const resolvedStatus =
          data.fulfillmentStatus === 'PROCESSING_TICKET' ? 'PROCESSING_TICKET' : 'ISSUED';
        return {
          ...paidBooking,
          supplierProvider: provider,
          supplierProductId,
          supplierName: 'GlobalTix Live Inventory',
          supplierRef: data.supplierReferenceNumber || data.supplierBookingRef,
          supplierBookingRef: data.supplierBookingRef || data.supplierReferenceNumber,
          supplierReferenceNumber: data.supplierReferenceNumber || data.supplierBookingRef,
          supplierReservationId: data.supplierReservationId,
          supplierVoucherCode: data.supplierVoucherCode,
          supplierVoucherUrl: data.supplierVoucherUrl || data.supplierTicketPdfUrl,
          supplierTicketPdfUrl: data.supplierTicketPdfUrl || data.supplierVoucherUrl,
          supplierQrData: data.supplierQrData,
          supplierRedemptionInfo: data.supplierRedemptionInfo,
          supplierCancellable:
            data.supplierCancellable !== undefined
              ? Boolean(data.supplierCancellable)
              : paidBooking.supplierCancellable,
          supplierNetCostMyr: totalNetMyr || paidBooking.supplierNetCostMyr,
          gfkMarginMyr:
            totalNetMyr > 0
              ? Math.max(0, totalSellingMyr - totalNetMyr)
              : paidBooking.gfkMarginMyr,
          supplierFulfillmentStatus: resolvedStatus,
          supplierFulfilledAt: data.fulfilledAt || new Date().toISOString(),
          supplierErrorMessage: undefined,
          supplierMode: data.mode || supplierCfg.mode,
          instantVoucherIssued: resolvedStatus === 'ISSUED'
        };
      }
      return {
        ...paidBooking,
        supplierProvider: provider,
        supplierProductId,
        supplierFulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
        supplierErrorMessage:
          data?.error || 'Supplier API rejected or timed out — queued for Ops Fallback.',
        supplierMode: supplierCfg.mode
      };
    } catch (err: any) {
      return {
        ...paidBooking,
        supplierProvider: provider,
        supplierProductId,
        supplierFulfillmentStatus: 'OPS_FALLBACK_REQUIRED',
        supplierErrorMessage:
          err?.message || 'Network timeout contacting GlobalTix — queued for Ops Fallback.',
        supplierMode: supplierCfg.mode
      };
    }
  };

  // Handle Stripe Checkout redirect return (?stripe_status=success|cancelled&booking_id=...&session_id=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const stripeStatus = params.get('stripe_status');
    const bookingId = params.get('booking_id');
    const urlSessionId = params.get('session_id');
    if (!stripeStatus || !bookingId) return;

    const matched = bookings.find((b) => b.id === bookingId);
    if (!matched) return;

    let cancelled = false;

    const urlCancelToken = params.get('cancel_token') || '';
    const cleanUrl = `${window.location.pathname}${window.location.hash || ''}`;
    window.history.replaceState({}, document.title, cleanUrl);

    if (stripeStatus === 'cancelled') {
      apiFetch('/api/stripe-cancel-release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, cancelToken: urlCancelToken })
      }).catch(() => {});
      showToast(`Stripe checkout cancelled for ${bookingId}. You can retry payment anytime.`);
      return;
    }

    if (stripeStatus === 'success') {
      (async () => {
        const sessionToVerify =
          urlSessionId && urlSessionId !== '{CHECKOUT_SESSION_ID}'
            ? urlSessionId
            : matched.stripeSessionId;

        if (!sessionToVerify) {
          if (!cancelled) {
            showToast(
              `Booking #${bookingId} is pending payment verification. Payment can only be confirmed once Stripe verifies the transaction.`
            );
          }
          return;
        }

        let verifiedSource: Booking['paymentVerifiedBy'] | null = null;
        try {
          const verifyRes = await apiFetch('/api/verify-stripe-session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: sessionToVerify, bookingId })
          });
          const verifyData = await verifyRes.json().catch(() => ({}));
          if (verifyRes.status === 409 || verifyData?.bounced) {
            if (!cancelled) {
              const bouncedBooking: Booking = {
                ...matched,
                status: 'CANCELLED',
                paymentStatus: verifyData?.refunded ? 'REFUNDED' : 'CANCELLED',
                operationsStatus: 'AWAITING_OPS',
                instantVoucherIssued: false
              };
              setBookings((prev) => prev.map((b) => (b.id === bookingId ? bouncedBooking : b)));
              showToast(
                verifyData?.error ||
                  'Another customer completed payment moments earlier for the last ticket. Your payment has been safely bounced and refunded.'
              );
            }
            return;
          }
          if (!verifyRes.ok || !verifyData?.verified || !verifyData?.paid) {
            if (!cancelled) {
              showToast(
                verifyData?.error ||
                  `Stripe payment for #${bookingId} is not verified as paid yet (${verifyData?.paymentStatus || 'pending'}). Your reservation remains pending until verified.`
              );
            }
            return;
          }
          verifiedSource = 'stripe_api';
        } catch {
          if (!cancelled) {
            showToast(
              `Could not verify Stripe payment for #${bookingId} right now. Your booking will update automatically once verified.`
            );
          }
          return;
        }

        if (cancelled || !verifiedSource) return;

        const productItem = getNormalizedItem(matched.pkgId);
        const allowDeposit = isCompletePackageProduct(productItem);
        const isDepositPlan = allowDeposit && matched.paymentPlan === 'deposit_30';
        const nextPayStatus: Booking['paymentStatus'] = isDepositPlan ? 'PARTIAL_DEPOSIT' : 'PAID';
        const hasAllotment = Boolean(matched.allotmentId);
        const isInstantTicket = isInstantVoucherProduct(productItem);
        const autoVoucher = isInstantTicket || hasAllotment;
        const nowIso = new Date().toISOString();
        const waitDays = Number(globalSettings.stripePayoutWaitDays) || 30;

        const nextStatus: Booking['status'] = 'CONFIRMED';
        const nextOpsStatus: Booking['operationsStatus'] = 'VOUCHER_ISSUED';
        const totalMyr = Number(matched.total) || 0;
        const paidDepositMyr = isDepositPlan
          ? Number(matched.depositAmountMyr) || Math.max(1, Math.round(totalMyr * 0.3))
          : totalMyr;
        const nextBalanceDueMyr = isDepositPlan ? Math.max(0, totalMyr - paidDepositMyr) : 0;

        const basePaidBooking: Booking = {
          ...matched,
          stripeSessionId: sessionToVerify || matched.stripeSessionId,
          paymentPlan: isDepositPlan ? 'deposit_30' : 'full',
          paymentStatus: nextPayStatus,
          paymentVerifiedBy: verifiedSource,
          status: nextStatus,
          operationsStatus: nextOpsStatus,
          depositAmountMyr: paidDepositMyr,
          balanceDueMyr: nextBalanceDueMyr,
          paidAt: matched.paidAt || nowIso,
          confirmedAt: matched.confirmedAt || nowIso,
          voucherIssuedAt: matched.voucherIssuedAt || nowIso,
          instantVoucherIssued: true,
          voucherValidUntil:
            matched.voucherValidUntil ||
            computeVoucherValidUntil(productItem, matched.date, nowIso),
          allowResale: matched.allowResale ?? Boolean(productItem?.allowResale),
          stripeSettlementEta:
            matched.stripeSettlementEta || computeStripeSettlementEta(nowIso, waitDays),
          supplierName:
            matched.supplierName ||
            (isInstantTicket
              ? 'GFK Instant E-Voucher Inventory'
              : hasAllotment
              ? 'GFK Direct Allotment Inventory'
              : 'GFK Confirmed Partner'),
          supplierRef:
            matched.supplierRef ||
            (isInstantTicket
              ? `EV-${bookingId}`
              : hasAllotment
              ? `ALOT-${bookingId}`
              : `CONF-${bookingId}`)
        };

        const updatedBooking = await fulfillSupplierBookingIfApplicable(
          basePaidBooking,
          productItem
        );
        if (cancelled) return;

        const updated = bookings.map((b) => (b.id === bookingId ? updatedBooking : b));
        setBookings(updated);
        saveRecentBookingId(bookingId);
        setRouteParams({
          booking: updatedBooking,
          product: productItem
        });
        setCurrentPath('/booking-success');
        showToast(
          updatedBooking.supplierFulfillmentStatus === 'ISSUED'
            ? `Payment verified & GlobalTix e-ticket ${updatedBooking.supplierBookingRef} issued!`
            : updatedBooking.supplierFulfillmentStatus === 'OPS_FALLBACK_REQUIRED'
            ? `Booking #${bookingId} Confirmed & Paid. Ops Desk notified to finalize supplier e-ticket.`
            : isDepositPlan
            ? `30% Booking Deposit confirmed via Stripe for ${bookingId}.`
            : `Payment successful! Booking #${bookingId} Confirmed — Invoice Paid & Settled.`
        );
      })();
    }

    return () => {
      cancelled = true;
    };
  }, [bookings.length]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  };

  const [pendingSectionId, setPendingSectionId] = useState<string | null>(() => {
    if (typeof window !== 'undefined' && isHomeSectionId(window.location.hash)) {
      return window.location.hash.replace(/^#/, '');
    }
    return null;
  });

  useEffect(() => {
    if (currentPath !== '/' || !pendingSectionId) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      requestAnimationFrame(() => {
        scrollToHomeSection(pendingSectionId);
        setPendingSectionId(null);
      });
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentPath, pendingSectionId]);

  const handleNavigate = (path: string, params: any = {}) => {
    if (!FEATURES.B2B_AGENTS_ENABLED && path === '/agent') {
      path = '/';
      params = {};
    }
    const hashSection =
      path.startsWith('/#') || path.startsWith('#')
        ? path.replace(/^\/?#/, '')
        : typeof params?.scrollToSection === 'string'
        ? params.scrollToSection.replace(/^#/, '')
        : null;

    if (hashSection && isHomeSectionId(hashSection)) {
      if (currentPath === '/') {
        scrollToHomeSection(hashSection);
        return;
      }
      setNavHistory((prev) => [...prev.slice(-9), { path: currentPath, params: routeParams }]);
      setCurrentPath('/');
      setRouteParams(params);
      setPendingSectionId(hashSection);
      return;
    }

    if (path === '/') {
      setNavHistory([]);
      setPendingSectionId(null);
      if (typeof window !== 'undefined' && !window.location.hash.includes('admin')) {
        window.history.pushState(null, document.title, '/');
      }
    } else if (path !== currentPath || params?.id !== routeParams?.id) {
      setNavHistory((prev) => [...prev.slice(-9), { path: currentPath, params: routeParams }]);
      if (typeof window !== 'undefined' && PUBLIC_SEO_PATHS.has(path)) {
        const nextUrl =
          path === '/package' && params?.id
            ? `/package?id=${encodeURIComponent(String(params.id))}`
            : path === '/my-bookings' && params?.bookingId
            ? `/my-bookings?booking_id=${encodeURIComponent(String(params.bookingId))}${
                params?.autoOpenStripe ? '&pay_stripe=1' : ''
              }`
            : path;
        window.history.pushState(null, document.title, nextUrl);
      }
    }
    setCurrentPath(path);
    setRouteParams(params);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const getRouteLabel = (path?: string): string => {
    switch (path) {
      case '/':
        return 'Back to Home';
      case '/search':
        return 'Back to Holiday Packages';
      case '/hotels':
        return 'Back to Hotels';
      case '/tickets':
        return 'Back to Attraction Tickets';
      case '/transport':
        return 'Back to Transfers';
      case '/flights':
        return 'Back to Available Flights';
      case '/restaurants':
        return 'Back to Dining & Cruises';
      case '/cruises':
        return 'Back to Cruises';
      case '/marketplaces':
        return 'Back to Marketplace Bookings';
      case '/terms':
        return 'Back to Terms & Policies';
      case '/package':
        return 'Back to Package Details';
      case '/my-bookings':
        return 'Back to My Trips & Vouchers';
      default:
        return 'Back';
    }
  };

  const handleGoBack = () => {
    if (navHistory.length > 0) {
      const prev = navHistory[navHistory.length - 1];
      setNavHistory((stack) => stack.slice(0, -1));
      const nextPath = prev.path || '/';
      setCurrentPath(nextPath);
      setRouteParams(prev.params || {});
      if (typeof window !== 'undefined' && PUBLIC_SEO_PATHS.has(nextPath)) {
        const prevUrl =
          nextPath === '/package' && prev.params?.id
            ? `/package?id=${encodeURIComponent(String(prev.params.id))}`
            : nextPath;
        window.history.replaceState(null, document.title, prevUrl);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setCurrentPath('/');
    setRouteParams({});
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, document.title, '/');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRoleLogin = (role: 'guest' | 'customer' | 'agent' | 'admin') => {
    if (role === 'agent' && !FEATURES.B2B_AGENTS_ENABLED) {
      setUserRole('guest');
      setCurrentAgent(null);
      return;
    }
    setUserRole(role);
    if (role === 'guest' || role === 'customer') {
      setCurrentAgent(null);
    }
  };

  const handleAdminLogout = async () => {
    try {
      await apiFetch('/api/admin/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: getAdminAuthHeaders()
      });
    } catch {
      // Ignore network errors on logout
    }
    clearAdminToken();
    clearCsrfToken();
    ensureCsrfToken(true).catch(() => {});
    setAdminAuthenticated(false);
    setUserRole('guest');
    showToast('Admin Portal locked.');
  };

  const handleAuthLogin = async (
    email: string,
    role: 'customer' | 'agent',
    isGoogle: boolean,
    password?: string
  ) => {
    const safeRole: 'customer' | 'agent' = FEATURES.B2B_AGENTS_ENABLED ? role : 'customer';
    if (isGoogle) {
      try {
        const { signInWithGoogle } = await import('./lib/firebase');
        const { user } = await signInWithGoogle();

        if (safeRole === 'agent') {
          const idToken = await user.getIdToken();
          const res = await apiFetch('/api/auth/agent-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ firebaseIdToken: idToken })
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.ok && data?.agent) {
            setCurrentAgent(data.agent as Agent);
            setUserRole('agent');
            handleNavigate('/agent');
            showToast('Agent Google Sign In successful.');
          } else {
            showToast(data?.error || 'No approved agent profile found for this Google account.');
            return;
          }
        } else {
          setUserRole('customer');
          showToast('Client Google Sign In successful.');
        }
      } catch (_err: any) {
        showToast('Google Sign In failed.');
        return;
      }
    } else {
      if (safeRole === 'agent') {
        if (email === 'B2B_APPLICATION') {
          showToast('Your partner application has been submitted to info@gfqld.com.');
          setAuthModalRole(null);
          return;
        }
        try {
          const res = await apiFetch('/api/auth/agent-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email.trim(), password: password || '' })
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.ok && data?.agent) {
            setCurrentAgent(data.agent as Agent);
            setUserRole('agent');
            handleNavigate('/agent');
            showToast('Agent logged in successfully.');
          } else {
            showToast(data?.error || 'Invalid agent email or password.');
            return;
          }
        } catch {
          showToast('Unable to verify agent credentials right now.');
          return;
        }
      } else {
        setUserRole('customer');
        showToast('Client Sign In successful.');
      }
    }
    setAuthModalRole(null);
  };

  const getNormalizedItem = (id: string, category?: string) => {
    if (category) {
      switch (category) {
        case 'packages': return packages.find(p => p.id === id);
        case 'transport': return transport.find(t => t.id === id);
        case 'hotels': return hotels.find(h => h.id === id);
        case 'tickets': return tickets.find(t => t.id === id);
        default: return null;
      }
    }
    return (
      packages.find(p => p.id === id) ||
      transport.find(t => t.id === id) ||
      hotels.find(h => h.id === id) ||
      tickets.find(t => t.id === id)
    );
  };

  const handleCreateFlightInquiry = async (
    payload: Omit<FlightInquiry, 'id' | 'status' | 'createdAt' | 'targetEmail'>
  ): Promise<FlightInquiry> => {
    const flightsDeskEmail = globalSettings?.flightsEmail || 'flights@gfkholidays.com';
    const newInquiry: FlightInquiry = {
      ...payload,
      id: `FLT-${Math.floor(100000 + Math.random() * 900000)}`,
      targetEmail: flightsDeskEmail,
      status: 'NEW',
      createdAt: new Date().toISOString().split('T')[0]
    };

    try {
      await setFlightInquiries([...flightInquiries, newInquiry]);
    } catch (err) {
      console.error('Failed to persist flight inquiry to Firestore:', err);
    }

    try {
      const token = globalSettings?.bookingEmailToken || globalSettings?.accountsEmailToken;
      const flightsDispatch = resolveBookingMailDispatch({ category: 'Flight', isFlight: true }, globalSettings);
      const effectiveFlightsEmail = flightsDispatch.primaryRecipient || flightsDeskEmail;

      const escapeHtml = (val: any) =>
        String(val ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');

      await dispatchTransactionalEmail(
        {
          to: effectiveFlightsEmail,
          cc: flightsDispatch.ccRecipients,
          replyTo: payload.customerEmail,
          categoryKey: 'flights',
          categoryLabel: flightsDispatch.rule.label,
          bookingId: newInquiry.id,
          subject: `[FLIGHT INQUIRY ${newInquiry.id}] ${payload.airline}${payload.flightCode ? ` (${payload.flightCode})` : ''} · ${payload.origin} → ${payload.destination}`,
          html: `<div style="font-family: sans-serif; max-width: 600px; padding: 20px; border: 1px solid #e4e4e7; border-radius: 12px;">
          <h2 style="margin-top: 0; color: #0369a1;">New Website Flight Fare / Desk Inquiry (${escapeHtml(newInquiry.id)})</h2>
          <p><strong>Service Tier:</strong> ${escapeHtml(flightsDispatch.rule.label)}</p>
          <p><strong>Routed To:</strong> ${escapeHtml(effectiveFlightsEmail)}</p>
          <p><strong>Inquiry Type:</strong> ${escapeHtml(payload.inquiryType)}</p>
          <p><strong>Airline:</strong> ${escapeHtml(payload.airline)} ${payload.flightCode ? `(${escapeHtml(payload.flightCode)})` : ''}</p>
          <p><strong>Route:</strong> ${escapeHtml(payload.origin)} → ${escapeHtml(payload.destination)}</p>
          <p><strong>Travel Date:</strong> ${escapeHtml(payload.departureDate)} · <strong>Passengers:</strong> ${escapeHtml(payload.pax)}</p>
          <hr style="border: 0; border-top: 1px solid #e4e4e7; margin: 16px 0;" />
          <p><strong>Customer:</strong> ${escapeHtml(payload.customerName)} (${escapeHtml(payload.customerEmail)})</p>
          <p><strong>Phone / WhatsApp:</strong> ${escapeHtml(payload.customerPhone)}</p>
          <p><strong>Notes:</strong> ${escapeHtml(payload.notes || '-')}</p>
        </div>`
        },
        token
      );

      if (flightsDispatch.sendCustomerCopy && payload.customerEmail) {
        const rawFlightLogo = resolveActiveBrandLogo(
          globalSettings?.invoiceLogoUrl,
          globalSettings?.logoUrl
        );
        const activeLogoSrc =
          rawFlightLogo.startsWith('http') || rawFlightLogo.startsWith('data:')
            ? rawFlightLogo
            : `${window.location.origin}${rawFlightLogo}`;

        const renderedFlightEmail = renderTransactionalEmail(
          'flight_inquiry',
          {
            client: payload.customerName || 'Traveler',
            bookingId: newInquiry.id,
            title: `${payload.airline}${payload.flightCode ? ` (${payload.flightCode})` : ''} · ${payload.origin} → ${payload.destination}`,
            serviceTier: flightsDispatch.rule.label,
            date: payload.departureDate || '',
            timeSlot: `${payload.pax || 1} Passengers · ${payload.inquiryType.replace(/_/g, ' ')}`,
            total: 'Quote Requested',
            assignedDeskEmail: effectiveFlightsEmail,
            billingEmail: flightsDispatch.billingEmail,
            policyNote: `All payment & Stripe billing matters are handled by ${flightsDispatch.billingEmail}.`,
            logo: activeLogoSrc,
            companyName: globalSettings?.invoiceConfig?.companyLegalName,
            bankDetailsHtml: ''
          },
          globalSettings
        );

        await dispatchTransactionalEmail(
          {
            to: payload.customerEmail,
            replyTo: effectiveFlightsEmail,
            categoryKey: 'flights',
            categoryLabel: flightsDispatch.rule.label,
            bookingId: `${newInquiry.id}-CUST`,
            subject: renderedFlightEmail.subject,
            html: renderedFlightEmail.html
          },
          token
        );
      }
    } catch (err) {
      console.error('Flight inquiry email dispatch warning:', err);
    }

    showToast(`Flight inquiry sent to ${flightsDeskEmail}`);
    return newInquiry;
  };

  const handleConfirmCheckout = async (
    clientName: string,
    email: string,
    phone: string,
    paymentMethod: 'stripe' | 'credit' | 'bank_transfer',
    stripeMeta?: StripeCheckoutMeta
  ): Promise<boolean> => {
    const productItem = routeParams.product;
    if (!productItem) return false;

    let activeHold: ActiveInventoryHold | null =
      stripeMeta?.activeHold || routeParams.activeHold || null;
    if (activeHold) {
      if (getRemainingHoldMs(activeHold) <= 0) {
        setRouteParams((prev: any) => ({ ...prev, activeHold: null }));
        showToast(
          'Your 5-minute checkout timer expired. Please select your tickets and pay again.'
        );
        return false;
      }

      const holdCheck = await verifyInventoryHold(activeHold);
      if (!holdCheck.valid) {
        // Timer is still active client-side — transparently re-acquire on the server
        // (handles transient dev-server restarts or network retries without falsely bouncing valid checkouts).
        const reacquire = await acquireInventoryHold({
          itemId: String(productItem.id),
          itemTitle: productItem.title || productItem.name || 'GFK Holidays Malaysia Service',
          date: routeParams.date || new Date().toISOString().split('T')[0],
          timeSlot: routeParams.timeSlot || 'Standard Admission Slot',
          optionName: routeParams.optionName || '',
          quantity: Math.max(1, Number(routeParams.pax) || 1),
          allotmentId: routeParams.matchedAllotmentId,
          reportedSpotsLeft: routeParams.reportedSpotsLeft
        });

        if (reacquire.ok && reacquire.hold) {
          activeHold = reacquire.hold;
          setRouteParams((prev: any) => ({ ...prev, activeHold: reacquire.hold }));
        } else {
          setRouteParams((prev: any) => ({ ...prev, activeHold: null }));
          showToast(
            reacquire.error ||
              holdCheck.error ||
              'Selected ticket slots were just taken by another traveler. Please refresh availability.'
          );
          return false;
        }
      }
    }

    const voucherCode = 'GFK' + Math.floor(100000 + Math.random() * 900000);
    const allowPackageDeposit = isCompletePackageProduct(productItem);
    const breakdown = stripeMeta?.pricingBreakdown || routeParams.pricingBreakdown;
    const checkoutTotal = breakdown?.grandTotalMyr ?? routeParams.total;

    // Enforce: ONLY Complete Packages allow 30% deposit; activities/tickets/hotels/transfers are Full or Bank Transfer
    const rawPlan: Booking['paymentPlan'] =
      stripeMeta?.paymentPlan || (paymentMethod === 'bank_transfer' ? 'approved_arrangement' : 'full');
    const paymentPlan: Booking['paymentPlan'] =
      rawPlan === 'deposit_30' && !allowPackageDeposit ? 'full' : rawPlan;

    const depositAmountMyr =
      paymentPlan === 'deposit_30'
        ? breakdown?.payableNowMyr ?? Math.max(1, Math.round(checkoutTotal * 0.3))
        : paymentPlan === 'approved_arrangement'
        ? 0
        : checkoutTotal;
    const balanceDueMyr =
      paymentPlan === 'deposit_30'
        ? breakdown?.balanceDueMyr ?? Math.max(0, checkoutTotal - depositAmountMyr)
        : paymentPlan === 'approved_arrangement'
        ? checkoutTotal
        : 0;
    const paxCount = Math.max(1, Number(routeParams.pax) || 1);

    const matchedAllotmentId: string | undefined = routeParams.matchedAllotmentId;
    const matchedAllotment = matchedAllotmentId
      ? allotments.find((a) => a.id === matchedAllotmentId)
      : undefined;
    const hasGuaranteedAllotment = Boolean(
      matchedAllotment && matchedAllotment.totalSlots - matchedAllotment.bookedSlots >= paxCount
    );

    const paymentsDeskEmail = globalSettings?.bookingEmail || 'booking@gfkholidays.com';
    const customMessage =
      globalSettings?.invoiceMessage ||
      `Payment confirmations & e-vouchers are coordinated via ${paymentsDeskEmail}.`;

    const supplierCfg = getMergedSupplierConfig(globalSettings);
    const supplierQuote = routeParams.supplierQuote;
    const isSupplierTicket = Boolean(
      supplierQuote?.supplierProductId ||
        (productItem?.supplierProvider && productItem?.supplierProductId)
    );
    const supplierNetUnitMyr = Number(
      supplierQuote?.wholesaleNetUnitMyr || productItem?.wholesaleNetMyr || 0
    );
    const estimatedSupplierNetTotalMyr =
      isSupplierTicket && supplierNetUnitMyr > 0
        ? Math.round(supplierNetUnitMyr * paxCount)
        : undefined;

    const isHotelOnly = isHotelProduct(productItem);
    const isAvailabilityInquiry = Boolean(
      stripeMeta?.isAvailabilityInquiry ||
        stripeMeta?.isHotelAvailabilityRequest ||
        (!isSupplierTicket && requiresAvailabilityCheckFirst(productItem))
    );
    const isInstantTicket = !isAvailabilityInquiry && (isSupplierTicket || isInstantVoucherProduct(productItem));
    const isInstantPaid = !isAvailabilityInquiry && paymentMethod === 'credit';
    const issueInstantVoucherNow = isInstantPaid && (isInstantTicket || hasGuaranteedAllotment);
    const nowIso = new Date().toISOString();
    const waitDays = Number(globalSettings.stripePayoutWaitDays) || 30;
    const travelDateStr = routeParams.date || nowIso.split('T')[0];

    const bookingStatus: Booking['status'] = isAvailabilityInquiry
      ? 'PENDING'
      : paymentMethod === 'bank_transfer'
      ? 'INVOICE_SENT'
      : issueInstantVoucherNow || (isInstantPaid && hasGuaranteedAllotment)
      ? 'CONFIRMED'
      : paymentMethod === 'stripe'
      ? 'CONFIRMED_AWAITING_PAYMENT'
      : 'REQUEST_RECEIVED';

    const paymentStatus: Booking['paymentStatus'] = isAvailabilityInquiry
      ? 'UNPAID'
      : paymentMethod === 'credit'
      ? paymentPlan === 'deposit_30'
        ? 'PARTIAL_DEPOSIT'
        : 'CREDIT_CHARGED'
      : paymentMethod === 'bank_transfer'
      ? 'PENDING_BANK_TRANSFER'
      : 'PENDING_STRIPE';

    const operationsStatus: Booking['operationsStatus'] = isAvailabilityInquiry
      ? 'SUPPLIER_REQUESTED'
      : issueInstantVoucherNow
      ? 'VOUCHER_ISSUED'
      : isInstantPaid && hasGuaranteedAllotment
      ? 'SUPPLIER_CONFIRMED'
      : 'AWAITING_OPS';

    const newBooking: Booking = {
      id: voucherCode,
      agentId: currentAgent ? currentAgent.id : null,
      pkgId: productItem.id,
      allotmentId: matchedAllotmentId,
      client: clientName || 'Traveler',
      date: travelDateStr,
      timeSlot: routeParams.timeSlot,
      optionName: stripeMeta?.optionName || routeParams.optionName,
      pax: paxCount,
      adults: stripeMeta?.adults ?? routeParams.adults ?? paxCount,
      children: stripeMeta?.children ?? routeParams.children ?? 0,
      infants: stripeMeta?.infants ?? routeParams.infants ?? 0,
      originCountry: stripeMeta?.originCountry || routeParams.originCountry || 'India',
      durationDays: stripeMeta?.durationDays || routeParams.durationDays,
      customisations: stripeMeta?.customisations || routeParams.customisations,
      pricingBreakdown: breakdown,
      total: checkoutTotal,
      commission: routeParams.commission || 0,
      status: bookingStatus,
      paymentMethod: paymentMethod,
      paymentStatus: paymentStatus,
      paymentPlan: paymentPlan,
      depositPercent: paymentPlan === 'deposit_30' ? 30 : paymentPlan === 'full' ? 100 : 0,
      depositAmountMyr: depositAmountMyr,
      balanceDueMyr: balanceDueMyr,
      arrangementNote: stripeMeta?.arrangementNote,
      operationsStatus: operationsStatus,
      instantVoucherIssued: issueInstantVoucherNow && isInstantTicket,
      voucherValidUntil: isInstantTicket
        ? computeVoucherValidUntil(productItem, travelDateStr, nowIso)
        : undefined,
      allowResale: Boolean(productItem?.allowResale),
      stripeSettlementEta:
        !isAvailabilityInquiry && paymentMethod === 'stripe'
          ? computeStripeSettlementEta(nowIso, waitDays)
          : undefined,
      supplierName: issueInstantVoucherNow
        ? isInstantTicket
          ? 'GFK Instant E-Voucher Inventory'
          : 'GFK Direct Allotment Inventory'
        : undefined,
      supplierRef: issueInstantVoucherNow
        ? isInstantTicket
          ? `EV-${voucherCode}`
          : `ALOT-${voucherCode}`
        : undefined,
      confirmedAt: issueInstantVoucherNow ? nowIso : undefined,
      voucherIssuedAt: issueInstantVoucherNow ? nowIso : undefined,
      paidAt: isInstantPaid ? nowIso : undefined,
      currency: stripeMeta?.currency || 'INR',
      xeRate: stripeMeta?.xeRate,
      chargedAmount: isAvailabilityInquiry ? 0 : stripeMeta?.chargedAmount,
      chargedAmountInr: isAvailabilityInquiry ? 0 : stripeMeta?.chargedAmountInr,
      paymentLinkUrl:
        typeof window !== 'undefined'
          ? `${window.location.origin}/my-bookings?booking_id=${encodeURIComponent(voucherCode)}&pay_stripe=1`
          : undefined,
      createdAt: nowIso.split('T')[0],
      phone: phone,
      email: email,
      ...(isSupplierTicket
        ? {
            supplierProvider: (supplierQuote?.supplierProvider || productItem.supplierProvider) as any,
            supplierProductId: supplierQuote?.supplierProductId || productItem.supplierProductId,
            supplierOptionId: supplierQuote?.supplierOptionId || productItem.supplierOptionId,
            supplierTicketTypeId:
              supplierQuote?.supplierTicketTypeId || productItem.supplierTicketTypeId,
            supplierNetCostMyr: estimatedSupplierNetTotalMyr,
            gfkMarginMyr:
              estimatedSupplierNetTotalMyr !== undefined
                ? Math.max(0, checkoutTotal - estimatedSupplierNetTotalMyr)
                : undefined,
            supplierFulfillmentStatus: 'PENDING_PAYMENT' as const,
            supplierMode: supplierQuote?.mode || supplierCfg.mode,
            supplierQuestionAnswers: stripeMeta?.supplierQuestionAnswers,
            supplierCancellable: productItem?.isCancellable
          }
        : {})
    };

    let stripeRedirectUrl: string | null = null;
    if (!isAvailabilityInquiry && paymentMethod === 'stripe') {
      const payableMyrNow = paymentPlan === 'deposit_30' ? depositAmountMyr : checkoutTotal;
      try {
        await ensureCsrfToken();
        const stripeRes = await apiFetch('/api/create-stripe-checkout', {
          method: 'POST',
          credentials: 'include',
          headers: getCsrfHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            bookingId: voucherCode,
            title: productItem.title || productItem.name || 'GFK Holidays Malaysia Service',
            currency: stripeMeta?.currency || 'INR',
            amountPayable:
              stripeMeta?.chargedAmount ||
              stripeMeta?.chargedAmountInr ||
              Math.round(payableMyrNow * 19.65),
            amountInr: stripeMeta?.chargedAmountInr || Math.round(payableMyrNow * 19.65),
            amountMyr: payableMyrNow,
            totalTripMyr: checkoutTotal,
            balanceDueMyr: balanceDueMyr,
            paymentPlan: paymentPlan,
            xeRate: stripeMeta?.xeRate || 19.65,
            customerEmail: email,
            customerName: clientName,
            pax: paxCount,
            adults: newBooking.adults || 1,
            children: newBooking.children || 0,
            nights: newBooking.customisations?.nights || 1,
            rooms: newBooking.customisations?.rooms || 1,
            originCountry: newBooking.originCountry || 'India',
            hotelTierId: newBooking.customisations?.hotelTierId,
            transportChoiceId: newBooking.customisations?.transportTierId,
            promoCode: newBooking.pricingBreakdown?.promoCode,
            date: newBooking.date,
            itemId: String(productItem.id),
            timeSlot: newBooking.timeSlot || 'Standard Admission Slot',
            optionName: newBooking.optionName || '',
            allotmentId: matchedAllotmentId,
            reportedSpotsLeft: routeParams.reportedSpotsLeft,
            holdId: activeHold?.holdId,
            holdToken: activeHold?.holdToken
          })
        });
        if (stripeRes.status === 400) {
          const errData = await stripeRes.json().catch(() => null);
          if (errData?.code === 'PRICE_MISMATCH') {
            showToast(errData?.error || 'Pricing changed — please refresh and retry checkout.');
            return false;
          }
        }
        if (stripeRes.status === 410 || stripeRes.status === 409) {
          const bounceData = await stripeRes.json().catch(() => null);
          setRouteParams((prev: any) => ({ ...prev, activeHold: null }));
          showToast(
            bounceData?.error ||
              (stripeRes.status === 409
                ? 'Another customer completed payment moments earlier for this ticket. Your payment attempt was safely bounced.'
                : 'Your 5:00 checkout timer expired. Please select your tickets and pay again.')
          );
          return false;
        }
        if (stripeRes.ok) {
          const stripeData = await stripeRes.json();
          if (stripeData?.sessionId) {
            newBooking.stripeSessionId = stripeData.sessionId;
          }
          if (stripeData?.mode === 'stripe_live_session' && stripeData?.checkoutUrl) {
            stripeRedirectUrl = stripeData.checkoutUrl;
          }
        }
      } catch (err) {
        console.warn('Stripe checkout initialization fallback:', err);
      }
    }

    if (activeHold && (!stripeRedirectUrl || paymentMethod !== 'stripe')) {
      const completeRes = await completeInventoryHold(activeHold, voucherCode);
      if (
        !completeRes.ok &&
        (completeRes.code === 'HOLD_EXPIRED' || completeRes.code === 'PAYMENT_BOUNCED_RACE_CONFLICT')
      ) {
        setRouteParams((prev: any) => ({ ...prev, activeHold: null }));
        showToast(
          completeRes.error ||
            (completeRes.code === 'PAYMENT_BOUNCED_RACE_CONFLICT'
              ? 'Another customer completed payment moments earlier for this ticket. Your payment was safely bounced.'
              : 'Your 5:00 checkout timer expired. Please start payment again.')
        );
        return false;
      }
    }

    const finalCheckoutBooking =
      isInstantPaid && isSupplierTicket
        ? await fulfillSupplierBookingIfApplicable(newBooking, productItem)
        : newBooking;

    setBookings([...bookings, finalCheckoutBooking]);
    saveRecentBookingId(voucherCode);

    if (matchedAllotment && hasGuaranteedAllotment) {
      const updatedAllotments = allotments.map((a) =>
        a.id === matchedAllotment.id
          ? { ...a, bookedSlots: Math.min(a.totalSlots, a.bookedSlots + paxCount) }
          : a
      );
      setAllotments(updatedAllotments);
    }

    if (currentAgent && paymentMethod === 'credit') {
      const debitMyr = paymentPlan === 'deposit_30' ? depositAmountMyr : checkoutTotal;
      const updatedAgents = agents.map((a) => {
        if (a.id === currentAgent.id) {
          return { ...a, wallet: { ...a.wallet, credit: a.wallet.credit - debitMyr } };
        }
        return a;
      });
      setAgents(updatedAgents);
      setCurrentAgent(updatedAgents.find((a) => a.id === currentAgent.id) || null);
    }

    const rawCheckoutLogo = resolveActiveBrandLogo(
      globalSettings?.invoiceLogoUrl,
      globalSettings?.logoUrl
    );
    const activeLogoSrc =
      rawCheckoutLogo.startsWith('http') || rawCheckoutLogo.startsWith('data:')
        ? rawCheckoutLogo
        : `${window.location.origin}${rawCheckoutLogo}`;

    const dispatch = resolveBookingMailDispatch(productItem, globalSettings);
    const cust = newBooking.customisations;
    const custSummary = cust
      ? [
          cust.hotelTierLabel || cust.hotelTierId ? `Hotel: ${cust.hotelTierLabel || cust.hotelTierId}` : '',
          cust.hotelName ? `(${cust.hotelName})` : '',
          cust.transportName ? `Transport: ${cust.transportName}` : '',
          cust.activities?.length ? `Add-ons: ${cust.activities.map((a) => `${a.name} x${a.pax}`).join(', ')}` : ''
        ]
          .filter(Boolean)
          .join(' · ')
      : '';

    const bankDetailsHtml =
      paymentMethod === 'bank_transfer'
        ? `<div style="border-top:1px solid #e5e7eb;padding:12px 0;margin:12px 0;font-size:13px;color:#111827;line-height:1.6;">
            <strong>Bank Transfer:</strong> ${globalSettings.bankAccountName || 'GFK HOLIDAYS SDN BHD'} · ${globalSettings.bankPartner || 'Maybank'} · A/C ${globalSettings.bankAccountNumber || '5141 2345 6789'}
          </div>`
        : '';

    const renderedBookingConfirmation = renderTransactionalEmail(
      'booking_confirmation',
      {
        client: clientName || 'Traveler',
        bookingId: voucherCode,
        title: isAvailabilityInquiry
          ? `${productItem?.title || productItem?.name || 'Service'} (Availability Inquiry)`
          : productItem?.title || productItem?.name || 'Service',
        serviceTier: dispatch.rule.label,
        date: newBooking.date,
        timeSlot: routeParams.timeSlot || 'Standard Schedule',
        total: isAvailabilityInquiry
          ? `RM 0 Charged Now (Est. RM ${checkoutTotal.toLocaleString()})`
          : `RM ${checkoutTotal.toLocaleString()}`,
        assignedDeskEmail: dispatch.primaryRecipient,
        billingEmail: dispatch.billingEmail,
        policyNote: isAvailabilityInquiry
          ? 'No payment has been charged yet. We will email your payment link once availability is confirmed.'
          : 'Official PDF attached. View your booking anytime at My Trips.',
        logo: activeLogoSrc,
        companyName: globalSettings?.invoiceConfig?.companyLegalName,
        bankDetailsHtml
      },
      globalSettings
    );

    try {
      const token = globalSettings?.bookingEmailToken || globalSettings?.accountsEmailToken;

      const deptResult = await dispatchTransactionalEmail(
        {
          to: dispatch.primaryRecipient,
          cc: dispatch.ccRecipients,
          replyTo: email,
          categoryKey: dispatch.categoryKey,
          categoryLabel: dispatch.rule.label,
          bookingId: voucherCode,
          subject: isAvailabilityInquiry
            ? `[${isHotelOnly ? 'HOTEL' : 'ACTIVITY'} AVAILABILITY CHECK REQUIRED] ${productItem.title || productItem.name} - ${voucherCode}`
            : `[NEW ${dispatch.rule.label.toUpperCase()}] ${productItem.title || productItem.name} - ${voucherCode}`,
          html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 620px; padding: 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; color: #0f172a; font-size: 13px; line-height: 1.6;">
          <h2 style="margin: 0 0 12px 0; font-size: 16px; color: #0f172a;">${isAvailabilityInquiry ? `${isHotelOnly ? 'Hotel Room' : 'Activity Slot'} Availability Check Requested (RM 0 Charged)` : `New Booking Received (${dispatch.rule.label})`}</h2>
          <p style="margin: 4px 0;"><strong>Booking ID:</strong> <span style="font-family:monospace;">${voucherCode}</span></p>
          <p style="margin: 4px 0;"><strong>Operations Status:</strong> ${operationsStatus}</p>
          <p style="margin: 4px 0;"><strong>Assigned Desk:</strong> ${dispatch.primaryRecipient}${dispatch.ccRecipients.length ? ` (CC: ${dispatch.ccRecipients.join(', ')})` : ''}</p>
          <p style="margin: 4px 0;"><strong>Customer:</strong> ${clientName} (${email} · ${phone})</p>
          <p style="margin: 4px 0;"><strong>Origin / Residency:</strong> ${newBooking.originCountry} · <strong>Travellers:</strong> ${newBooking.adults}A / ${newBooking.children}C / ${newBooking.infants}I</p>
          <p style="margin: 4px 0;"><strong>Product:</strong> ${productItem.title || productItem.name}</p>
          <p style="margin: 4px 0;"><strong>Check-In / Date:</strong> ${newBooking.date}</p>
          ${custSummary ? `<p style="margin: 4px 0;"><strong>Customisations:</strong> ${custSummary}</p>` : ''}
          ${cust?.specialRequests ? `<p style="margin: 4px 0;"><strong>Special Requests:</strong> ${cust.specialRequests}</p>` : ''}
          <p style="margin: 4px 0;"><strong>${isAvailabilityInquiry ? 'Estimated Total (MYR):' : 'Total (MYR):'}</strong> RM ${checkoutTotal.toLocaleString()}${!isAvailabilityInquiry && paymentPlan === 'deposit_30' ? ` (30% Deposit: RM ${depositAmountMyr.toLocaleString()} · Balance: RM ${balanceDueMyr.toLocaleString()})` : ''}</p>
          ${!isAvailabilityInquiry && stripeMeta?.chargedAmount ? `<p style="margin: 4px 0;"><strong>Payable (${stripeMeta.currency} @ ${stripeMeta.xeRate.toFixed(4)}):</strong> ${formatCurrencyValue(stripeMeta.chargedAmount, stripeMeta.currency as SupportedCurrency, true)}</p>` : ''}
          <p style="margin: 4px 0;"><strong>Payment Stage:</strong> ${isAvailabilityInquiry ? 'UNPAID — Awaiting Ops Confirmation to Unlock Payment' : `${paymentMethod.toUpperCase()} (${paymentPlan})`}</p>
          ${newBooking.arrangementNote ? `<p style="margin: 4px 0;"><strong>Customer Note:</strong> ${newBooking.arrangementNote}</p>` : ''}
          <p style="margin: 12px 0 0 0; color: #475569;">Log into the admin portal (/admin) to ${isAvailabilityInquiry ? 'confirm supplier availability and email the customer payment link' : 'confirm supplier reservations and issue official e-vouchers'}.</p>
        </div>`
        },
        token
      );

      if (dispatch.sendCustomerCopy && email) {
        let invoiceAttachments:
          | Array<{ filename: string; contentBase64: string; contentType: string }>
          | undefined;
        try {
          const pdfPayload = await generateInvoicePdfBase64(newBooking, productItem, globalSettings);
          if (pdfPayload?.base64) {
            invoiceAttachments = [
              {
                filename: pdfPayload.filename || `GFK-Invoice-${voucherCode}.pdf`,
                contentBase64: pdfPayload.base64,
                contentType: 'application/pdf'
              }
            ];
          }
        } catch (pdfErr) {
          console.warn('PDF invoice generation warning at checkout:', pdfErr);
        }

        await dispatchTransactionalEmail(
          {
            to: email,
            replyTo: dispatch.primaryRecipient,
            categoryKey: dispatch.categoryKey,
            categoryLabel: dispatch.rule.label,
            bookingId: `${voucherCode}-CUST`,
            subject: isAvailabilityInquiry
              ? `[Availability Inquiry Received #${voucherCode}] ${productItem.title || productItem.name}`
              : renderedBookingConfirmation.subject,
            html: renderedBookingConfirmation.html,
            ...(invoiceAttachments ? { attachments: invoiceAttachments } : {})
          },
          token
        );
      }

      if (!deptResult.ok) {
        console.warn('Department mail dispatch note:', deptResult.error || deptResult.code);
      }
    } catch (err) {
      console.error('Failed to trigger email API', err);
    }

    if (stripeRedirectUrl) {
      window.location.href = stripeRedirectUrl;
      return true;
    }

    if (!isAvailabilityInquiry && paymentMethod === 'stripe') {
      showToast(
        `Invoice #INV-${voucherCode} generated — complete your Stripe payment (${formatMyr(checkoutTotal)}) to confirm booking.`
      );
      handleNavigate('/my-bookings', { bookingId: voucherCode, autoOpenStripe: true });
      return true;
    }

    handleNavigate('/booking-success', { booking: finalCheckoutBooking, product: productItem });
    return true;
  };

  const handlePayUnlockedBooking = async (
    targetBooking: Booking,
    payload: UnlockedBookingPaymentPayload
  ) => {
    const productItem = getNormalizedItem(targetBooking.pkgId);
    const allowDeposit = isCompletePackageProduct(productItem);
    const effectivePlan: Booking['paymentPlan'] =
      payload.paymentPlan === 'deposit_30' && !allowDeposit ? 'full' : payload.paymentPlan;
    const invModelBefore = resolveInvoiceModel(targetBooking, productItem, globalSettings);
    const totalMyr =
      Number(payload.updatedTotalMyr || invModelBefore.grandTotalMyr || targetBooking.total) || 0;
    const dueNowMyr =
      invModelBefore.balanceDueMyr > 0 ? invModelBefore.balanceDueMyr : totalMyr;
    const depositAmountMyr =
      effectivePlan === 'deposit_30'
        ? Math.max(1, Math.round(totalMyr * 0.3))
        : dueNowMyr;
    const balanceDueMyr =
      effectivePlan === 'deposit_30' ? Math.max(0, totalMyr - depositAmountMyr) : 0;

    let stripeRedirectUrl: string | null = null;
    let nextStripeSessionId = targetBooking.stripeSessionId;

    if (payload.paymentMethod === 'stripe') {
      try {
        await ensureCsrfToken();
        const stripeRes = await apiFetch('/api/create-stripe-checkout', {
          method: 'POST',
          credentials: 'include',
          headers: getCsrfHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            bookingId: targetBooking.id,
            title: `${invModelBefore.documentTitle} #${invModelBefore.invoiceNumber} — ${
              productItem?.title || productItem?.name || 'GFK Holidays Malaysia Booking'
            }`,
            currency: 'MYR',
            amountPayable: depositAmountMyr,
            amountInr: payload.chargedAmountInr,
            amountMyr: depositAmountMyr,
            totalTripMyr: totalMyr,
            balanceDueMyr,
            paymentPlan: effectivePlan,
            xeRate: 1,
            customerEmail: targetBooking.email,
            customerName: targetBooking.client,
            pax: targetBooking.pax || targetBooking.adults || 1,
            date: targetBooking.date
          })
        });
        if (stripeRes.ok) {
          const stripeData = await stripeRes.json();
          if (stripeData?.sessionId) {
            nextStripeSessionId = stripeData.sessionId;
          }
          if (stripeData?.mode === 'stripe_live_session' && stripeData?.checkoutUrl) {
            stripeRedirectUrl = stripeData.checkoutUrl;
          }
        }
      } catch (err) {
        console.warn('Stripe session creation warning for unlocked booking:', err);
      }
    }

    if (stripeRedirectUrl) {
      const pendingRedirectBooking: Booking = {
        ...targetBooking,
        total: totalMyr,
        paymentMethod: 'stripe',
        paymentPlan: effectivePlan,
        paymentStatus: 'PENDING_STRIPE',
        status: 'CONFIRMED_AWAITING_PAYMENT',
        depositAmountMyr,
        balanceDueMyr,
        stripeSessionId: nextStripeSessionId
      };
      setBookings((prev) =>
        prev.map((b) => (b.id === targetBooking.id ? pendingRedirectBooking : b))
      );
      window.location.href = stripeRedirectUrl;
      return;
    }

    // Manual / unverified payment mode: NEVER mark a booking PAID from the browser without verified Stripe settlement.
    const nowIso = new Date().toISOString();
    const nextPaymentStatus: Booking['paymentStatus'] =
      payload.paymentMethod === 'bank_transfer' ? 'PENDING_BANK_TRANSFER' : 'PENDING_STRIPE';
    const nextBookingStatus: Booking['status'] =
      payload.paymentMethod === 'bank_transfer' ? 'INVOICE_SENT' : 'CONFIRMED_AWAITING_PAYMENT';

    const prevBreakdown = targetBooking.pricingBreakdown;
    const updatedBreakdown = prevBreakdown
      ? {
          ...prevBreakdown,
          stripeFeePercent: payload.stripeFeePercent,
          stripeFeeMyr: payload.stripeFeeMyr,
          grandTotalMyr: totalMyr,
          payableNowMyr: payload.paymentMethod === 'bank_transfer' ? 0 : depositAmountMyr,
          balanceDueMyr: totalMyr,
          depositPercent:
            effectivePlan === 'deposit_30' ? 30 : effectivePlan === 'full' ? 100 : 0
        }
      : undefined;

    const updatedBooking: Booking = {
      ...targetBooking,
      total: totalMyr,
      pricingBreakdown: updatedBreakdown,
      paymentMethod: payload.paymentMethod,
      paymentPlan: effectivePlan,
      paymentStatus: nextPaymentStatus,
      status: nextBookingStatus,
      currency: 'MYR',
      xeRate: 1,
      chargedAmount: 0,
      chargedAmountInr: payload.chargedAmountInr,
      depositPercent:
        effectivePlan === 'deposit_30' ? 30 : effectivePlan === 'full' ? 100 : 0,
      depositAmountMyr: 0,
      balanceDueMyr: totalMyr,
      arrangementNote: payload.arrangementNote || targetBooking.arrangementNote,
      stripeSessionId: nextStripeSessionId,
      instantVoucherIssued: false,
      invoiceSentAt: nowIso,
      invoicePdfSentAt: nowIso
    };

    setBookings((prev) => prev.map((b) => (b.id === targetBooking.id ? updatedBooking : b)));
    saveRecentBookingId(targetBooking.id);

    // Notify KL Operations Desk of the traveler's payment request (awaiting manual verification or live Stripe link)
    try {
      const token = globalSettings?.bookingEmailToken || globalSettings?.accountsEmailToken;
      const dispatch = resolveBookingMailDispatch(
        productItem || { id: targetBooking.pkgId },
        globalSettings
      );
      await dispatchTransactionalEmail(
        {
          to: dispatch.primaryRecipient,
          cc: dispatch.ccRecipients,
          replyTo: targetBooking.email || undefined,
          categoryKey: dispatch.categoryKey,
          categoryLabel: dispatch.rule.label,
          bookingId: targetBooking.id,
          subject:
            payload.paymentMethod === 'bank_transfer'
              ? `[BANK TRANSFER NOTICE #${targetBooking.id}] ${productItem?.title || productItem?.name || targetBooking.pkgId}`
              : `[MANUAL PAYMENT REQUEST #${targetBooking.id}] ${productItem?.title || productItem?.name || targetBooking.pkgId}`,
          html: `<div style="font-family:sans-serif;max-width:560px;padding:20px;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;color:#0f172a;">
            <h2 style="margin:0 0 10px;font-size:16px;">${payload.paymentMethod === 'bank_transfer' ? 'Bank Transfer Arrangement Submitted' : 'Stripe Payment Request (Manual Verification Mode)'}</h2>
            <p><strong>Booking ID:</strong> ${targetBooking.id}</p>
            <p><strong>Traveler:</strong> ${targetBooking.client} (${targetBooking.email || 'N/A'})</p>
            <p><strong>Amount Due:</strong> ${formatMyr(depositAmountMyr)} (Total Invoice: ${formatMyr(totalMyr)})</p>
            ${payload.arrangementNote ? `<p><strong>Note:</strong> ${payload.arrangementNote}</p>` : ''}
            <p style="color:#475569;margin-top:12px;">Status remains <strong>${nextPaymentStatus}</strong> until funds are confirmed in Admin Portal or via live Stripe webhook.</p>
          </div>`
        },
        token
      );
    } catch (mailErr) {
      console.warn('Manual payment notification warning:', mailErr);
    }

    if (payload.paymentMethod === 'bank_transfer') {
      showToast(
        `Bank transfer arrangement recorded for #${targetBooking.id}. Status remains Pending until funds clear.`
      );
      handleNavigate('/booking-success', { booking: updatedBooking, product: productItem });
    } else {
      showToast(
        `Payment request logged for #${targetBooking.id}. Your booking remains pending until verified via Stripe or Kuala Lumpur Operations Desk.`
      );
      handleNavigate('/booking-success', { booking: updatedBooking, product: productItem });
    }
  };

  // If browser navigated to /admin, require verified Admin authentication before rendering AdminPortal
  const routeLoadingFallback = (
    <div className="min-h-[50vh] flex items-center justify-center p-8 bg-white">
      <div className="flex flex-col items-center gap-3 text-zinc-500">
        <div className="w-8 h-8 rounded-full border-2 border-zinc-200 border-t-emerald-700 animate-spin" />
        <span className="text-xs font-bold tracking-wide">Loading...</span>
      </div>
    </div>
  );

  if (currentPath === '/admin') {
    if (!adminAuthenticated) {
      return (
        <Suspense fallback={routeLoadingFallback}>
          <AdminAuthGate
            onAuthenticated={() => {
              setAdminAuthenticated(true);
              setUserRole('admin');
              showToast('Admin Portal unlocked.');
            }}
            onExitToSite={() => handleNavigate('/')}
          />
        </Suspense>
      );
    }
    return (
      <div className="min-h-screen flex flex-col bg-zinc-950 font-sans text-zinc-900">
        {toastMsg && (
          <div className="fixed top-6 right-4 z-[110] bg-zinc-900 text-white px-6 py-4 rounded-2xl shadow-2xl flex items-center font-bold tracking-tight border border-zinc-800">
            <Sparkles className="w-5 h-5 mr-3 text-emerald-400" />
            <span>{toastMsg}</span>
          </div>
        )}
        <main className="flex-grow flex flex-col">
          <Suspense fallback={routeLoadingFallback}>
            <AdminPortal
              packages={packages}
              setPackages={setPackages}
              onUpdatePackages={setPackages}
              transport={transport}
              setTransport={setTransport}
              onUpdateTransport={setTransport}
              hotels={hotels}
              setHotels={setHotels}
              onUpdateHotels={setHotels}
              tickets={tickets}
              setTickets={setTickets}
              onUpdateTickets={setTickets}
              agents={agents}
              setAgents={setAgents}
              onUpdateAgents={setAgents}
              bookings={bookings}
              setBookings={setBookings}
              onUpdateBookings={setBookings}
              allotments={allotments}
              setAllotments={setAllotments}
              onUpdateAllotments={setAllotments}
              flightInquiries={flightInquiries}
              setFlightInquiries={setFlightInquiries}
              onUpdateFlightInquiries={setFlightInquiries}
              settings={settings}
              setSettings={setSettings}
              onUpdateSettings={setSettings}
              emailSettings={settings}
              onUpdateEmailSettings={setSettings}
              getNormalizedItem={getNormalizedItem}
              showToast={showToast}
              onNavigate={handleNavigate}
              onAdminLogout={handleAdminLogout}
            />
          </Suspense>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-zinc-50 font-sans text-zinc-900 selection:bg-emerald-500 selection:text-white">
      {/* Toast Alert */}
      {toastMsg && (
        <div className="fixed top-24 right-4 z-[110] bg-zinc-950 text-white px-6 py-4 rounded-2xl shadow-2xl animate-slide-in flex items-center font-bold tracking-tight border border-zinc-800">
          <Sparkles className="w-5 h-5 mr-3 text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header Menu (Strictly no Admin Portal links) */}
      <Header
        userRole={userRole}
        currentUser={currentAgent}
        onNavigate={handleNavigate}
        onLoginAs={handleRoleLogin}
        onRequestLogin={setAuthModalRole}
        logoUrl={globalSettings.logoUrl}
        showBrandText={globalSettings.showBrandText}
        logoHeight={globalSettings.logoHeight}
        logoAlign={globalSettings.logoAlign as 'left' | 'center'}
      />

      {authModalRole !== null && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={true}
            role={authModalRole}
            onClose={() => setAuthModalRole(null)}
            onLogin={handleAuthLogin}
          />
        </Suspense>
      )}

      {/* Main Container */}
      <main className="flex-grow w-full max-w-full overflow-x-clip pt-[calc(68px+env(safe-area-inset-top,0px))] lg:pt-20 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:pb-0 flex flex-col bg-white">
        <Suspense fallback={routeLoadingFallback}>
        {/* Path: HOME — Flagship Malaysia B2C Experience & Activities Hub */}
        {currentPath === '/' && (
          <MalaysiaHome
            packages={packages}
            tickets={tickets}
            hotels={hotels}
            transport={transport}
            userRole={userRole}
            currentAgent={currentAgent}
            globalSettings={globalSettings}
            onNavigate={handleNavigate}
            onRequestLogin={setAuthModalRole}
            onSubmitFlightInquiry={handleCreateFlightInquiry}
            imageMap={IMAGE_MAP}
          />
        )}

        {/* Path: B2C CATEGORY EXPLORERS */}
        {currentPath === '/search' && (
          <CatalogBrowser
            viewType="packages"
            packages={packages}
            transport={transport}
            hotels={hotels}
            tickets={tickets}
            globalSettings={globalSettings}
            userRole={userRole}
            agentCommission={currentAgent ? currentAgent.commission : 10}
            initialQuery={routeParams.query}
            initialDestination={routeParams.destination}
            initialDuration={routeParams.duration}
            initialOrigin={routeParams.originCountry}
            initialPax={routeParams.pax}
            fromExplore={Boolean(routeParams.fromExplore)}
            presetLabel={routeParams.presetLabel}
            onNavigate={handleNavigate}
            imageMap={IMAGE_MAP}
          />
        )}

        {/* Path: B2C AVAILABLE FLIGHTS (UPPER VIEW + SEARCH + QUOTE INQUIRIES) */}
        {currentPath === '/flights' && (
          <CatalogBrowser
            viewType="flights"
            packages={packages}
            transport={transport}
            hotels={hotels}
            tickets={tickets}
            globalSettings={globalSettings}
            userRole={userRole}
            agentCommission={currentAgent ? currentAgent.commission : 10}
            initialQuery={routeParams.query}
            initialOrigin={routeParams.originCountry}
            initialPax={routeParams.pax}
            onNavigate={handleNavigate}
            onSubmitFlightInquiry={handleCreateFlightInquiry}
            imageMap={IMAGE_MAP}
          />
        )}

        {/* Path: B2C TRANSPORT DIRECTORY */}
        {currentPath === '/transport' && (
          <CatalogBrowser
            viewType="transport"
            packages={packages}
            transport={transport}
            hotels={hotels}
            tickets={tickets}
            globalSettings={globalSettings}
            userRole={userRole}
            agentCommission={currentAgent ? currentAgent.commission : 10}
            initialQuery={routeParams.query}
            initialDestination={routeParams.destination}
            initialOrigin={routeParams.originCountry}
            initialPax={routeParams.pax}
            fromExplore={Boolean(routeParams.fromExplore)}
            onNavigate={handleNavigate}
            imageMap={IMAGE_MAP}
          />
        )}

        {/* Path: B2C RESTAURANTS DIRECTORY */}
        {currentPath === '/restaurants' && (
          <CatalogBrowser
            viewType="restaurants"
            packages={packages}
            transport={transport}
            hotels={hotels}
            tickets={tickets}
            globalSettings={globalSettings}
            userRole={userRole}
            agentCommission={currentAgent ? currentAgent.commission : 10}
            initialQuery={routeParams.query}
            onNavigate={handleNavigate}
            imageMap={IMAGE_MAP}
          />
        )}

        {/* Path: B2C CRUISES DIRECTORY */}
        {currentPath === '/cruises' && (
          <CatalogBrowser
            viewType="cruises"
            packages={packages}
            transport={transport}
            hotels={hotels}
            tickets={tickets}
            globalSettings={globalSettings}
            userRole={userRole}
            agentCommission={currentAgent ? currentAgent.commission : 10}
            initialQuery={routeParams.query}
            onNavigate={handleNavigate}
            imageMap={IMAGE_MAP}
          />
        )}

        {/* Path: B2C HOTELS DIRECTORY */}
        {currentPath === '/hotels' && (
          <CatalogBrowser
            viewType="hotels"
            packages={packages}
            transport={transport}
            hotels={hotels}
            tickets={tickets}
            globalSettings={globalSettings}
            userRole={userRole}
            agentCommission={currentAgent ? currentAgent.commission : 10}
            initialQuery={routeParams.query}
            initialDestination={routeParams.destination}
            initialOrigin={routeParams.originCountry}
            initialPax={routeParams.pax}
            fromExplore={Boolean(routeParams.fromExplore)}
            onNavigate={handleNavigate}
            imageMap={IMAGE_MAP}
          />
        )}

        {/* Path: B2C MARKETPLACE BOOKING HUB (Viator, TripAdvisor, GetYourGuide, Klook & Trending) */}
        {currentPath === '/marketplaces' && (
          <MarketplaceBookingSection
            settings={globalSettings}
            packages={packages}
            tickets={tickets}
            hotels={hotels}
            transport={transport}
            imageMap={IMAGE_MAP}
            currentAgent={currentAgent}
            onNavigate={handleNavigate}
            variant="page"
          />
        )}

        {/* Path: B2C TICKETS CATALOG */}
        {currentPath === '/tickets' && (
          <CatalogBrowser
            viewType="tickets"
            packages={packages}
            transport={transport}
            hotels={hotels}
            tickets={tickets}
            globalSettings={globalSettings}
            userRole={userRole}
            agentCommission={currentAgent ? currentAgent.commission : 10}
            initialQuery={routeParams.query}
            initialDestination={routeParams.destination}
            initialOrigin={routeParams.originCountry}
            initialPax={routeParams.pax}
            fromExplore={Boolean(routeParams.fromExplore)}
            onNavigate={handleNavigate}
            imageMap={IMAGE_MAP}
          />
        )}

        {/* Path: LISTING DETAIL SCREEN */}
        {currentPath === '/package' && (
          <ProductDetail
            pkgId={routeParams.id}
            userRole={userRole}
            agentCommission={currentAgent ? currentAgent.commission : 10}
            allotments={allotments}
            hotels={hotels}
            tickets={tickets}
            transport={transport}
            initialOriginCountry={routeParams.originCountry}
            initialPax={routeParams.pax}
            initialDate={routeParams.date}
            initialTab={routeParams.tab}
            getNormalizedItem={getNormalizedItem}
            onNavigate={handleNavigate}
            onBack={handleGoBack}
            backLabel={getRouteLabel(navHistory[navHistory.length - 1]?.path || '/')}
            imageMap={IMAGE_MAP}
            stripeFeePercent={
              globalSettings.stripeFeePercent !== undefined
                ? Number(globalSettings.stripeFeePercent)
                : 8
            }
            stripeGrossUpEnabled={globalSettings.stripeGrossUpEnabled !== false}
            globalSettings={globalSettings}
            showToast={showToast}
          />
        )}

        {/* Path: CHECKOUT FORM */}
        {currentPath === '/checkout' && routeParams.product && (() => {
          const checkoutDispatch = resolveBookingMailDispatch(routeParams.product, globalSettings);
          return (
            <CheckoutForm
              product={routeParams.product}
              pax={routeParams.pax}
              adults={routeParams.adults}
              children={routeParams.children}
              infants={routeParams.infants}
              originCountry={routeParams.originCountry}
              durationDays={routeParams.durationDays}
              date={routeParams.date}
              optionName={routeParams.optionName}
              timeSlot={routeParams.timeSlot}
              displayPrice={routeParams.displayPrice}
              total={routeParams.total}
              commission={routeParams.commission}
              customisations={routeParams.customisations}
              pricingBreakdown={routeParams.pricingBreakdown}
              userRole={userRole}
              currentUser={currentAgent}
              bookingEmail={globalSettings.bookingEmail || 'booking@gfkholidays.com'}
              flightsEmail={globalSettings.flightsEmail || 'flights@gfkholidays.com'}
              assignedDeskEmail={checkoutDispatch.primaryRecipient}
              serviceHierarchyLabel={checkoutDispatch.rule.label}
              bankAccountName={globalSettings.bankAccountName}
              bankPartner={globalSettings.bankPartner}
              bankAccountNumber={globalSettings.bankAccountNumber}
              stripeFeePercent={
                globalSettings.stripeFeePercent !== undefined
                  ? Number(globalSettings.stripeFeePercent)
                  : 8
              }
              stripeGrossUpEnabled={globalSettings.stripeGrossUpEnabled !== false}
              onConfirm={handleConfirmCheckout}
              onCancel={handleGoBack}
              onOpenFullTerms={() => handleNavigate('/terms')}
              backLabel={getRouteLabel(navHistory[navHistory.length - 1]?.path || '/')}
              activeHold={routeParams.activeHold || null}
              matchedAllotmentId={routeParams.matchedAllotmentId}
              reportedSpotsLeft={routeParams.reportedSpotsLeft}
              onHoldChange={(nextHold) =>
                setRouteParams((prev: any) => ({ ...prev, activeHold: nextHold }))
              }
              onTimerExpiredRefresh={() => {
                setRouteParams((prev: any) => ({ ...prev, activeHold: null }));
                if (routeParams?.product?.id) {
                  handleNavigate('/package', {
                    id: routeParams.product.id,
                    type: routeParams.product.type || routeParams.product.category,
                    refreshedAt: Date.now()
                  });
                } else {
                  handleGoBack();
                }
              }}
              showToast={showToast}
            />
          );
        })()}

        {/* Path: SUCCESS CONFIRMATION VOUCHER */}
        {currentPath === '/booking-success' && (() => {
          const successDispatch = resolveBookingMailDispatch(routeParams.product, globalSettings);
          const handleRefreshTicket = async (targetBooking: Booking) => {
            try {
              const supplierCfg = getMergedSupplierConfig(globalSettings);
              const res = await apiFetch('/api/suppliers/booking-details', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  mode: targetBooking.supplierMode || supplierCfg.mode,
                  bookingId: targetBooking.id,
                  email: targetBooking.email,
                  referenceNumber:
                    targetBooking.supplierReferenceNumber || targetBooking.supplierBookingRef
                })
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok || !data?.ok) {
                showToast(data?.error || 'Ticket PDF is still preparing. Try again shortly.');
                return;
              }
              const updatedTarget: Booking = {
                ...targetBooking,
                supplierFulfillmentStatus:
                  data.fulfillmentStatus || targetBooking.supplierFulfillmentStatus,
                supplierReferenceNumber:
                  data.supplierReferenceNumber || targetBooking.supplierReferenceNumber,
                supplierBookingRef: data.supplierBookingRef || targetBooking.supplierBookingRef,
                supplierVoucherCode: data.supplierVoucherCode || targetBooking.supplierVoucherCode,
                supplierVoucherUrl:
                  data.supplierTicketPdfUrl || data.supplierVoucherUrl || targetBooking.supplierVoucherUrl,
                supplierTicketPdfUrl:
                  data.supplierTicketPdfUrl || data.supplierVoucherUrl || targetBooking.supplierTicketPdfUrl,
                supplierQrData: data.supplierQrData || targetBooking.supplierQrData,
                supplierWebhookUpdatedAt: data.webhookUpdatedAt || new Date().toISOString()
              };
              setBookings((prev) =>
                prev.map((b) => (b.id === updatedTarget.id ? updatedTarget : b))
              );
              setRouteParams((prev: any) =>
                prev?.booking?.id === updatedTarget.id ? { ...prev, booking: updatedTarget } : prev
              );
              showToast(
                updatedTarget.supplierFulfillmentStatus === 'ISSUED'
                  ? 'Official GlobalTix Ticket PDF is ready!'
                  : 'Ticket status refreshed.'
              );
            } catch {
              showToast('Could not reach GlobalTix status endpoint right now.');
            }
          };
          return (
            <BookingSuccess
              booking={routeParams.booking}
              product={routeParams.product}
              userRole={userRole}
              globalSettings={globalSettings}
              bookingEmail={globalSettings.bookingEmail || 'booking@gfkholidays.com'}
              flightsEmail={globalSettings.flightsEmail || 'flights@gfkholidays.com'}
              assignedDeskEmail={successDispatch.primaryRecipient}
              serviceHierarchyLabel={successDispatch.rule.label}
              bankAccountName={globalSettings.bankAccountName}
              bankPartner={globalSettings.bankPartner}
              bankAccountNumber={globalSettings.bankAccountNumber}
              onRefreshSupplierTicket={handleRefreshTicket}
              onNavigate={handleNavigate}
            />
          );
        })()}

        {/* Path: LEGAL TERMS, CANCELLATION & PAYOUT POLICY */}
        {currentPath === '/terms' && (
          <TermsAndPoliciesPage
            globalSettings={globalSettings}
            onNavigate={handleNavigate}
            onBack={handleGoBack}
          />
        )}

        {/* Path: TRAVELER BOOKING & VOUCHER CENTER */}
        {currentPath === '/my-bookings' && (
          <TripVoucherCenter
            bookings={bookings}
            getNormalizedItem={getNormalizedItem}
            globalSettings={globalSettings}
            initialBookingId={routeParams?.bookingId}
            autoOpenStripe={Boolean(routeParams?.autoOpenStripe)}
            onPayUnlockedBooking={handlePayUnlockedBooking}
            onRefreshSupplierTicket={async (targetBooking: Booking) => {
              try {
                const supplierCfg = getMergedSupplierConfig(globalSettings);
                const res = await apiFetch('/api/suppliers/booking-details', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    mode: targetBooking.supplierMode || supplierCfg.mode,
                    bookingId: targetBooking.id,
                    email: targetBooking.email,
                    referenceNumber:
                      targetBooking.supplierReferenceNumber || targetBooking.supplierBookingRef
                  })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data?.ok) {
                  showToast(data?.error || 'Ticket PDF is still preparing.');
                  return;
                }
                const updatedTarget: Booking = {
                  ...targetBooking,
                  supplierFulfillmentStatus:
                    data.fulfillmentStatus || targetBooking.supplierFulfillmentStatus,
                  supplierReferenceNumber:
                    data.supplierReferenceNumber || targetBooking.supplierReferenceNumber,
                  supplierBookingRef: data.supplierBookingRef || targetBooking.supplierBookingRef,
                  supplierVoucherCode: data.supplierVoucherCode || targetBooking.supplierVoucherCode,
                  supplierVoucherUrl:
                    data.supplierTicketPdfUrl || data.supplierVoucherUrl || targetBooking.supplierVoucherUrl,
                  supplierTicketPdfUrl:
                    data.supplierTicketPdfUrl || data.supplierVoucherUrl || targetBooking.supplierTicketPdfUrl,
                  supplierQrData: data.supplierQrData || targetBooking.supplierQrData,
                  supplierWebhookUpdatedAt: data.webhookUpdatedAt || new Date().toISOString()
                };
                setBookings((prev) =>
                  prev.map((b) => (b.id === updatedTarget.id ? updatedTarget : b))
                );
                showToast(
                  updatedTarget.supplierFulfillmentStatus === 'ISSUED'
                    ? 'Official GlobalTix Ticket PDF is ready!'
                    : 'Ticket status updated.'
                );
              } catch {
                showToast('Unable to refresh GlobalTix ticket status right now.');
              }
            }}
            onNavigate={handleNavigate}
          />
        )}

        {/* Path: B2B AGENT CORE HUB (Feature-gated via FEATURES.B2B_AGENTS_ENABLED) */}
        {FEATURES.B2B_AGENTS_ENABLED && currentPath === '/agent' && currentAgent && (
          <AgentPortal
            currentUser={currentAgent}
            bookings={bookings}
            packages={packages}
            transport={transport}
            hotels={hotels}
            tickets={tickets}
            onNavigate={handleNavigate}
            getNormalizedItem={getNormalizedItem}
            showToast={showToast}
          />
        )}
        </Suspense>
      </main>

      {/* Editorial Footer */}
      <Footer
        onNavigate={handleNavigate}
        onLoginAs={handleRoleLogin}
        onRequestLogin={setAuthModalRole}
        logoUrl={globalSettings.logoUrl}
        socialChannels={globalSettings.socialChannels}
      />

      {/* Mobile Bottom Navigation Bar (B2C Travel OTA Native App Experience) */}
      <MobileBottomNav
        currentPath={currentPath}
        userRole={userRole}
        currentAgent={currentAgent}
        onNavigate={handleNavigate}
        onRequestLogin={setAuthModalRole}
      />
    </div>
  );
}
