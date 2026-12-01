import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Plug,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldCheck,
  Sliders,
  Ticket as TicketIcon,
  Wallet,
  Webhook,
  Wrench,
  XCircle
} from 'lucide-react';
import {
  Booking,
  GlobalSettings,
  SupplierApiConfig,
  SupplierApiMode,
  Ticket
} from '../types';
import {
  applySupplierMarkup,
  computeTicketSellingRates,
  getMergedSupplierConfig
} from '../lib/supplierPricing';
import { getAdminAuthHeaders } from '../lib/adminSession';
import { apiFetch } from '../lib/csrf';

interface GlobalTixEnvStatus {
  hasBaseUrl: boolean;
  hasAgentId: boolean;
  hasUsername: boolean;
  hasPassword: boolean;
  hasApiKey: boolean;
  hasWebhookSecret: boolean;
  liveReady: boolean;
  hasCachedJwt: boolean;
  jwtExpiresAt: string | null;
  baseUrlHost: string;
}

interface GlobalTixCountry {
  code: string;
  name: string;
  currency: string;
  productCount: number;
  isDefault?: boolean;
}

interface GlobalTixWalletLedgerEntry {
  id: string;
  timestamp: string;
  type: 'DEBIT_RESERVE' | 'CREDIT_RELEASE' | 'CREDIT_CANCEL_REFUND' | 'OPENING_BALANCE';
  amountMyr: number;
  balanceAfterMyr: number;
  bookingId?: string;
  referenceNumber?: string;
  note: string;
}

interface GlobalTixWalletStatus {
  ok: boolean;
  mode: SupplierApiMode;
  currency: string;
  balanceMyr: number;
  updatedAt: string;
  recentTransactions: GlobalTixWalletLedgerEntry[];
  warning?: string;
}

interface GlobalTixWebhookEventLog {
  id: string;
  receivedAt: string;
  eventType: string;
  mode: SupplierApiMode;
  bookingId?: string;
  referenceNumber?: string;
  status: 'APPLIED' | 'IGNORED' | 'REJECTED';
  summary: string;
  ticketPdfUrl?: string;
}

interface SupplierApiHubProps {
  settings: any[];
  onUpdateSettings: (nextSettings: any[]) => Promise<void> | void;
  tickets: Ticket[];
  onUpdateTickets: (nextTickets: Ticket[]) => Promise<void> | void;
  bookings: Booking[];
  onUpdateBookings: (nextBookings: Booking[]) => Promise<void> | void;
  getNormalizedItem: (id: string) => any;
  showToast: (msg: string) => void;
}

const isSafeTicketPdfUrl = (url?: string): boolean =>
  Boolean(url && (/^https:\/\//i.test(url) || url.startsWith('/api/suppliers/ticket-pdf/')));

export default function SupplierApiHub({
  settings,
  onUpdateSettings,
  tickets,
  onUpdateTickets,
  bookings,
  onUpdateBookings,
  getNormalizedItem,
  showToast
}: SupplierApiHubProps) {
  const globalSettings: Partial<GlobalSettings> = useMemo(
    () => (settings || []).find((s: any) => s.id === 'global') || {},
    [settings]
  );

  const initialConfig = useMemo(
    () => getMergedSupplierConfig(globalSettings),
    [globalSettings]
  );

  const [config, setConfig] = useState<SupplierApiConfig>(initialConfig);
  const [envStatus, setEnvStatus] = useState<GlobalTixEnvStatus | null>(null);
  const [countries, setCountries] = useState<GlobalTixCountry[]>([
    { code: 'MY', name: 'Malaysia', currency: 'MYR', productCount: 8, isDefault: true },
    { code: 'SG', name: 'Singapore', currency: 'MYR', productCount: 2 },
    { code: 'TH', name: 'Thailand', currency: 'MYR', productCount: 1 },
    { code: 'ID', name: 'Indonesia', currency: 'MYR', productCount: 1 },
    { code: 'VN', name: 'Vietnam', currency: 'MYR', productCount: 0 },
    { code: 'JP', name: 'Japan', currency: 'MYR', productCount: 0 }
  ]);
  const [walletStatus, setWalletStatus] = useState<GlobalTixWalletStatus | null>(null);
  const [loadingWallet, setLoadingWallet] = useState(false);
  const [webhookLogs, setWebhookLogs] = useState<GlobalTixWebhookEventLog[]>([]);
  const [loadingWebhooks, setLoadingWebhooks] = useState(false);

  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs?: number;
  } | null>(null);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  // Catalog table filter
  const [catalogSearch, setCatalogSearch] = useState('');
  const [activeSection, setActiveSection] = useState<'overview' | 'catalog' | 'fulfillment'>('overview');

  // Fulfillment queue controls
  const [fulfillmentFilter, setFulfillmentFilter] = useState<
    'all' | 'fallback' | 'processing' | 'issued' | 'cancelled'
  >('all');
  const [retryingBookingId, setRetryingBookingId] = useState<string | null>(null);
  const [refreshingBookingId, setRefreshingBookingId] = useState<string | null>(null);
  const [manualResolveBookingId, setManualResolveBookingId] = useState<string | null>(null);
  const [manualRefInput, setManualRefInput] = useState('');
  const [manualVoucherInput, setManualVoucherInput] = useState('');
  const [cancelConfirmBookingId, setCancelConfirmBookingId] = useState<string | null>(null);
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(null);

  // Sample margin calculator input
  const [previewNetMyr, setPreviewNetMyr] = useState(100);

  const selectedCountries = useMemo(
    () =>
      Array.isArray(config.selectedCountryCodes) && config.selectedCountryCodes.length > 0
        ? config.selectedCountryCodes
        : ['MY'],
    [config.selectedCountryCodes]
  );

  const webhookReceiverUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/globaltix`
      : '/api/webhooks/globaltix';

  useEffect(() => {
    setConfig(getMergedSupplierConfig(globalSettings));
  }, [globalSettings]);

  const loadWalletBalance = useCallback(async (mode: SupplierApiMode) => {
    setLoadingWallet(true);
    try {
      const res = await apiFetch(`/api/suppliers/wallet?mode=${encodeURIComponent(mode)}`, {
        headers: getAdminAuthHeaders()
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && typeof data.balanceMyr === 'number') {
        setWalletStatus({
          ...data,
          recentTransactions: Array.isArray(data.recentTransactions) ? data.recentTransactions : []
        });
      }
    } catch {
      // keep previous state
    } finally {
      setLoadingWallet(false);
    }
  }, []);

  const loadWebhookLogs = useCallback(async () => {
    setLoadingWebhooks(true);
    try {
      const res = await apiFetch('/api/suppliers/webhooks/logs', {
        headers: getAdminAuthHeaders()
      });
      const data = await res.json();
      if (data?.ok && Array.isArray(data.events)) {
        setWebhookLogs(data.events);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoadingWebhooks(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/suppliers/status')
      .then((res) => res.json())
      .then((data) => {
        if (active && data?.ok && data?.providers?.globaltix) {
          setEnvStatus(data.providers.globaltix);
        }
      })
      .catch(() => {});

    fetch(`/api/suppliers/countries?mode=${encodeURIComponent(config.mode)}`)
      .then((res) => res.json())
      .then((data) => {
        if (active && data?.ok && Array.isArray(data.countries) && data.countries.length > 0) {
          setCountries(data.countries);
        }
      })
      .catch(() => {});

    loadWalletBalance(config.mode);
    loadWebhookLogs();

    return () => {
      active = false;
    };
  }, [config.mode, loadWalletBalance, loadWebhookLogs]);

  const persistSupplierConfig = async (
    nextCfg: SupplierApiConfig,
    silent = false
  ) => {
    setSavingConfig(true);
    try {
      const baseList = Array.isArray(settings) ? [...settings] : [];
      const gIdx = baseList.findIndex((s: any) => s.id === 'global');
      const existing = gIdx >= 0 ? baseList[gIdx] : { id: 'global' };
      const updated = {
        ...existing,
        id: 'global',
        supplierApiConfig: nextCfg
      };
      if (gIdx >= 0) baseList[gIdx] = updated;
      else baseList.push(updated);
      await onUpdateSettings(baseList);

      // Recompute stored selling prices on all GlobalTix-synced tickets so Catalog & Search stay synced
      const hasSupplierTickets = (tickets || []).some((t) => t.supplierProvider === 'globaltix');
      if (hasSupplierTickets) {
        const refreshedTickets = (tickets || []).map((tk) => {
          if (tk.supplierProvider !== 'globaltix' || !tk.wholesaleNetMyr) return tk;
          const rates = computeTicketSellingRates(tk, nextCfg);
          const nextCategories = Array.isArray(tk.ticketCategories)
            ? tk.ticketCategories.map((cat) => {
                if (!cat.wholesaleNetMyr) return cat;
                const catB2cPct =
                  tk.markupOverrideB2cPct !== undefined
                    ? tk.markupOverrideB2cPct
                    : nextCfg.b2cMarkupPercent;
                return {
                  ...cat,
                  price: applySupplierMarkup(
                    cat.wholesaleNetMyr,
                    catB2cPct,
                    nextCfg.roundingStepMyr
                  )
                };
              })
            : tk.ticketCategories;

          return {
            ...tk,
            price: rates.b2cSellMyr,
            originalPrice: Math.round(rates.b2cSellMyr * 1.15),
            ticketCategories: nextCategories
          };
        });
        await onUpdateTickets(refreshedTickets);
      }

      if (!silent) {
        showToast('GlobalTix API Connect settings, countries & markups saved.');
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const toggleCountrySelection = (code: string) => {
    setConfig((prev) => {
      const current = Array.isArray(prev.selectedCountryCodes) && prev.selectedCountryCodes.length > 0
        ? prev.selectedCountryCodes
        : ['MY'];
      const exists = current.includes(code);
      if (exists && current.length === 1) {
        showToast('At least one destination country must remain selected.');
        return prev;
      }
      const next = exists ? current.filter((c) => c !== code) : [...current, code];
      return { ...prev, selectedCountryCodes: next };
    });
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setConnResult(null);
    try {
      const res = await apiFetch('/api/suppliers/test', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ provider: 'globaltix', mode: config.mode })
      });
      const data = await res.json();
      setConnResult({
        ok: Boolean(data?.ok),
        message: data?.message || 'Connection test completed.',
        latencyMs: data?.latencyMs
      });
      if (data?.env) setEnvStatus(data.env);
      const nextCfg: SupplierApiConfig = {
        ...config,
        lastHealthCheckAt: new Date().toISOString(),
        lastHealthStatus: data?.status || (data?.ok ? 'sandbox_ready' : 'error')
      };
      setConfig(nextCfg);
      await persistSupplierConfig(nextCfg, true);
      await loadWalletBalance(config.mode);
      showToast(data?.ok ? 'GlobalTix API Connect verified.' : 'GlobalTix check reported an issue.');
    } catch (err: any) {
      setConnResult({
        ok: false,
        message: err?.message || 'Unable to reach backend supplier route.'
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSyncCatalog = async () => {
    setSyncingCatalog(true);
    try {
      const res = await apiFetch('/api/suppliers/sync', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          provider: 'globaltix',
          mode: config.mode,
          b2cMarkupPercent: config.b2cMarkupPercent,
          roundingStepMyr: config.roundingStepMyr,
          countryCodes: selectedCountries
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !Array.isArray(data.tickets)) {
        showToast(data?.warning || data?.error || 'GlobalTix sync failed.');
        return;
      }

      const existingMap = new Map<string, Ticket>();
      (tickets || []).forEach((t) => existingMap.set(t.id, t));

      const mergedList: Ticket[] = [...(tickets || [])];
      let addedCount = 0;
      let updatedCount = 0;

      for (const incoming of data.tickets as Ticket[]) {
        const prev = existingMap.get(incoming.id);
        if (prev) {
          const nextTicket: Ticket = {
            ...incoming,
            image: prev.image || incoming.image,
            mediaUrls: prev.mediaUrls && prev.mediaUrls.length > 0 ? prev.mediaUrls : incoming.mediaUrls,
            markupOverrideB2cPct: prev.markupOverrideB2cPct,
            markupOverrideB2bPct: prev.markupOverrideB2bPct,
            supplierPublished: prev.supplierPublished !== undefined ? prev.supplierPublished : true
          };
          const recomputed = computeTicketSellingRates(nextTicket, config);
          nextTicket.price = recomputed.b2cSellMyr;
          nextTicket.originalPrice = Math.round(recomputed.b2cSellMyr * 1.15);

          const idx = mergedList.findIndex((x) => x.id === incoming.id);
          if (idx >= 0) mergedList[idx] = nextTicket;
          updatedCount++;
        } else {
          mergedList.unshift(incoming);
          addedCount++;
        }
      }

      await onUpdateTickets(mergedList);
      const nextCfg: SupplierApiConfig = {
        ...config,
        lastSyncedAt: data.syncedAt || new Date().toISOString(),
        lastSyncedCount: data.tickets.length,
        lastSyncedAddedCount: addedCount,
        lastSyncedUpdatedCount: updatedCount,
        lastSyncedCountries: Array.isArray(data.syncedCountries)
          ? data.syncedCountries
          : selectedCountries,
        lastSyncDurationMs: typeof data.durationMs === 'number' ? data.durationMs : undefined
      };
      setConfig(nextCfg);
      await persistSupplierConfig(nextCfg, true);
      if (data.syncLogId) {
        apiFetch('/api/suppliers/sync-status/counts', {
          method: 'POST',
          headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            syncLogId: data.syncLogId,
            importedCount: addedCount,
            updatedCount
          })
        }).catch(() => {});
      }
      showToast(
        `Synced ${data.tickets.length} GlobalTix attractions for ${selectedCountries.join(', ')} (${addedCount} new, ${updatedCount} updated).`
      );
      setActiveSection('catalog');
    } catch (err: any) {
      showToast(`Sync failed: ${err?.message || 'Network error'}`);
    } finally {
      setSyncingCatalog(false);
    }
  };

  const supplierTickets = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return (tickets || []).filter((tk) => {
      if (tk.supplierProvider !== 'globaltix') return false;
      if (!q) return true;
      return (
        (tk.name || '').toLowerCase().includes(q) ||
        (tk.location || '').toLowerCase().includes(q) ||
        (tk.supplierProductId || '').toLowerCase().includes(q) ||
        (tk.supplierCountryCode || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, catalogSearch]);

  const handleUpdateTicketOverride = async (
    ticketId: string,
    patch: Partial<Ticket>
  ) => {
    const updated = (tickets || []).map((tk) => {
      if (tk.id !== ticketId) return tk;
      const candidate: Ticket = { ...tk, ...patch };
      const rates = computeTicketSellingRates(candidate, config);
      const nextCats = Array.isArray(candidate.ticketCategories)
        ? candidate.ticketCategories.map((c) => {
            if (!c.wholesaleNetMyr) return c;
            return {
              ...c,
              price: applySupplierMarkup(
                c.wholesaleNetMyr,
                rates.b2cMarkupPct,
                config.roundingStepMyr
              )
            };
          })
        : candidate.ticketCategories;

      return {
        ...candidate,
        price: rates.b2cSellMyr,
        originalPrice: Math.round(rates.b2cSellMyr * 1.15),
        ticketCategories: nextCats
      };
    });
    await onUpdateTickets(updated);
  };

  const allSupplierBookings = useMemo(
    () =>
      (bookings || []).filter((b) => {
        const item = getNormalizedItem(b.pkgId);
        return Boolean(b.supplierProvider || item?.supplierProvider);
      }),
    [bookings, getNormalizedItem]
  );

  const supplierBookings = useMemo(() => {
    if (fulfillmentFilter === 'fallback') {
      return allSupplierBookings.filter((b) => b.supplierFulfillmentStatus === 'OPS_FALLBACK_REQUIRED');
    }
    if (fulfillmentFilter === 'processing') {
      return allSupplierBookings.filter((b) => b.supplierFulfillmentStatus === 'PROCESSING_TICKET');
    }
    if (fulfillmentFilter === 'issued') {
      return allSupplierBookings.filter(
        (b) =>
          b.supplierFulfillmentStatus === 'ISSUED' ||
          b.supplierFulfillmentStatus === 'MANUALLY_RESOLVED'
      );
    }
    if (fulfillmentFilter === 'cancelled') {
      return allSupplierBookings.filter((b) => b.supplierFulfillmentStatus === 'CANCELLED');
    }
    return allSupplierBookings;
  }, [allSupplierBookings, fulfillmentFilter]);

  const fallbackCount = useMemo(
    () => allSupplierBookings.filter((b) => b.supplierFulfillmentStatus === 'OPS_FALLBACK_REQUIRED').length,
    [allSupplierBookings]
  );

  const processingCount = useMemo(
    () => allSupplierBookings.filter((b) => b.supplierFulfillmentStatus === 'PROCESSING_TICKET').length,
    [allSupplierBookings]
  );

  const issuedCount = useMemo(
    () =>
      allSupplierBookings.filter(
        (b) =>
          b.supplierFulfillmentStatus === 'ISSUED' ||
          b.supplierFulfillmentStatus === 'MANUALLY_RESOLVED'
      ).length,
    [allSupplierBookings]
  );

  const cancelledCount = useMemo(
    () => allSupplierBookings.filter((b) => b.supplierFulfillmentStatus === 'CANCELLED').length,
    [allSupplierBookings]
  );

  const handleRetrySupplierIssuance = async (booking: Booking) => {
    const item = getNormalizedItem(booking.pkgId);
    const supplierProductId = booking.supplierProductId || item?.supplierProductId;
    if (!supplierProductId) {
      showToast('This booking is not linked to a GlobalTix product ID.');
      return;
    }
    setRetryingBookingId(booking.id);
    try {
      const res = await apiFetch('/api/suppliers/retry-booking', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          provider: 'globaltix',
          mode: config.mode,
          bookingId: booking.id,
          supplierProductId,
          supplierTicketTypeId: booking.supplierTicketTypeId || item?.supplierTicketTypeId,
          travelDate: booking.date,
          timeSlot: booking.timeSlot || '',
          quantity: booking.pax || booking.adults || 1,
          customerName: booking.client || 'Traveler',
          customerEmail: booking.email || '',
          customerPhone: booking.phone || '',
          questionAnswers: booking.supplierQuestionAnswers || [],
          netUnitMyr:
            item?.wholesaleNetMyr ||
            Math.round(
              (Number(booking.supplierNetCostMyr) || Number(booking.total) * 0.8) /
                Math.max(1, booking.pax || 1)
            )
        })
      });
      const data = await res.json();
      const nextBookings = (bookings || []).map((b) => {
        if (b.id !== booking.id) return b;
        if (data?.ok) {
          const netCost = Number(data.wholesaleNetTotalMyr) || b.supplierNetCostMyr || 0;
          const nextStatus =
            data.fulfillmentStatus === 'PROCESSING_TICKET' ? 'PROCESSING_TICKET' : 'ISSUED';
          return {
            ...b,
            supplierProvider: 'globaltix' as const,
            supplierBookingRef: data.supplierBookingRef || data.supplierReferenceNumber,
            supplierReferenceNumber: data.supplierReferenceNumber || data.supplierBookingRef,
            supplierReservationId: data.supplierReservationId,
            supplierRef: data.supplierReferenceNumber || data.supplierBookingRef || b.supplierRef,
            supplierVoucherCode: data.supplierVoucherCode,
            supplierVoucherUrl: data.supplierVoucherUrl || data.supplierTicketPdfUrl,
            supplierTicketPdfUrl: data.supplierTicketPdfUrl || data.supplierVoucherUrl,
            supplierQrData: data.supplierQrData,
            supplierRedemptionInfo: data.supplierRedemptionInfo,
            supplierCancellable: data.supplierCancellable,
            supplierNetCostMyr: netCost,
            gfkMarginMyr: Math.max(0, (Number(b.total) || 0) - netCost),
            supplierFulfillmentStatus: nextStatus as Booking['supplierFulfillmentStatus'],
            supplierFulfilledAt: data.fulfilledAt || new Date().toISOString(),
            supplierErrorMessage: undefined,
            supplierMode: data.mode || config.mode,
            operationsStatus: 'VOUCHER_ISSUED' as const
          };
        }
        return {
          ...b,
          supplierFulfillmentStatus: 'OPS_FALLBACK_REQUIRED' as const,
          supplierErrorMessage: data?.error || 'Reserve/Confirm failed'
        };
      });
      await onUpdateBookings(nextBookings);
      await loadWalletBalance(config.mode);
      showToast(
        data?.ok
          ? `GlobalTix Reserve & Confirm succeeded: ${data.supplierReferenceNumber || data.supplierBookingRef}`
          : `Supplier retry failed: ${data?.error || 'Check Ops Desk'}`
      );
    } finally {
      setRetryingBookingId(null);
    }
  };

  const handleRefreshBookingDetails = async (booking: Booking) => {
    setRefreshingBookingId(booking.id);
    try {
      const res = await apiFetch('/api/suppliers/booking-details', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          mode: booking.supplierMode || config.mode,
          bookingId: booking.id,
          referenceNumber: booking.supplierReferenceNumber || booking.supplierBookingRef
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Unable to refresh booking details.');
        return;
      }
      const nextBookings = (bookings || []).map((b) =>
        b.id === booking.id
          ? {
              ...b,
              supplierFulfillmentStatus: data.fulfillmentStatus || b.supplierFulfillmentStatus,
              supplierReferenceNumber: data.supplierReferenceNumber || b.supplierReferenceNumber,
              supplierBookingRef: data.supplierBookingRef || b.supplierBookingRef,
              supplierVoucherCode: data.supplierVoucherCode || b.supplierVoucherCode,
              supplierVoucherUrl: data.supplierTicketPdfUrl || data.supplierVoucherUrl || b.supplierVoucherUrl,
              supplierTicketPdfUrl: data.supplierTicketPdfUrl || data.supplierVoucherUrl || b.supplierTicketPdfUrl,
              supplierQrData: data.supplierQrData || b.supplierQrData,
              supplierWebhookUpdatedAt: data.webhookUpdatedAt || new Date().toISOString()
            }
          : b
      );
      await onUpdateBookings(nextBookings);
      showToast(`GlobalTix booking details synced for #${booking.id}.`);
    } finally {
      setRefreshingBookingId(null);
    }
  };

  const handleSimulateWebhookPdf = async (booking: Booking) => {
    setRefreshingBookingId(booking.id);
    try {
      const res = await apiFetch('/api/suppliers/webhooks/simulate', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          bookingId: booking.id,
          referenceNumber: booking.supplierReferenceNumber || booking.supplierBookingRef,
          eventType: 'TICKET_PDF_READY'
        })
      });
      const data = await res.json();
      if (data?.ok) {
        const result = data.bookingResult;
        const nextBookings = (bookings || []).map((b) =>
          b.id === booking.id
            ? {
                ...b,
                supplierFulfillmentStatus: 'ISSUED' as const,
                supplierTicketPdfUrl:
                  result?.supplierTicketPdfUrl || `/api/suppliers/ticket-pdf/${encodeURIComponent(b.id)}`,
                supplierVoucherUrl:
                  result?.supplierVoucherUrl || `/api/suppliers/ticket-pdf/${encodeURIComponent(b.id)}`,
                supplierWebhookUpdatedAt: new Date().toISOString()
              }
            : b
        );
        await onUpdateBookings(nextBookings);
        await loadWebhookLogs();
        showToast(`Simulated GlobalTix PDF webhook delivered for #${booking.id}.`);
      }
    } finally {
      setRefreshingBookingId(null);
    }
  };

  const handleCancelViaGlobalTix = async (booking: Booking) => {
    const refNo = booking.supplierReferenceNumber || booking.supplierBookingRef;
    if (!refNo) {
      showToast('Missing GlobalTix reference number for cancellation.');
      return;
    }
    setCancellingBookingId(booking.id);
    try {
      const res = await apiFetch('/api/suppliers/cancel', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          mode: booking.supplierMode || config.mode,
          bookingId: booking.id,
          referenceNumber: refNo,
          reason: cancelReasonInput.trim() || 'Cancelled via GFK Admin Portal',
          refundNetMyr: booking.supplierNetCostMyr
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'GlobalTix rejected cancellation for this ticket.');
        return;
      }
      const nextBookings = (bookings || []).map((b) =>
        b.id === booking.id
          ? {
              ...b,
              status: 'CANCELLED' as const,
              supplierFulfillmentStatus: 'CANCELLED' as const,
              supplierCancelledAt: data.cancelledAt || new Date().toISOString(),
              supplierCancellationReason:
                cancelReasonInput.trim() || 'Cancelled via GlobalTix transaction/cancel'
            }
          : b
      );
      await onUpdateBookings(nextBookings);
      setCancelConfirmBookingId(null);
      setCancelReasonInput('');
      await loadWalletBalance(config.mode);
      showToast(
        `Cancelled ${refNo} via GlobalTix.${
          data.refundedToWalletMyr ? ` Refunded RM ${data.refundedToWalletMyr} to GT Wallet.` : ''
        }`
      );
    } finally {
      setCancellingBookingId(null);
    }
  };

  const handleManualResolveSave = async (booking: Booking) => {
    if (!manualRefInput.trim()) {
      showToast('Enter a supplier reference or voucher code.');
      return;
    }
    const nowIso = new Date().toISOString();
    const nextBookings = (bookings || []).map((b) =>
      b.id === booking.id
        ? {
            ...b,
            supplierBookingRef: manualRefInput.trim(),
            supplierReferenceNumber: manualRefInput.trim(),
            supplierRef: manualRefInput.trim(),
            supplierVoucherCode: manualVoucherInput.trim() || manualRefInput.trim(),
            supplierQrData: `MANUAL|${manualRefInput.trim()}|${booking.id}`,
            supplierFulfillmentStatus: 'MANUALLY_RESOLVED' as const,
            supplierFulfilledAt: nowIso,
            supplierErrorMessage: undefined,
            operationsStatus: 'VOUCHER_ISSUED' as const
          }
        : b
    );
    await onUpdateBookings(nextBookings);
    setManualResolveBookingId(null);
    setManualRefInput('');
    setManualVoucherInput('');
    showToast(`Manual e-ticket attached to #${booking.id}.`);
  };

  const previewB2cSell = applySupplierMarkup(
    previewNetMyr,
    config.b2cMarkupPercent,
    config.roundingStepMyr
  );
  const previewB2bSell = applySupplierMarkup(
    previewNetMyr,
    config.b2bMarkupPercent,
    config.roundingStepMyr
  );

  const lowBalanceThreshold = config.walletLowBalanceThresholdMyr ?? 2000;
  const isWalletLow =
    walletStatus !== null &&
    typeof walletStatus.balanceMyr === 'number' &&
    walletStatus.balanceMyr < lowBalanceThreshold;

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="bg-white border border-zinc-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-zinc-500 flex flex-wrap items-center gap-2">
            <span>GlobalTix API Connect v2</span>
            <span aria-hidden="true">·</span>
            <span>Reserve &amp; Confirm Post-Stripe</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                config.mode === 'live_production'
                  ? 'text-emerald-700 font-bold'
                  : 'text-amber-700 font-bold'
              }
            >
              {config.mode === 'live_production' ? 'Live Production Mode' : 'Sandbox Test Mode'}
            </span>
          </div>
          <h2 className="text-xl font-extrabold text-zinc-950 tracking-tight">
            GlobalTix API Connect &amp; Tiered Rate Distribution Hub
          </h2>
          <p className="text-xs text-zinc-600 max-w-2xl">
            24h JWT authentication, multi-country catalog sync (Malaysia default), dynamic checkout questions, post-Stripe Reserve + Confirm with release rollback, async PDF webhooks, cancellations, and GT Wallet monitoring.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={testingConn}
            onClick={handleTestConnection}
            className="px-4 py-2.5 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-900 text-xs font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Plug className="w-4 h-4 text-zinc-700" />
            <span>{testingConn ? 'Testing...' : 'Test Auth & Connection'}</span>
          </button>
          <button
            type="button"
            disabled={syncingCatalog}
            onClick={handleSyncCatalog}
            className="px-4 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${syncingCatalog ? 'animate-spin' : ''}`} />
            <span>
              {syncingCatalog
                ? 'Syncing...'
                : `Sync Catalog (${selectedCountries.join(', ')})`}
            </span>
          </button>
        </div>
      </div>

      {/* Section Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-zinc-200/70 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveSection('overview')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              activeSection === 'overview'
                ? 'bg-white text-zinc-950 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            Connection, Wallet &amp; Markups
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('catalog')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              activeSection === 'catalog'
                ? 'bg-white text-zinc-950 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            Synced Rates ({supplierTickets.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('fulfillment')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              activeSection === 'fulfillment'
                ? 'bg-white text-zinc-950 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            Fulfillment, Cancels &amp; Webhooks (
            {fallbackCount > 0 ? `${fallbackCount} Alert` : `${issuedCount} Issued`})
          </button>
        </div>

        {config.lastSyncedAt && (
          <div className="text-xs text-zinc-500 tabular-nums">
            Last catalog sync: {new Date(config.lastSyncedAt).toLocaleString()}
          </div>
        )}
      </div>

      {/* KPI Summary Row (includes Live GT Wallet Balance) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          className={`rounded-2xl p-4 border ${
            isWalletLow ? 'bg-amber-50/70 border-amber-300' : 'bg-white border-zinc-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-500 flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-zinc-600" />
              <span>GT Wallet Credit</span>
            </span>
            <button
              type="button"
              onClick={() => loadWalletBalance(config.mode)}
              className="text-zinc-400 hover:text-zinc-900 cursor-pointer"
              title="Refresh GT Wallet balance"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingWallet ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="text-2xl font-extrabold text-zinc-950 mt-1 tabular-nums">
            RM {(walletStatus?.balanceMyr ?? 25000).toLocaleString()}
          </div>
          <div
            className={`text-xs mt-1 font-semibold ${
              isWalletLow ? 'text-amber-800' : 'text-zinc-500'
            }`}
          >
            {isWalletLow
              ? `Low balance alert (< RM ${lowBalanceThreshold.toLocaleString()})`
              : `Alert threshold: RM ${lowBalanceThreshold.toLocaleString()}`}
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-zinc-500">Synced GlobalTix Products</div>
          <div className="text-2xl font-extrabold text-zinc-950 mt-1 tabular-nums">
            {supplierTickets.length}
          </div>
          <div className="text-xs text-zinc-500 mt-1">
            {supplierTickets.filter((t) => t.supplierPublished !== false).length} live · Countries:{' '}
            {selectedCountries.join(', ')}
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-zinc-500">B2C / B2B Markup Tiers</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
            +{config.b2cMarkupPercent}% / +{config.b2bMarkupPercent}%
          </div>
          <div className="text-xs text-zinc-500 mt-1">
            Rounded to nearest RM {config.roundingStepMyr}
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-zinc-500">E-Tickets &amp; Webhooks</div>
          <div className="text-2xl font-extrabold text-zinc-950 mt-1 tabular-nums">
            {issuedCount}
          </div>
          <div
            className={`text-xs mt-1 font-semibold ${
              fallbackCount > 0
                ? 'text-rose-700'
                : processingCount > 0
                ? 'text-indigo-700'
                : 'text-emerald-700'
            }`}
          >
            {fallbackCount > 0
              ? `${fallbackCount} Ops fallback alert`
              : processingCount > 0
              ? `${processingCount} awaiting async PDF`
              : `${cancelledCount} cancelled · 0 alerts`}
          </div>
        </div>
      </div>

      {/* TAB 1: CONNECTION, COUNTRY SELECTOR, WALLET & MARKUP RULES */}
      {activeSection === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 7 cols: Environment Mode, Country Scope, Auth Health & Webhook URL */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-200">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-zinc-700" />
                  <h3 className="text-sm font-extrabold text-zinc-950">
                    GlobalTix API Connect v2 Credentials &amp; 24h JWT Auth
                  </h3>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.globaltixEnabled}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, globaltixEnabled: e.target.checked }))
                    }
                    className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                  />
                  <span>Adapter Enabled</span>
                </label>
              </div>

              {/* Mode Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    {
                      id: 'sandbox_test' as SupplierApiMode,
                      title: 'Sandbox Test Mode',
                      desc: 'Simulates full API Connect v2 lifecycle: 2-Step Reserve/Confirm, Dynamic Questions, Async PDF Webhooks, Cancel & Sandbox GT Wallet.'
                    },
                    {
                      id: 'live_production' as SupplierApiMode,
                      title: 'Live Production API',
                      desc: 'Authenticates via POST /auth/login (24h JWT) against https://*.globaltix.com using server secrets.'
                    }
                  ]
                ).map((opt) => {
                  const selected = config.mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setConfig((prev) => ({ ...prev, mode: opt.id }))}
                      className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-zinc-950 bg-zinc-50 ring-1 ring-zinc-950'
                          : 'border-zinc-200 bg-white hover:border-zinc-300'
                      }`}
                    >
                      <div className="text-xs font-extrabold text-zinc-950 flex items-center justify-between">
                        <span>{opt.title}</span>
                        {selected && <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />}
                      </div>
                      <p className="text-xs text-zinc-600 mt-1.5 leading-relaxed">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>

              {/* Server Env Secrets Read-Only Status */}
              <div className="space-y-2.5 pt-1">
                <div className="text-xs font-bold text-zinc-900">
                  Server Environment Secrets (Settings → Secrets — strictly server-side)
                </div>
                <div className="divide-y divide-zinc-200 border border-zinc-200 rounded-xl text-xs">
                  {[
                    {
                      key: 'GLOBALTIX_API_BASE_URL',
                      present: Boolean(envStatus?.hasBaseUrl),
                      detail: envStatus?.baseUrlHost || 'https://api.globaltix.com/api (HTTPS allowlisted)'
                    },
                    {
                      key: 'GLOBALTIX_USERNAME + GLOBALTIX_PASSWORD',
                      present: Boolean(envStatus?.hasUsername && envStatus?.hasPassword),
                      detail: envStatus?.hasCachedJwt
                        ? `24h JWT active (expires ${new Date(envStatus.jwtExpiresAt || '').toLocaleTimeString()})`
                        : 'Auto-exchanged via POST /auth/login for 24h JWT bearer token'
                    },
                    {
                      key: 'GLOBALTIX_AGENT_ID / GLOBALTIX_API_KEY',
                      present: Boolean(envStatus?.hasAgentId || envStatus?.hasApiKey),
                      detail: 'Optional reseller header / static bearer fallback'
                    },
                    {
                      key: 'GLOBALTIX_WEBHOOK_SECRET',
                      present: Boolean(envStatus?.hasWebhookSecret),
                      detail: 'Timing-safe verification for POST /api/webhooks/globaltix'
                    }
                  ].map((row) => (
                    <div
                      key={row.key}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-zinc-900 text-xs">{row.key}</div>
                        <div className="text-[11px] text-zinc-500 truncate">{row.detail}</div>
                      </div>
                      <span
                        className={`text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                          row.present ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {row.present ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Configured</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Not Set (Sandbox)</span>
                          </>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Webhook Receiver URL Copy Box */}
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-zinc-900 flex items-center gap-1.5">
                    <Webhook className="w-3.5 h-3.5 text-zinc-700" />
                    <span>GlobalTix Async Ticket PDF Webhook URL</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(webhookReceiverUrl).catch(() => {});
                      showToast('Webhook receiver URL copied.');
                    }}
                    className="text-xs font-bold text-zinc-700 hover:text-zinc-950 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </button>
                </div>
                <div className="font-mono text-[11px] text-zinc-700 bg-white border border-zinc-200 rounded-lg px-3 py-2 break-all">
                  {webhookReceiverUrl}
                </div>
              </div>

              {connResult && (
                <div
                  className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                    connResult.ok
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                      : 'bg-rose-50/70 border-rose-200 text-rose-950'
                  }`}
                >
                  {connResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-bold">{connResult.message}</div>
                    {connResult.latencyMs !== undefined && (
                      <div className="text-[11px] opacity-80 tabular-nums">
                        Response time: {connResult.latencyMs}ms
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Destination Country Selector */}
            <div className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-200">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-zinc-700" />
                  <h3 className="text-sm font-extrabold text-zinc-950">
                    Catalog Sync Destinations (Malaysia Default)
                  </h3>
                </div>
                <span className="text-xs font-semibold text-zinc-500">
                  {selectedCountries.length} selected
                </span>
              </div>
              <p className="text-xs text-zinc-600">
                Choose which GlobalTix destination countries to pull during catalog sync. Malaysia (MY) is active by default; toggle Singapore, Thailand, or Indonesia whenever you want regional passes on your storefront.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {countries.map((c) => {
                  const active = selectedCountries.includes(c.code);
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => toggleCountrySelection(c.code)}
                      className={`px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-zinc-950 bg-zinc-50 text-zinc-950'
                          : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-xs font-extrabold">
                        <span>
                          {c.name} ({c.code})
                        </span>
                        {active && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
                      </div>
                      <div className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
                        {c.isDefault ? 'Default · ' : ''}
                        {c.productCount > 0 ? `${c.productCount} sandbox items` : 'Live API ready'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right 5 cols: B2C & B2B Markup Rules + GT Wallet Ledger */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-zinc-200 rounded-2xl p-6 space-y-5">
              <div className="flex items-center gap-2 pb-3 border-b border-zinc-200">
                <Sliders className="w-4 h-4 text-zinc-700" />
                <h3 className="text-sm font-extrabold text-zinc-950">
                  B2C &amp; B2B Tiered Markup &amp; Wallet Rules
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">
                    B2C Customer Markup (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    step={0.5}
                    value={config.b2cMarkupPercent}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        b2cMarkupPercent: Math.max(0, Math.min(200, Number(e.target.value) || 0))
                      }))
                    }
                    className="w-full px-3 py-2.5 bg-zinc-50 border border-zinc-300 rounded-xl text-sm font-bold text-zinc-950 tabular-nums outline-none focus:border-zinc-950 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">
                    B2B Agent Markup (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    step={0.5}
                    value={config.b2bMarkupPercent}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        b2bMarkupPercent: Math.max(0, Math.min(200, Number(e.target.value) || 0))
                      }))
                    }
                    className="w-full px-3 py-2.5 bg-zinc-50 border border-zinc-300 rounded-xl text-sm font-bold text-zinc-950 tabular-nums outline-none focus:border-zinc-950 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">
                    MYR Price Rounding
                  </label>
                  <select
                    value={config.roundingStepMyr}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        roundingStepMyr: Number(e.target.value) === 5 ? 5 : 1
                      }))
                    }
                    className="w-full px-3 py-2.5 bg-zinc-50 border border-zinc-300 rounded-xl text-xs font-bold text-zinc-950 outline-none focus:border-zinc-950 focus:bg-white"
                  >
                    <option value={1}>Nearest RM 1 (Exact)</option>
                    <option value={5}>Round up to RM 5</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">
                    Wallet Low-Balance Alert (RM)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={500}
                    value={lowBalanceThreshold}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        walletLowBalanceThresholdMyr: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full px-3 py-2.5 bg-zinc-50 border border-zinc-300 rounded-xl text-xs font-bold text-zinc-950 tabular-nums outline-none focus:border-zinc-950 focus:bg-white"
                  />
                </div>
              </div>

              <label className="w-full flex items-center gap-2.5 px-3 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.autoIssueOnStripePaid}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      autoIssueOnStripePaid: e.target.checked
                    }))
                  }
                  className="w-4 h-4 accent-emerald-700 rounded cursor-pointer shrink-0"
                />
                <span>Auto Reserve &amp; Confirm right after Stripe settles</span>
              </label>

              {/* Live Margin Calculator Preview */}
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-zinc-800">Live Rate Preview (Wholesale MYR)</span>
                  <input
                    type="number"
                    min={10}
                    step={10}
                    value={previewNetMyr}
                    onChange={(e) => setPreviewNetMyr(Math.max(1, Number(e.target.value) || 0))}
                    className="w-24 px-2.5 py-1 bg-white border border-zinc-300 rounded-lg text-right font-mono font-bold text-zinc-950 tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-zinc-200 tabular-nums">
                  <div>
                    <span className="text-[11px] text-zinc-500 block">B2C Storefront Rate</span>
                    <span className="text-base font-extrabold text-zinc-950">RM {previewB2cSell}</span>
                    <span className="text-[11px] text-emerald-700 font-semibold block">
                      +RM {Math.max(0, previewB2cSell - previewNetMyr)} profit
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-zinc-500 block">B2B Agent Rate</span>
                    <span className="text-base font-extrabold text-indigo-700">RM {previewB2bSell}</span>
                    <span className="text-[11px] text-indigo-700 font-semibold block">
                      +RM {Math.max(0, previewB2bSell - previewNetMyr)} profit
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={savingConfig}
                onClick={() => persistSupplierConfig(config, false)}
                className="w-full py-3 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-400 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>
                  {savingConfig ? 'Saving & Updating Rates...' : 'Save Settings & Recalculate Rates'}
                </span>
              </button>
            </div>

            {/* GT Wallet Activity Ledger */}
            {walletStatus &&
              Array.isArray(walletStatus.recentTransactions) &&
              walletStatus.recentTransactions.length > 0 && (
              <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200">
                  <span className="text-xs font-extrabold text-zinc-950 flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5 text-zinc-700" />
                    <span>GT Wallet Credit Ledger ({walletStatus.mode === 'live_production' ? 'Live' : 'Sandbox'})</span>
                  </span>
                  <span className="text-[11px] font-bold text-zinc-500 tabular-nums">
                    RM {(walletStatus.balanceMyr ?? 0).toLocaleString()}
                  </span>
                </div>
                <div className="divide-y divide-zinc-100 text-xs">
                  {walletStatus.recentTransactions.slice(0, 5).map((tx) => (
                    <div key={tx.id} className="py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-900 truncate">{tx.note}</div>
                        <div className="text-[11px] text-zinc-500 font-mono">
                          {tx.referenceNumber || tx.bookingId || tx.type}
                        </div>
                      </div>
                      <div
                        className={`font-mono font-bold tabular-nums shrink-0 ${
                          tx.amountMyr < 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {tx.amountMyr >= 0 ? '+' : ''}RM {tx.amountMyr.toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SYNCED CATALOG & PER-ITEM MARKUP TABLE */}
      {activeSection === 'catalog' && (
        <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Search attraction, country code, or GlobalTix ID..."
                className="w-full pl-9 pr-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-medium text-zinc-900 outline-none focus:bg-white focus:border-zinc-400"
              />
            </div>
            <button
              type="button"
              disabled={syncingCatalog}
              onClick={handleSyncCatalog}
              className="px-3.5 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingCatalog ? 'animate-spin' : ''}`} />
              <span>
                {syncingCatalog ? 'Syncing...' : `Re-Sync (${selectedCountries.join(', ')})`}
              </span>
            </button>
          </div>

          {supplierTickets.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <TicketIcon className="w-9 h-9 text-zinc-300 mx-auto" />
              <h3 className="text-sm font-extrabold text-zinc-950">
                No GlobalTix Attractions Synced Yet
              </h3>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                Click Sync Catalog above to import attractions for {selectedCountries.join(', ')} with automatic B2C (+{config.b2cMarkupPercent}%) and B2B Agent (+{config.b2bMarkupPercent}%) selling rates.
              </p>
              <button
                type="button"
                onClick={handleSyncCatalog}
                className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
              >
                Import GlobalTix Catalog ({selectedCountries.join(', ')})
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-zinc-50 border-b border-zinc-200 text-[11px] font-bold text-zinc-500">
                    <th className="py-3 px-4">Attraction &amp; API Connect Metadata</th>
                    <th className="py-3 px-3 text-right">Wholesale Net</th>
                    <th className="py-3 px-3 text-right">B2C Rate</th>
                    <th className="py-3 px-3 text-right">B2B Agent</th>
                    <th className="py-3 px-3 text-center">B2C Override %</th>
                    <th className="py-3 px-3 text-center">B2B Override %</th>
                    <th className="py-3 px-4 text-right">Storefront</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {supplierTickets.map((tk) => {
                    const rates = computeTicketSellingRates(tk, config);
                    const isPublished = tk.supplierPublished !== false;
                    const qCount = tk.questionList?.length || 0;
                    return (
                      <tr key={tk.id} className="hover:bg-zinc-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-bold text-zinc-950">{tk.name}</div>
                          <div className="text-[11px] text-zinc-500 mt-0.5">
                            <span className="font-mono">{tk.supplierProductId}</span>
                            {' · '}
                            {tk.supplierCountryCode || 'MY'}
                            {' · '}
                            {tk.location}
                            {' · '}
                            {tk.isCancellable ? 'Cancellable' : 'Non-Cancellable'}
                            {qCount > 0 ? ` · ${qCount} Checkout Question${qCount > 1 ? 's' : ''}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-zinc-700 tabular-nums whitespace-nowrap">
                          RM {rates.wholesaleNetMyr.toLocaleString()}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                          <div className="font-extrabold text-zinc-950">
                            RM {rates.b2cSellMyr.toLocaleString()}
                          </div>
                          <div className="text-[11px] text-emerald-700 font-semibold">
                            +RM {rates.b2cMarginMyr} ({rates.b2cMarkupPct}%)
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                          <div className="font-extrabold text-indigo-700">
                            RM {rates.b2bSellMyr.toLocaleString()}
                          </div>
                          <div className="text-[11px] text-indigo-600 font-semibold">
                            +RM {rates.b2bMarginMyr} ({rates.b2bMarkupPct}%)
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <input
                            type="number"
                            min={0}
                            max={200}
                            placeholder={String(config.b2cMarkupPercent)}
                            value={tk.markupOverrideB2cPct ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              handleUpdateTicketOverride(tk.id, {
                                markupOverrideB2cPct:
                                  raw === '' ? undefined : Math.max(0, Math.min(200, Number(raw) || 0))
                              });
                            }}
                            className="w-16 px-2 py-1 text-center bg-white border border-zinc-300 rounded-lg font-mono font-bold text-zinc-900 tabular-nums"
                          />
                        </td>
                        <td className="py-3 px-3 text-center">
                          <input
                            type="number"
                            min={0}
                            max={200}
                            placeholder={String(config.b2bMarkupPercent)}
                            value={tk.markupOverrideB2bPct ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              handleUpdateTicketOverride(tk.id, {
                                markupOverrideB2bPct:
                                  raw === '' ? undefined : Math.max(0, Math.min(200, Number(raw) || 0))
                              });
                            }}
                            className="w-16 px-2 py-1 text-center bg-white border border-zinc-300 rounded-lg font-mono font-bold text-zinc-900 tabular-nums"
                          />
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateTicketOverride(tk.id, {
                                supplierPublished: !isPublished
                              })
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer whitespace-nowrap ${
                              isPublished
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                                : 'bg-zinc-100 border-zinc-200 text-zinc-600 hover:bg-zinc-200'
                            }`}
                          >
                            {isPublished ? 'Published' : 'Hidden'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: POST-STRIPE FULFILLMENT, CANCELLATIONS & WEBHOOK LOGS */}
      {activeSection === 'fulfillment' && (
        <div className="space-y-6">
          <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-zinc-100 rounded-lg">
                {(
                  [
                    { id: 'all', label: `All (${allSupplierBookings.length})` },
                    { id: 'fallback', label: `Ops Fallback (${fallbackCount})` },
                    { id: 'processing', label: `Processing PDF (${processingCount})` },
                    { id: 'issued', label: `Issued (${issuedCount})` },
                    { id: 'cancelled', label: `Cancelled (${cancelledCount})` }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFulfillmentFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer whitespace-nowrap tabular-nums ${
                      fulfillmentFilter === tab.id
                        ? 'bg-white text-zinc-950 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-950'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="text-xs text-zinc-500 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                <span>Stripe Paid → Reserve + Confirm → PDF Webhook &amp; Cancel Control</span>
              </div>
            </div>

            {supplierBookings.length === 0 ? (
              <div className="p-12 text-center space-y-2">
                <QrCode className="w-9 h-9 text-zinc-300 mx-auto" />
                <h3 className="text-sm font-extrabold text-zinc-950">
                  No Supplier API Bookings in This View
                </h3>
                <p className="text-xs text-zinc-500 max-w-md mx-auto">
                  When a customer completes Stripe checkout for a GlobalTix attraction, Reserve &amp; Confirm runs automatically and displays the GlobalTix Reference, Official PDF, Question Answers, Margin, and Cancel actions here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-zinc-200">
                {supplierBookings.map((b) => {
                  const item = getNormalizedItem(b.pkgId);
                  const status = b.supplierFulfillmentStatus || 'PENDING_PAYMENT';
                  const isFallback = status === 'OPS_FALLBACK_REQUIRED';
                  const isProcessing = status === 'PROCESSING_TICKET';
                  const isCancelled = status === 'CANCELLED';
                  const isIssued = status === 'ISSUED' || status === 'MANUALLY_RESOLVED';
                  const isManualOpen = manualResolveBookingId === b.id;
                  const isCancelOpen = cancelConfirmBookingId === b.id;
                  const pdfUrl = b.supplierTicketPdfUrl || b.supplierVoucherUrl;
                  const refNo = b.supplierReferenceNumber || b.supplierBookingRef;

                  return (
                    <div key={b.id} className="p-4 sm:p-5 space-y-3 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                            <span className="font-mono font-extrabold text-zinc-950">#{b.id}</span>
                            <span aria-hidden="true">·</span>
                            <span>GlobalTix ({b.supplierMode === 'live_production' ? 'Live' : 'Sandbox'})</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-bold inline-flex items-center gap-1 ${
                                isIssued
                                  ? 'text-emerald-700'
                                  : isProcessing
                                  ? 'text-indigo-700'
                                  : isCancelled || isFallback
                                  ? 'text-rose-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              {isIssued ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : isCancelled ? (
                                <XCircle className="w-3.5 h-3.5" />
                              ) : isProcessing ? (
                                <Clock className="w-3.5 h-3.5" />
                              ) : (
                                <AlertTriangle className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {isIssued
                                  ? status === 'MANUALLY_RESOLVED'
                                    ? 'Resolved Manually'
                                    : 'E-Ticket Issued'
                                  : isProcessing
                                  ? 'Processing Official PDF'
                                  : isCancelled
                                  ? 'Cancelled via GlobalTix'
                                  : isFallback
                                  ? 'Ops Fallback Required'
                                  : 'Awaiting Stripe Payment'}
                              </span>
                            </span>
                          </div>
                          <div className="text-sm font-extrabold text-zinc-950">
                            {item?.name || item?.title || b.pkgId}
                          </div>
                          <div className="text-zinc-600">
                            {b.client} ({b.email || 'no email'}) · Date:{' '}
                            <strong className="tabular-nums">{b.date}</strong> ·{' '}
                            {b.timeSlot || 'Standard'} · {b.pax || b.adults || 1} Pax
                          </div>
                          {refNo && (
                            <div className="font-mono text-[11px] text-emerald-800 font-bold pt-0.5">
                              GlobalTix Ref: {refNo} · Voucher: {b.supplierVoucherCode || refNo}
                            </div>
                          )}
                          {b.supplierQuestionAnswers && b.supplierQuestionAnswers.length > 0 && (
                            <div className="text-[11px] text-zinc-600 pt-0.5">
                              {b.supplierQuestionAnswers
                                .map((qa) => `${qa.question}: ${qa.answer}`)
                                .join(' · ')}
                            </div>
                          )}
                          {isCancelled && b.supplierCancellationReason && (
                            <div className="text-rose-700 font-semibold pt-0.5">
                              Cancellation note: {b.supplierCancellationReason}
                            </div>
                          )}
                          {b.supplierErrorMessage && (
                            <div className="text-rose-700 font-semibold bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 mt-1">
                              API Error: {b.supplierErrorMessage}
                            </div>
                          )}
                        </div>

                        <div className="text-left sm:text-right shrink-0 space-y-2 tabular-nums">
                          <div>
                            <div className="text-sm font-extrabold text-zinc-950">
                              Sold: RM {(b.total || 0).toLocaleString()}
                            </div>
                            {b.supplierNetCostMyr !== undefined && (
                              <div className="text-[11px] text-zinc-500">
                                Net Cost: RM {b.supplierNetCostMyr.toLocaleString()} ·{' '}
                                <span className="text-emerald-700 font-bold">
                                  Margin: +RM{' '}
                                  {(
                                    b.gfkMarginMyr ??
                                    Math.max(0, (b.total || 0) - b.supplierNetCostMyr)
                                  ).toLocaleString()}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap sm:justify-end gap-2">
                            {(isFallback || (!isIssued && !isProcessing && !isCancelled && b.paymentStatus === 'PAID')) && (
                              <button
                                type="button"
                                disabled={retryingBookingId === b.id}
                                onClick={() => handleRetrySupplierIssuance(b)}
                                className="px-3 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 ${
                                    retryingBookingId === b.id ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>
                                  {retryingBookingId === b.id
                                    ? 'Reserving...'
                                    : 'Retry Reserve & Confirm'}
                                </span>
                              </button>
                            )}

                            {(isProcessing || isIssued) && refNo && (
                              <button
                                type="button"
                                disabled={refreshingBookingId === b.id}
                                onClick={() => handleRefreshBookingDetails(b)}
                                className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-800 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 ${
                                    refreshingBookingId === b.id ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>Refresh Details</span>
                              </button>
                            )}

                            {isProcessing && (b.supplierMode || config.mode) === 'sandbox_test' && (
                              <button
                                type="button"
                                disabled={refreshingBookingId === b.id}
                                onClick={() => handleSimulateWebhookPdf(b)}
                                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Webhook className="w-3.5 h-3.5" />
                                <span>Simulate PDF Webhook</span>
                              </button>
                            )}

                            {!isIssued && !isCancelled && (
                              <button
                                type="button"
                                onClick={() => {
                                  setManualResolveBookingId(isManualOpen ? null : b.id);
                                  setManualRefInput(refNo || '');
                                  setManualVoucherInput(b.supplierVoucherCode || '');
                                }}
                                className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-800 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Wrench className="w-3.5 h-3.5" />
                                <span>Attach Manual Ticket</span>
                              </button>
                            )}

                            {(isIssued || isProcessing) && refNo && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelConfirmBookingId(isCancelOpen ? null : b.id);
                                  setCancelReasonInput('');
                                }}
                                className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Cancel via GlobalTix</span>
                              </button>
                            )}

                            {isSafeTicketPdfUrl(pdfUrl) && pdfUrl && !isCancelled && (
                              <a
                                href={pdfUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 font-bold inline-flex items-center gap-1"
                              >
                                <FileText className="w-3 h-3" />
                                <span>Ticket PDF</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Inline Confirmation Prompt for Official GlobalTix Cancellation */}
                      {isCancelOpen && (
                        <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5 flex flex-wrap items-end gap-3">
                          <div className="flex-1 min-w-[220px]">
                            <label className="block text-[11px] font-bold text-rose-900 mb-1">
                              Confirm GlobalTix Cancellation (POST /transaction/cancel) — Reason
                            </label>
                            <input
                              type="text"
                              value={cancelReasonInput}
                              onChange={(e) => setCancelReasonInput(e.target.value)}
                              placeholder="e.g. Guest requested schedule change before redemption"
                              className="w-full px-3 py-2 bg-white border border-rose-300 rounded-lg text-xs text-zinc-900"
                            />
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setCancelConfirmBookingId(null)}
                              className="px-3 py-2 rounded-lg border border-zinc-300 bg-white text-zinc-700 font-bold cursor-pointer"
                            >
                              Keep Active
                            </button>
                            <button
                              type="button"
                              disabled={cancellingBookingId === b.id}
                              onClick={() => handleCancelViaGlobalTix(b)}
                              className="px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer"
                            >
                              {cancellingBookingId === b.id
                                ? 'Cancelling...'
                                : 'Confirm Cancel & Refund Wallet'}
                            </button>
                          </div>
                        </div>
                      )}

                      {isManualOpen && (
                        <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                          <div className="sm:col-span-5">
                            <label className="block text-[11px] font-bold text-zinc-600 mb-1">
                              GlobalTix Reference Number *
                            </label>
                            <input
                              type="text"
                              value={manualRefInput}
                              onChange={(e) => setManualRefInput(e.target.value)}
                              placeholder="e.g. GTREF-849201"
                              className="w-full px-3 py-2 bg-white border border-zinc-300 rounded-lg font-mono font-bold text-zinc-900"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-bold text-zinc-600 mb-1">
                              Voucher / Barcode Number
                            </label>
                            <input
                              type="text"
                              value={manualVoucherInput}
                              onChange={(e) => setManualVoucherInput(e.target.value)}
                              placeholder="Optional barcode/voucher ID"
                              className="w-full px-3 py-2 bg-white border border-zinc-300 rounded-lg font-mono font-bold text-zinc-900"
                            />
                          </div>
                          <div className="sm:col-span-3 flex gap-2">
                            <button
                              type="button"
                              onClick={() => handleManualResolveSave(b)}
                              className="flex-1 py-2 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                            >
                              Save &amp; Resolve
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent GlobalTix Webhook Delivery Log */}
          <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-zinc-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Webhook className="w-4 h-4 text-zinc-700" />
                <h3 className="text-sm font-extrabold text-zinc-950">
                  Recent GlobalTix Webhook Events
                </h3>
              </div>
              <button
                type="button"
                onClick={loadWebhookLogs}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingWebhooks ? 'animate-spin' : ''}`} />
                <span>Refresh Logs</span>
              </button>
            </div>
            {webhookLogs.length === 0 ? (
              <div className="p-6 text-xs text-zinc-500 text-center">
                No GlobalTix webhook events received in this server session yet. Configure{' '}
                <span className="font-mono text-zinc-800">{webhookReceiverUrl}</span> in your GlobalTix portal or click Simulate PDF Webhook on a processing order.
              </div>
            ) : (
              <div className="divide-y divide-zinc-200 text-xs">
                {webhookLogs.map((ev) => (
                  <div
                    key={ev.id}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold text-zinc-950">
                        {ev.eventType} · <span className="font-mono">{ev.referenceNumber || ev.bookingId || ev.id}</span>
                      </div>
                      <div className="text-[11px] text-zinc-600">{ev.summary}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`text-[11px] font-bold ${
                          ev.status === 'APPLIED'
                            ? 'text-emerald-700'
                            : ev.status === 'REJECTED'
                            ? 'text-rose-700'
                            : 'text-zinc-500'
                        }`}
                      >
                        {ev.status}
                      </div>
                      <div className="text-[11px] text-zinc-400 tabular-nums">
                        {new Date(ev.receivedAt).toLocaleTimeString()}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
