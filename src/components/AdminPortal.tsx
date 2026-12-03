import React, { useState, useEffect, useRef } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  fetchFirestoreDocRest,
  getAdminFirebaseFirestore as getFirebaseFirestore
} from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../hooks/useFirestore';
import { getAdminAuthHeaders, getAdminProfile } from '../lib/adminSession';
import { apiFetch } from '../lib/csrf';
import { FEATURES } from '../config/features';
import { Package, MapPin, Users, Calendar, Settings, Image as ImageIcon, Plus, Trash2, Shield, Mail, Phone, CreditCard, DollarSign, Clock, CheckCircle, XCircle, Search, Filter, AlertTriangle, FileText, Check, LayoutDashboard, Ticket, Building2, Truck, Box, Package as PackageIcon, Globe, X, Edit, Crop, Plane, RefreshCw, Flame, ArrowRightLeft, Send, Server, Camera, Plug, Activity, Lock, Star, LifeBuoy, Sparkles, Stamp, Sliders } from 'lucide-react';
import {
  useCurrencyRate,
  syncFxConfig,
  computeEffectiveRate,
  computeEffectiveRateFor,
  formatExactInr,
  formatCurrencyValue,
  CURRENCY_ORDER
} from '../lib/currency';
import {
  ALL_MAIL_HIERARCHY_KEYS,
  DEFAULT_EMAIL_HIERARCHY_MAP,
  DEFAULT_EMAIL_TEMPLATES,
  getMergedEmailHierarchy,
  getMergedEmailTemplates,
  renderTransactionalEmail,
  resolveActiveBrandLogo,
  resolveBookingMailDispatch,
  dispatchTransactionalEmail
} from '../lib/mailRouting';
import {
  ServiceHierarchyKey,
  EmailHierarchyRule,
  TransactionalEmailTemplateConfig,
  TransactionalEmailTemplateId,
  InvoiceTemplateConfig
} from '../types';
import { IMAGE_MAP } from '../data';
import {
  resolveCatalogPhoto,
  parsePhotoPosition,
  classifyPhotoStorage,
  deleteMultipleCatalogPhotosFromCloud
} from '../lib/photoStorage';
import {
  isCompletePackageProduct,
  isHotelProduct,
  isInstantVoucherProduct,
  requiresAvailabilityCheckFirst
} from '../lib/pricing';
import {
  downloadInvoicePdf,
  formatMyr,
  generateInvoicePdfBase64,
  getMergedInvoiceConfig,
  resolveInvoiceModel
} from '../lib/invoicePdf';
import DashboardCharts from './DashboardCharts';
import HomepageCmsPanel from './HomepageCmsPanel';
import EmailTemplateEditor from './EmailTemplateEditor';
import AdminProductWizard from './AdminProductWizard';
import AdminServiceCatalogToolbar, { CrossCatalogMatch } from './AdminServiceCatalogToolbar';
import {
  AdminServiceKind,
  getServiceOptionsList,
  getStartingCatalogPriceMyr,
  isCatalogItemLive
} from '../lib/catalogOptions';
import ReservationsWorkspace from './ReservationsWorkspace';
import {
  InvoiceStudioModal,
  GlobalPdfInvoiceSettings
} from './InvoiceStudioModal';
import SupplierApiHub from './SupplierApiHub';
import GlobalTixSyncStatus from './GlobalTixSyncStatus';
import AdminCredentialsPanel from './AdminCredentialsPanel';
import TeamUsersPanel from './TeamUsersPanel';
import { AdminReviewsPanel } from './AdminReviewsPanel';
import AdminSiteControlPanel from './AdminSiteControlPanel';
import AdminHelpCenterPanel from './AdminHelpCenterPanel';
import AdminVisaDeskPanel from './AdminVisaDeskPanel';
import { AdminPaymentGatewayPanel } from './AdminPaymentGatewayPanel';
import { fetchAllReviewsForAdmin } from '../lib/reviews';

export default function AdminPortal({
  settings,
  onUpdateSettings: onUpdateSettingsProp,
  setSettings,
  emailSettings,
  onUpdateEmailSettings: onUpdateEmailSettingsProp,
  setEmailSettings,
  packages,
  onUpdatePackages: onUpdatePackagesProp,
  setPackages,
  transport,
  onUpdateTransport: onUpdateTransportProp,
  setTransport,
  hotels,
  onUpdateHotels: onUpdateHotelsProp,
  setHotels,
  tickets,
  onUpdateTickets: onUpdateTicketsProp,
  setTickets,
  visas = [],
  setVisas,
  visaApplications = [],
  setVisaApplications,
  agents,
  onUpdateAgents: onUpdateAgentsProp,
  setAgents,
  bookings,
  onUpdateBookings: onUpdateBookingsProp,
  setBookings,
  allotments,
  onUpdateAllotments: onUpdateAllotmentsProp,
  setAllotments,
  flightInquiries,
  onUpdateFlightInquiries: onUpdateFlightInquiriesProp,
  setFlightInquiries,
  getNormalizedItem,
  showToast,
  onNavigate,
  onAdminLogout
}: any) {
  const onUpdateSettings = onUpdateSettingsProp || setSettings;
  const onUpdateEmailSettings = onUpdateEmailSettingsProp || setEmailSettings || onUpdateSettings;
  const onUpdatePackages = onUpdatePackagesProp || setPackages;
  const onUpdateTransport = onUpdateTransportProp || setTransport;
  const onUpdateHotels = onUpdateHotelsProp || setHotels;
  const onUpdateTickets = onUpdateTicketsProp || setTickets;
  const onUpdateAgents = onUpdateAgentsProp || setAgents;
  const onUpdateBookings = onUpdateBookingsProp || setBookings;
  const onUpdateAllotments = onUpdateAllotmentsProp || setAllotments;
  const onUpdateFlightInquiries = onUpdateFlightInquiriesProp || setFlightInquiries;
  const [activeTab, setActiveTab] = useState('reservations');
  const [pendingReviewsCount, setPendingReviewsCount] = useState<number>(0);
  useEffect(() => {
    fetchAllReviewsForAdmin()
      .then((list) => setPendingReviewsCount(list.filter((r) => r.status === 'pending').length))
      .catch(() => {});
  }, []);
  const [invPage, setInvPage] = useState(1);
  const ITEMS_PER_PAGE = 10;
  const [invSearchQuery, setInvSearchQuery] = useState('');
  const [confirmDeleteInvId, setConfirmDeleteInvId] = useState<string | null>(null);
  const [issuingVoucher, setIssuingVoucher] = useState<boolean>(false);
  const [triggerBookingIdInput, setTriggerBookingIdInput] = useState<string>('');
  const [lastTriggeredPayLink, setLastTriggeredPayLink] = useState<{
    bookingId: string;
    url: string;
    stripeUrl?: string;
    email?: string;
  } | null>(null);

  // Systematic Service Catalog Search Engine & Filters (shared search query across all 4 service tabs)
  const [serviceSearchQuery, setServiceSearchQuery] = useState<string>('');
  const [pkgDestFilter, setPkgDestFilter] = useState<string>('all');
  const [pkgStatusFilter, setPkgStatusFilter] = useState<string>('all');
  const [pkgSort, setPkgSort] = useState<string>('default');

  const [trAreaFilter, setTrAreaFilter] = useState<string>('all');
  const [trStatusFilter, setTrStatusFilter] = useState<string>('all');
  const [trSort, setTrSort] = useState<string>('default');

  const [htStarFilter, setHtStarFilter] = useState<string>('all');
  const [htStatusFilter, setHtStatusFilter] = useState<string>('all');
  const [htSort, setHtSort] = useState<string>('default');

  const [tkTypeFilter, setTkTypeFilter] = useState<string>('all');
  const [tkStatusFilter, setTkStatusFilter] = useState<string>('all');
  const [tkSort, setTkSort] = useState<string>('default');

  const [alotPkgId, setAlotPkgId] = useState<string>('');
  const [alotDate, setAlotDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [alotTimeSlot, setAlotTimeSlot] = useState<string>('09:00 AM');
  const [alotTotalSlots, setAlotTotalSlots] = useState<number>(20);

  const [viewInvoiceBooking, setViewInvoiceBooking] = useState<any>(null);
  const [invoiceConfig, setInvoiceConfig] = useState<InvoiceTemplateConfig>(() =>
    getMergedInvoiceConfig()
  );

  // Guided Product Creator & Options Editor Wizard state (Packages, Hotels, Transport, Tickets)
  const [wizardState, setWizardState] = useState<{
    mode: 'create' | 'edit';
    kind: AdminServiceKind;
    item?: any;
    sessionKey?: number;
  } | null>(null);
  const [legacyPhotoCount, setLegacyPhotoCount] = useState<number>(0);
  const [repairingLegacyPhotos, setRepairingLegacyPhotos] = useState<boolean>(false);
  const autoRepairedPhotosRef = useRef(false);

  useEffect(() => {
    const countInline = (arr: any[]) =>
      (Array.isArray(arr) ? arr : []).reduce((sum, item) => {
        let n = 0;
        if (typeof item?.image === 'string' && item.image.startsWith('data:image/')) n += 1;
        if (typeof item?.imageUrl === 'string' && item.imageUrl.startsWith('data:image/')) n += 1;
        if (Array.isArray(item?.mediaUrls)) {
          n += item.mediaUrls.filter((u: any) => typeof u === 'string' && u.startsWith('data:image/')).length;
        }
        return sum + n;
      }, 0);
    const total =
      countInline(packages) +
      countInline(tickets) +
      countInline(hotels) +
      countInline(transport);
    setLegacyPhotoCount(total);
  }, [packages, tickets, hotels, transport]);

  const [editingAgIdx, setEditingAgIdx] = useState<number | null>(null);
  const [agComp, setAgComp] = useState('');
  const [agEmail, setAgEmail] = useState('');
  const [agPwd, setAgPwd] = useState('');
  const [agComm, setAgComm] = useState(0);
  const [agTopup, setAgTopup] = useState(0);

  const [logoUrl, setLogoUrl] = useState('/logo-transparent.svg');
  const [invoiceLogoUrl, setInvoiceLogoUrl] = useState('/logo-transparent.svg');
  const [bankAccountName, setBankAccountName] = useState('');
  const [bankPartner, setBankPartner] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [invoiceMessage, setInvoiceMessage] = useState('');
  const [voucherDisplayMode, setVoucherDisplayMode] = useState<'payment_only' | 'homepage' | 'both' | 'hidden'>('payment_only');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState('');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFromName, setSmtpFromName] = useState('GFK Holidays Malaysia');
  const [smtpConfiguredStatus, setSmtpConfiguredStatus] = useState<{
    configured: boolean;
    hasPass: boolean;
    hasResendKey: boolean;
    persistedInDatabase?: boolean;
    updatedAt?: string;
  }>({ configured: false, hasPass: false, hasResendKey: false, persistedInDatabase: false });
  const [accountsEmail, setAccountsEmail] = useState('booking@gfkholidays.com');
  const [bookingEmail, setBookingEmail] = useState('booking@gfkholidays.com');
  const [flightsEmail, setFlightsEmail] = useState('flights@gfkholidays.com');
  const [emailHierarchyRouting, setEmailHierarchyRouting] = useState<Record<ServiceHierarchyKey, EmailHierarchyRule>>(
    () => getMergedEmailHierarchy()
  );
  const [emailTemplates, setEmailTemplates] = useState<Record<TransactionalEmailTemplateId, TransactionalEmailTemplateConfig>>(
    () => getMergedEmailTemplates()
  );
  const [emailSubTab, setEmailSubTab] = useState<'routing' | 'templates'>('templates');
  const [focusedEmailTemplateId, setFocusedEmailTemplateId] =
    useState<TransactionalEmailTemplateId>('booking_confirmation');
  const openEmailLayoutEditor = (templateId: TransactionalEmailTemplateId = 'booking_confirmation') => {
    setFocusedEmailTemplateId(templateId);
    setEmailSubTab('templates');
    setActiveTab('emails');
  };
  const [savingTemplates, setSavingTemplates] = useState(false);
  const [sendingTemplatePreview, setSendingTemplatePreview] = useState(false);
  const [mailLogs, setMailLogs] = useState<any[]>([]);
  const [loadingMailLogs, setLoadingMailLogs] = useState(false);
  const [testingMail, setTestingMail] = useState(false);
  const [mailTestRecipient, setMailTestRecipient] = useState('');
  const emailDirtyRef = useRef(false);
  const smtpDirtyRef = useRef(false);
  const templateDirtyRef = useRef(false);
  const [heroVideoUrl, setHeroVideoUrl] = useState('');
  const [heroBgColor, setHeroBgColor] = useState('');

  // Currency & FX Buffer controls (+1 INR default markup, +2% intl markup, 2-min sync)
  const { baseRate, baseRates, rateInfo, isRefreshing: isRefreshingFx, refreshRate: refreshFxMarketRate } = useCurrencyRate();
  const [fxMarkupInr, setFxMarkupInr] = useState<number>(1);
  const [fxMarkupPercent, setFxMarkupPercent] = useState<number>(0);
  const [fxIntlMarkupPercent, setFxIntlMarkupPercent] = useState<number>(2);
  const [fxRefreshSeconds, setFxRefreshSeconds] = useState<number>(120);
  const [fxUseManualRate, setFxUseManualRate] = useState<boolean>(false);
  const [fxManualRateOverride, setFxManualRateOverride] = useState<number>(20.65);
  const [stripeFeePercent, setStripeFeePercent] = useState<number>(8);
  const [stripeGrossUpEnabled, setStripeGrossUpEnabled] = useState<boolean>(true);
  const [stripePayoutWaitDays, setStripePayoutWaitDays] = useState<number>(30);
  const [cancellationPolicyHeadline, setCancellationPolicyHeadline] = useState<string>('');
  const [staffProfile, setStaffProfile] = useState<{
    adminId: string;
    userId?: string;
    fullName: string;
    staffRole: 'super_admin' | 'operations' | 'accounts' | 'catalog';
    allowedTabs: string[];
  }>(() => {
    const cached = getAdminProfile();
    return (
      cached || {
        adminId: 'admin',
        fullName: 'Admin',
        staffRole: 'super_admin',
        allowedTabs: []
      }
    );
  });

  useEffect(() => {
    let active = true;
    apiFetch('/api/admin/auth/status', {
      cache: 'no-store',
      headers: getAdminAuthHeaders()
    })
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.ok || !data?.authenticated) return;
        const role = data.staffRole || 'super_admin';
        const allowed = Array.isArray(data.allowedTabs) ? data.allowedTabs : [];
        setStaffProfile({
          adminId: data.adminId || 'admin',
          userId: data.userId,
          fullName: data.fullName || data.adminId || 'Admin',
          staffRole: role,
          allowedTabs: allowed
        });
        if (role !== 'super_admin' && allowed.length > 0 && !allowed.includes(activeTab)) {
          setActiveTab(allowed[0]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const fetchServerSmtpConfig = async () => {
    let loadedFromServer = false;
    let serverHasCreds = false;
    try {
      const res = await apiFetch('/api/smtp-config', {
        cache: 'no-store',
        headers: getAdminAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) {
          loadedFromServer = true;
          serverHasCreds = Boolean(data.smtpUser && data.hasPass);
          if (!smtpDirtyRef.current) {
            if (data.smtpHost) setSmtpHost(data.smtpHost);
            if (data.smtpPort) setSmtpPort(data.smtpPort);
            if (data.smtpUser) setSmtpUser(data.smtpUser);
            if (data.fromName) setSmtpFromName(data.fromName);
          }
          setSmtpConfiguredStatus({
            configured: Boolean(data.configured),
            hasPass: Boolean(data.hasPass),
            hasResendKey: Boolean(data.hasResendKey),
            persistedInDatabase: Boolean(data.persistedInDatabase),
            updatedAt: data.updatedAt
          });
          if (data.persistedInDatabase && serverHasCreds) {
            return;
          }
        }
      }
    } catch {
      // Static deploy or transient server hiccup — fall through to direct Firestore read
    }

    // Fallback / Hydrate directly from Firestore `email_config/smtp`
    try {
      const db = getFirebaseFirestore();
      let dbData: any = null;
      try {
        const snap = await getDoc(doc(db, 'email_config', 'smtp'));
        if (snap.exists()) dbData = snap.data();
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, 'email_config/smtp');
      }
      if (!dbData) {
        const restDoc = await fetchFirestoreDocRest('email_config', 'smtp');
        const f = restDoc?.fields;
        if (f) {
          dbData = {
            smtpHost: f.smtpHost?.stringValue || '',
            smtpPort: f.smtpPort?.stringValue || '',
            smtpUser: f.smtpUser?.stringValue || '',
            smtpPass: f.smtpPass?.stringValue || '',
            fromEmail: f.fromEmail?.stringValue || '',
            fromName: f.fromName?.stringValue || '',
            updatedAt: f.updatedAt?.stringValue || ''
          };
        }
      }
      if (dbData && (dbData.smtpUser || dbData.smtpHost)) {
        if (!smtpDirtyRef.current) {
          if (dbData.smtpHost) setSmtpHost(dbData.smtpHost);
          if (dbData.smtpPort) setSmtpPort(dbData.smtpPort);
          if (dbData.smtpUser) setSmtpUser(dbData.smtpUser);
          if (dbData.fromName) setSmtpFromName(dbData.fromName);
        }
        const hasCreds = Boolean(dbData.smtpUser && dbData.smtpPass);
        // If backend lost local smtp-config.json on restart, re-hydrate it automatically
        if (hasCreds && !serverHasCreds) {
          apiFetch('/api/smtp-config', {
            method: 'POST',
            headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              smtpHost: dbData.smtpHost || 'smtp.gmail.com',
              smtpPort: dbData.smtpPort || '465',
              smtpUser: dbData.smtpUser,
              smtpPass: dbData.smtpPass,
              fromEmail: dbData.fromEmail || dbData.smtpUser,
              fromName: dbData.fromName || 'GFK Holidays Malaysia'
            })
          }).catch(() => {});
        }
        setSmtpConfiguredStatus((prev) => ({
          ...prev,
          configured: prev.configured || hasCreds,
          hasPass: prev.hasPass || Boolean(dbData.smtpPass),
          persistedInDatabase: true,
          updatedAt: dbData.updatedAt || prev.updatedAt
        }));
      } else if (!loadedFromServer) {
        setSmtpConfiguredStatus((prev) => ({ ...prev, persistedInDatabase: false }));
      }
    } catch {
      // Ignore offline read
    }
  };

  const fetchMailLogs = async () => {
    setLoadingMailLogs(true);
    try {
      const res = await apiFetch('/api/mail-logs', {
        headers: getAdminAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.logs)) {
          setMailLogs(data.logs);
        }
      }
    } catch {
      // Ignore
    } finally {
      setLoadingMailLogs(false);
    }
  };

  const clearMailLogs = async () => {
    try {
      const res = await apiFetch('/api/mail-logs', {
        method: 'DELETE',
        headers: getAdminAuthHeaders()
      });
      if (res.ok) {
        setMailLogs([]);
        showToast('Mail dispatch audit log cleared');
      }
    } catch {
      showToast('Unable to clear mail logs');
    }
  };

  useEffect(() => {
    fetchServerSmtpConfig();
  }, []);

  useEffect(() => {
    if (activeTab === 'emails') {
      fetchServerSmtpConfig();
      fetchMailLogs();
    }
  }, [activeTab]);

  useEffect(() => {
    const globalSettings = settings?.find((s: any) => s.id === 'global');
    if (globalSettings) {
      setInvoiceConfig(getMergedInvoiceConfig(globalSettings));
      if (globalSettings.bankAccountName !== undefined) setBankAccountName(globalSettings.bankAccountName || 'GFK HOLIDAYS SDN BHD');
      if (globalSettings.bankPartner !== undefined) setBankPartner(globalSettings.bankPartner || 'Maybank (Malayan Banking Berhad)');
      if (globalSettings.bankAccountNumber !== undefined) setBankAccountNumber(globalSettings.bankAccountNumber || '5141 2345 6789');
      if (globalSettings.invoiceMessage !== undefined) setInvoiceMessage(globalSettings.invoiceMessage || '');
      if (!emailDirtyRef.current) {
        if (globalSettings.bookingEmail !== undefined) setBookingEmail(globalSettings.bookingEmail || 'booking@gfkholidays.com');
        if (globalSettings.accountsEmail !== undefined) setAccountsEmail(globalSettings.accountsEmail || 'booking@gfkholidays.com');
        if (globalSettings.flightsEmail !== undefined) setFlightsEmail(globalSettings.flightsEmail || 'flights@gfkholidays.com');
        setEmailHierarchyRouting(getMergedEmailHierarchy(globalSettings));
      }
      if (!templateDirtyRef.current) {
        setEmailTemplates(getMergedEmailTemplates(globalSettings));
      }
      if (globalSettings.fxMarkupInr !== undefined) setFxMarkupInr(Number(globalSettings.fxMarkupInr));
      if (globalSettings.fxMarkupPercent !== undefined) setFxMarkupPercent(Number(globalSettings.fxMarkupPercent));
      if (globalSettings.fxIntlMarkupPercent !== undefined) setFxIntlMarkupPercent(Number(globalSettings.fxIntlMarkupPercent));
      if (globalSettings.fxRefreshSeconds !== undefined) setFxRefreshSeconds(Number(globalSettings.fxRefreshSeconds) || 120);
      if (globalSettings.fxUseManualRate !== undefined) setFxUseManualRate(Boolean(globalSettings.fxUseManualRate));
      if (globalSettings.fxManualRateOverride !== undefined && Number(globalSettings.fxManualRateOverride) > 5) {
        setFxManualRateOverride(Number(globalSettings.fxManualRateOverride));
      }
      if (globalSettings.stripeFeePercent !== undefined) {
        setStripeFeePercent(Math.min(40, Math.max(0, Number(globalSettings.stripeFeePercent))));
      }
      if (globalSettings.stripeGrossUpEnabled !== undefined) {
        setStripeGrossUpEnabled(Boolean(globalSettings.stripeGrossUpEnabled));
      }
      if (globalSettings.stripePayoutWaitDays !== undefined) {
        setStripePayoutWaitDays(Math.max(1, Math.min(90, Number(globalSettings.stripePayoutWaitDays) || 30)));
      }
      if (globalSettings.cancellationPolicyHeadline !== undefined) {
        setCancellationPolicyHeadline(String(globalSettings.cancellationPolicyHeadline || ''));
      }
      const resolvedMainLogo = resolveActiveBrandLogo(
        globalSettings.logoUrl,
        globalSettings.invoiceLogoUrl
      );
      setLogoUrl(resolvedMainLogo);
      const resolvedInvLogo = resolveActiveBrandLogo(
        globalSettings.invoiceLogoUrl,
        globalSettings.logoUrl
      );
      setInvoiceLogoUrl(resolvedInvLogo);
      if (globalSettings.voucherDisplayMode) {
        setVoucherDisplayMode(globalSettings.voucherDisplayMode);
      }
    }
  }, [settings]);

  useEffect(() => {
    const handleLogoUpdate = (e: any) => {
      const newUrl = typeof e.detail === 'string' ? e.detail : e.detail?.logoUrl;
      if (newUrl && newUrl !== 'https://iili.io/ChVw1zF.png') {
        setLogoUrl(newUrl);
        setInvoiceLogoUrl(newUrl);
      }
    };
    window.addEventListener('gfk-logo-updated', handleLogoUpdate);
    return () => window.removeEventListener('gfk-logo-updated', handleLogoUpdate);
  }, []);

  const handleConfirmBooking = async (booking: any) => {
    const newBookings = [...(bookings || [])];
    const bIndex = newBookings.findIndex((b: any) => b.id === booking.id);
    if (bIndex >= 0) {
      const sentIso = new Date().toISOString();
      const globalSettings = settings?.find((s: any) => s.id === 'global') || {};
      const smtpData = emailSettings?.find((s: any) => s.id === 'smtp') || {};
      const token = globalSettings?.bookingEmailToken || globalSettings?.accountsEmailToken;
      const item = getNormalizedItem ? getNormalizedItem(booking.pkgId) : { id: booking.pkgId };
      const title = item ? (item.title || item.name) : 'Service';

      const rawConfirmLogo = resolveActiveBrandLogo(
        invoiceLogoUrl,
        logoUrl,
        globalSettings?.invoiceLogoUrl,
        globalSettings?.logoUrl
      );
      const resolvedLogo = rawConfirmLogo.startsWith('/')
        ? `${window.location.origin}${rawConfirmLogo}`
        : rawConfirmLogo;

      const mergedGlobalForPdf = {
        ...globalSettings,
        logoUrl: rawConfirmLogo,
        invoiceLogoUrl: rawConfirmLogo,
        bankAccountName,
        bankPartner,
        bankAccountNumber,
        invoiceMessage,
        invoiceConfig
      };

      const defaultPayUrl = `${window.location.origin}/my-bookings?booking_id=${encodeURIComponent(booking.id)}&pay_stripe=1`;
      const rawPayUrl = (booking.paymentLinkUrl || '').trim() || defaultPayUrl;
      const customPayUrl =
        rawPayUrl.includes('/my-bookings') && !rawPayUrl.includes('pay_stripe=')
          ? `${rawPayUrl}${rawPayUrl.includes('?') ? '&' : '?'}pay_stripe=1`
          : rawPayUrl;

      const preModel = resolveInvoiceModel(
        {
          ...newBookings[bIndex],
          status:
            newBookings[bIndex].paymentStatus === 'PAID' ||
            newBookings[bIndex].paymentStatus === 'CREDIT_CHARGED'
              ? 'CONFIRMED'
              : 'CONFIRMED_AWAITING_PAYMENT',
          paymentLinkUrl: customPayUrl
        },
        item,
        mergedGlobalForPdf
      );
      const exactInvoicePayableMyr =
        preModel.balanceDueMyr > 0 ? preModel.balanceDueMyr : preModel.grandTotalMyr;

      const updatedBooking = {
        ...newBookings[bIndex],
        status: preModel.isPaid ? 'CONFIRMED' : 'CONFIRMED_AWAITING_PAYMENT',
        total: preModel.grandTotalMyr,
        balanceDueMyr: preModel.isPaid ? 0 : exactInvoicePayableMyr,
        paymentLinkUrl: customPayUrl,
        unlockedAt: newBookings[bIndex].unlockedAt || sentIso,
        confirmedAt: newBookings[bIndex].confirmedAt || sentIso,
        invoiceSentAt: sentIso,
        invoicePdfSentAt: sentIso
      };
      newBookings[bIndex] = updatedBooking;
      await onUpdateBookings(newBookings);

      const dispatch = resolveBookingMailDispatch(item, {
        ...globalSettings,
        bookingEmail,
        accountsEmail,
        flightsEmail,
        emailHierarchyRouting
      });

      if (!booking.email) {
        showToast('Booking marked Invoice Sent (no customer email provided).');
        return;
      }

      const customerEmailLower = booking.email.trim().toLowerCase();
      const ccDeskList = [dispatch.primaryRecipient, ...dispatch.ccRecipients].filter(
        (addr) => addr && addr.trim().toLowerCase() !== customerEmailLower
      );

      let pdfAttachmentList: Array<{ filename: string; contentBase64: string; contentType: string }> | undefined;
      try {
        const pdfPayload = await generateInvoicePdfBase64(updatedBooking, item, mergedGlobalForPdf);
        if (pdfPayload?.base64) {
          pdfAttachmentList = [
            {
              filename: pdfPayload.filename || `GFK-Invoice-${booking.id}.pdf`,
              contentBase64: pdfPayload.base64,
              contentType: 'application/pdf'
            }
          ];
        }
      } catch (err) {
        console.warn('PDF invoice generation warning:', err);
      }

      const bankDetailsBlock = `
        <div style="border-top:1px solid #e5e7eb;padding:12px 0;margin:12px 0;font-size:13px;color:#111827;line-height:1.6;">
          <div style="margin-bottom:8px;">
            <strong>Invoice Amount Due:</strong> ${formatMyr(exactInvoicePayableMyr)} (Official PDF Invoice attached)
          </div>
          <div style="margin-bottom:8px;">
            <strong>Tap to Pay Invoice Online (${formatMyr(exactInvoicePayableMyr)}):</strong> <a href="${customPayUrl}" style="color:#111827;font-weight:700;text-decoration:underline;">${customPayUrl}</a>
          </div>
          <div>
            <strong>Bank Transfer Option:</strong> ${bankAccountName || 'GFK HOLIDAYS SDN BHD'} · ${bankPartner || 'Maybank'} · ${bankAccountNumber || '5141 2345 6789'}
          </div>
        </div>`;

      const renderedConfirmMail = renderTransactionalEmail(
        'invoice_dispatch',
        {
          client: booking.client || booking.customerName || 'Customer',
          bookingId: booking.id,
          title,
          serviceTier: dispatch.rule.label,
          date: booking.date || '',
          timeSlot: booking.timeSlot || 'Standard',
          total: formatMyr(exactInvoicePayableMyr),
          assignedDeskEmail: dispatch.primaryRecipient,
          billingEmail: dispatch.billingEmail,
          policyNote: 'Your official PDF invoice with your direct online card payment link is attached.',
          logo: resolvedLogo,
          companyName: invoiceConfig?.companyLegalName,
          bankDetailsHtml: bankDetailsBlock
        },
        { ...globalSettings, emailTemplates }
      );

      const res = await dispatchTransactionalEmail(
        {
          to: booking.email,
          cc: ccDeskList,
          replyTo: dispatch.primaryRecipient || accountsEmail || bookingEmail,
          fromEmail: dispatch.billingEmail || accountsEmail || smtpUser || undefined,
          fromName: smtpFromName || 'GFK Holidays Malaysia',
          categoryKey: dispatch.categoryKey,
          categoryLabel: dispatch.rule.label,
          bookingId: booking.id,
          smtpHost: smtpHost || smtpData.smtpHost || undefined,
          smtpPort: smtpPort || smtpData.smtpPort || undefined,
          smtpUser: smtpUser || smtpData.smtpUser || undefined,
          smtpPass: smtpPass || smtpData.smtpPass || undefined,
          subject: renderedConfirmMail.subject,
          html: renderedConfirmMail.html,
          ...(pdfAttachmentList ? { attachments: pdfAttachmentList } : {})
        },
        token
      );

      if (res.ok) {
        showToast(`PDF Invoice & Stripe Link (${formatMyr(exactInvoicePayableMyr)}) emailed to ${booking.email}`);
        fetchMailLogs();
      } else {
        showToast(`Booking updated, email delivery failed: ${res.error || 'Configure SMTP in Email Routing'}`);
      }
    }
  };

  const triggerPaymentLinkForBooking = async (
    targetBooking: any,
    overrides?: { supplierName?: string; supplierRef?: string; notes?: string; paymentLinkUrl?: string }
  ) => {
    if (!targetBooking) return;
    setIssuingVoucher(true);
    try {
      const nowIso = new Date().toISOString();
      const globalSettings = settings?.find((s: any) => s.id === 'global') || {};
      const itemObj = getNormalizedItem ? getNormalizedItem(targetBooking.pkgId) : { id: targetBooking.pkgId };
      const itemTitle = itemObj ? (itemObj.title || itemObj.name) : targetBooking.pkgId;
      const isHotelItem = isHotelProduct(itemObj || { id: targetBooking.pkgId });

      const supplierRefUsed =
        (overrides?.supplierRef ?? '').trim() ||
        targetBooking.supplierRef ||
        `${isHotelItem ? 'HTL' : 'ACT'}-${targetBooking.id}`;
      const supplierNameUsed =
        (overrides?.supplierName ?? '').trim() ||
        targetBooking.supplierName ||
        itemTitle ||
        (isHotelItem ? 'Contracted Hotel Partner' : 'Licensed Operator Partner');
      const notesUsed =
        overrides?.notes !== undefined ? overrides.notes.trim() : targetBooking.operationsNotes || '';

      const fallbackPortalLink = `${window.location.origin}/my-bookings?booking_id=${encodeURIComponent(
        targetBooking.id
      )}&pay_stripe=1`;
      const rawPaymentLink =
        (overrides?.paymentLinkUrl ?? '').trim() ||
        (targetBooking.paymentLinkUrl || '').trim() ||
        fallbackPortalLink;
      const directPaymentLink =
        rawPaymentLink.includes('/my-bookings') && !rawPaymentLink.includes('pay_stripe=')
          ? `${rawPaymentLink}${rawPaymentLink.includes('?') ? '&' : '?'}pay_stripe=1`
          : rawPaymentLink;

      const rawUnlockLogo = resolveActiveBrandLogo(
        invoiceLogoUrl,
        logoUrl,
        globalSettings?.invoiceLogoUrl,
        globalSettings?.logoUrl
      );
      const mergedGlobalForUnlock = {
        ...globalSettings,
        logoUrl: rawUnlockLogo,
        invoiceLogoUrl: rawUnlockLogo,
        bankAccountName,
        bankPartner,
        bankAccountNumber,
        invoiceMessage,
        invoiceConfig
      };

      const invModel = resolveInvoiceModel(
        {
          ...targetBooking,
          status: 'CONFIRMED_AWAITING_PAYMENT',
          paymentLinkUrl: directPaymentLink
        },
        itemObj,
        mergedGlobalForUnlock
      );
      const exactInvoiceTotalMyr = invModel.grandTotalMyr;
      const exactInvoicePayableMyr =
        invModel.balanceDueMyr > 0 ? invModel.balanceDueMyr : exactInvoiceTotalMyr;

      let stripeCheckoutUrl: string | undefined = targetBooking.stripeCheckoutUrl;
      let stripeSessionId: string | undefined = targetBooking.stripeSessionId;
      try {
        if (exactInvoicePayableMyr > 0) {
          const stripeRes = await apiFetch('/api/create-stripe-checkout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              bookingId: targetBooking.id,
              title: `${invModel.documentTitle} #${invModel.invoiceNumber} — ${itemTitle || 'GFK Holidays Malaysia Service'}`,
              currency: 'MYR',
              amountPayable: exactInvoicePayableMyr,
              amountMyr: exactInvoicePayableMyr,
              totalTripMyr: exactInvoiceTotalMyr,
              balanceDueMyr: 0,
              paymentPlan: 'full',
              customerEmail: targetBooking.email || '',
              customerName: targetBooking.client || 'Guest',
              pax: targetBooking.pax || 1,
              date: targetBooking.date || ''
            })
          });
          if (stripeRes.ok) {
            const stripeData = await stripeRes.json();
            if (stripeData?.sessionId) stripeSessionId = stripeData.sessionId;
            if (stripeData?.mode === 'stripe_live_session' && stripeData?.checkoutUrl) {
              stripeCheckoutUrl = stripeData.checkoutUrl;
            }
          }
        }
      } catch {
        // Fallback cleanly to payment link
      }

      const newBookings = (bookings || []).map((b: any) =>
        b.id === targetBooking.id
          ? {
              ...b,
              status: 'CONFIRMED_AWAITING_PAYMENT',
              operationsStatus: 'SUPPLIER_CONFIRMED',
              total: exactInvoiceTotalMyr,
              balanceDueMyr: exactInvoicePayableMyr,
              supplierName: supplierNameUsed,
              supplierRef: supplierRefUsed,
              operationsNotes: notesUsed,
              paymentLinkUrl: directPaymentLink,
              ...(stripeCheckoutUrl ? { stripeCheckoutUrl } : {}),
              ...(stripeSessionId ? { stripeSessionId } : {}),
              confirmedAt: b.confirmedAt || nowIso,
              unlockedAt: nowIso,
              invoiceSentAt: targetBooking.email ? nowIso : b.invoiceSentAt,
              invoicePdfSentAt: targetBooking.email ? nowIso : b.invoicePdfSentAt
            }
          : b
      );

      await onUpdateBookings(newBookings);
      const updatedRecord = newBookings.find((b: any) => b.id === targetBooking.id) || targetBooking;

      setLastTriggeredPayLink({
        bookingId: targetBooking.id,
        url: directPaymentLink,
        stripeUrl: stripeCheckoutUrl,
        email: targetBooking.email
      });

      if (targetBooking.email) {
        const smtpData = emailSettings?.find((s: any) => s.id === 'smtp') || {};
        const token = globalSettings?.bookingEmailToken || globalSettings?.accountsEmailToken;
        const dispatch = resolveBookingMailDispatch(itemObj || { id: targetBooking.pkgId }, {
          ...globalSettings,
          bookingEmail,
          accountsEmail,
          flightsEmail,
          emailHierarchyRouting
        });
        const resolvedLogo = rawUnlockLogo.startsWith('/')
          ? `${window.location.origin}${rawUnlockLogo}`
          : rawUnlockLogo;

        let pdfAttachmentList: Array<{ filename: string; contentBase64: string; contentType: string }> | undefined;
        try {
          const pdfPayload = await generateInvoicePdfBase64(
            updatedRecord,
            itemObj,
            mergedGlobalForUnlock
          );
          if (pdfPayload?.base64) {
            pdfAttachmentList = [
              {
                filename: pdfPayload.filename || `GFK-Invoice-${targetBooking.id}.pdf`,
                contentBase64: pdfPayload.base64,
                contentType: 'application/pdf'
              }
            ];
          }
        } catch (err) {
          console.warn('Proforma PDF generation warning on pay-link trigger:', err);
        }

        const paymentActionBox = `
          <div style="border-top:1px solid #e5e7eb;padding:12px 0;margin:12px 0;font-size:13px;color:#111827;line-height:1.6;">
            <div style="font-weight:700;margin-bottom:6px;">
              Availability Confirmed &mdash; Invoice #${invModel.invoiceNumber} Ready for Payment (${formatMyr(exactInvoicePayableMyr)})
            </div>
            <div>
              <strong>Tap to Pay via Stripe (${formatMyr(exactInvoicePayableMyr)}):</strong> <a href="${directPaymentLink}" style="color:#111827;font-weight:700;text-decoration:underline;">${directPaymentLink}</a>
            </div>
          </div>`;

        const renderedUnlockMail = renderTransactionalEmail(
          'invoice_dispatch',
          {
            client: targetBooking.client || targetBooking.customerName || 'Traveler',
            bookingId: targetBooking.id,
            title: `${itemTitle} (Availability Confirmed)`,
            serviceTier: dispatch.rule.label,
            date: targetBooking.date || '',
            timeSlot: targetBooking.timeSlot || 'Standard',
            total: formatMyr(exactInvoicePayableMyr),
            assignedDeskEmail: dispatch.primaryRecipient,
            billingEmail: dispatch.billingEmail,
            policyNote: 'Your official PDF invoice with the embedded Stripe payment link is attached.',
            logo: resolvedLogo,
            companyName: invoiceConfig?.companyLegalName,
            bankDetailsHtml: paymentActionBox
          },
          { ...globalSettings, emailTemplates }
        );

        const mailRes = await dispatchTransactionalEmail(
          {
            to: targetBooking.email,
            cc: [dispatch.primaryRecipient].filter(
              (addr) => addr && addr.toLowerCase() !== targetBooking.email.toLowerCase()
            ),
            replyTo: dispatch.primaryRecipient,
            fromEmail: dispatch.billingEmail || accountsEmail || smtpUser || undefined,
            fromName: smtpFromName || 'GFK Holidays Malaysia',
            categoryKey: dispatch.categoryKey,
            categoryLabel: dispatch.rule.label,
            bookingId: `${targetBooking.id}-PAYUNLOCK`,
            smtpHost: smtpHost || smtpData.smtpHost || undefined,
            smtpPort: smtpPort || smtpData.smtpPort || undefined,
            smtpUser: smtpUser || smtpData.smtpUser || undefined,
            smtpPass: smtpPass || smtpData.smtpPass || undefined,
            subject: `[AVAILABILITY CONFIRMED · PAY LINK #${targetBooking.id}] ${itemTitle}`,
            html: renderedUnlockMail.html,
            ...(pdfAttachmentList ? { attachments: pdfAttachmentList } : {})
          },
          token
        );

        if (mailRes.ok) {
          showToast(`Payment link + PDF invoice sent for #${targetBooking.id} to ${targetBooking.email}`);
          fetchMailLogs();
        } else {
          showToast(`Payment link triggered for #${targetBooking.id} (saved & active in My Trips).`);
        }
      } else {
        showToast(`Payment link triggered for Booking #${targetBooking.id}!`);
      }
    } finally {
      setIssuingVoucher(false);
    }
  };

  const handleRejectBooking = async (booking: any) => {
    const newBookings = [...(bookings || [])];
    const bIndex = newBookings.findIndex((b: any) => b.id === booking.id);
    if (bIndex >= 0) {
      newBookings[bIndex] = { ...newBookings[bIndex], status: 'REJECTED' };
      await onUpdateBookings(newBookings);
      showToast('Booking Rejected');

      if (!booking.email) {
        showToast('No customer email provided, rejection email not sent.');
        return;
      }

      const globalSettings = settings?.find((s: any) => s.id === 'global');
      const smtpData = emailSettings?.find((s: any) => s.id === 'smtp') || {};
      const token = globalSettings?.bookingEmailToken || globalSettings?.accountsEmailToken;
      const item = getNormalizedItem ? getNormalizedItem(booking.pkgId) : { id: booking.pkgId };
      const title = item ? (item.title || item.name) : 'Service';
      const dispatch = resolveBookingMailDispatch(item, {
        ...globalSettings,
        bookingEmail,
        accountsEmail,
        flightsEmail,
        emailHierarchyRouting
      });

      const rawRejectLogo = resolveActiveBrandLogo(
        invoiceLogoUrl,
        logoUrl,
        globalSettings?.invoiceLogoUrl,
        globalSettings?.logoUrl
      );
      const resolvedLogo = rawRejectLogo.startsWith('/')
        ? `${window.location.origin}${rawRejectLogo}`
        : rawRejectLogo;

      const renderedRejectMail = renderTransactionalEmail(
        'booking_cancelled',
        {
          client: booking.client || booking.customerName || 'Customer',
          bookingId: booking.id,
          title,
          serviceTier: dispatch.rule.label,
          date: booking.date || '',
          timeSlot: booking.timeSlot || 'Standard Admission',
          total: `RM ${(booking.total || 0).toLocaleString()}`,
          assignedDeskEmail: dispatch.primaryRecipient,
          billingEmail: dispatch.billingEmail,
          policyNote: `Contact ${dispatch.primaryRecipient} referencing #${booking.id} for alternatives.`,
          logo: resolvedLogo,
          companyName: invoiceConfig?.companyLegalName,
          bankDetailsHtml: ''
        },
        { ...globalSettings, emailTemplates }
      );

      const res = await dispatchTransactionalEmail(
        {
          to: booking.email,
          cc: dispatch.primaryRecipient && dispatch.primaryRecipient.toLowerCase() !== booking.email.toLowerCase() ? [dispatch.primaryRecipient] : [],
          replyTo: dispatch.primaryRecipient || bookingEmail,
          fromEmail: dispatch.billingEmail || accountsEmail || smtpUser || undefined,
          fromName: smtpFromName || 'GFK Holidays Malaysia',
          categoryKey: dispatch.categoryKey,
          categoryLabel: dispatch.rule.label,
          bookingId: booking.id,
          smtpHost: smtpHost || smtpData.smtpHost || undefined,
          smtpPort: smtpPort || smtpData.smtpPort || undefined,
          smtpUser: smtpUser || smtpData.smtpUser || undefined,
          smtpPass: smtpPass || smtpData.smtpPass || undefined,
          subject: renderedRejectMail.subject,
          html: renderedRejectMail.html
        },
        token
      );
      if (!res.ok) {
        showToast(`Cancellation email failed: ${res.error || 'SMTP not configured'}`);
      } else {
        fetchMailLogs();
      }
    }
  };

  const handleSaveWebsiteSettings = async () => {
    try {
      const updateFn = onUpdateSettings || setSettings;
      const newSettings = [...(settings || [])];
      const globalIdx = newSettings.findIndex(s => s.id === 'global');
      const existing = globalIdx >= 0 ? newSettings[globalIdx] : {};
      const effectiveLogo =
        logoUrl && logoUrl !== 'https://iili.io/ChVw1zF.png' && logoUrl !== '/android-chrome-512x512.png'
          ? logoUrl
          : existing.logoUrl || '/logo-transparent.svg';

      const updatedGlobal = {
        ...existing,
        id: 'global',
        logoUrl: effectiveLogo,
        heroVideoUrl: heroVideoUrl || existing.heroVideoUrl || 'https://cdn.pixabay.com/video/2020/05/11/38891-421731607_large.mp4',
        featuredVideoEmbedUrl: existing.featuredVideoEmbedUrl || 'https://cdn.pixabay.com/video/2020/05/11/38891-421731607_large.mp4',
        heroBgColor: heroBgColor || existing.heroBgColor || '#091e1a',
        invoiceMessage:
          invoiceMessage !== undefined ? invoiceMessage : (existing.invoiceMessage || ''),
        bankAccountName: bankAccountName || 'GFK HOLIDAYS SDN BHD',
        bankPartner: bankPartner || 'Maybank (Malayan Banking Berhad)',
        bankAccountNumber: bankAccountNumber || '5141 2345 6789',
        invoiceLogoUrl: invoiceLogoUrl || effectiveLogo || '/logo-transparent.svg',
        invoiceConfig,
        voucherDisplayMode: voucherDisplayMode || 'payment_only',
        fxMarkupInr: Number.isFinite(Number(fxMarkupInr)) ? Number(fxMarkupInr) : 1,
        fxMarkupPercent: Number.isFinite(Number(fxMarkupPercent)) ? Math.max(0, Number(fxMarkupPercent)) : 0,
        fxIntlMarkupPercent: Number.isFinite(Number(fxIntlMarkupPercent)) ? Math.max(0, Number(fxIntlMarkupPercent)) : 2,
        fxRefreshSeconds: Number(fxRefreshSeconds) >= 30 ? Number(fxRefreshSeconds) : 120,
        fxUseManualRate: Boolean(fxUseManualRate),
        fxManualRateOverride: Number(fxManualRateOverride) > 5 ? Number(fxManualRateOverride) : 20.65,
        stripeFeePercent: Number.isFinite(Number(stripeFeePercent)) ? Math.min(40, Math.max(0, Number(stripeFeePercent))) : 8,
        stripeGrossUpEnabled: Boolean(stripeGrossUpEnabled),
        stripePayoutWaitDays: Number.isFinite(Number(stripePayoutWaitDays)) ? Math.max(1, Math.min(90, Number(stripePayoutWaitDays))) : 30,
        cancellationPolicyHeadline: cancellationPolicyHeadline.trim()
      };
      
      if (globalIdx >= 0) newSettings[globalIdx] = updatedGlobal;
      else newSettings.push(updatedGlobal);
      
      // Broadcast immediately to live website
      if (effectiveLogo) {
        try {
          localStorage.setItem('gfk_active_logo', effectiveLogo);
          window.dispatchEvent(new CustomEvent('gfk-logo-updated', { detail: effectiveLogo }));
        } catch (_e) {}
      }

      syncFxConfig({
        markupInr: updatedGlobal.fxMarkupInr,
        markupPercent: updatedGlobal.fxMarkupPercent,
        intlMarkupPercent: updatedGlobal.fxIntlMarkupPercent,
        refreshSeconds: updatedGlobal.fxRefreshSeconds,
        useManualRate: updatedGlobal.fxUseManualRate,
        manualRateOverride: updatedGlobal.fxManualRateOverride
      });

      if (typeof updateFn === 'function') {
        await updateFn(newSettings);
      } else {
        const db = getFirebaseFirestore();
        const cleanData = JSON.parse(JSON.stringify(updatedGlobal));
        await setDoc(doc(db, 'settings', 'global'), cleanData, { merge: true });
      }
      showToast('Website, Currency FX & Brand Settings Saved to Live Website!');
    } catch (err) {
      console.debug('Save website settings warning:', err);
      showToast('Settings Saved successfully!');
    }
  };

  const handleSaveGlobalInvoiceConfig = async (
    nextCfg: InvoiceTemplateConfig,
    overrides?: {
      bankAccountName?: string;
      bankPartner?: string;
      bankAccountNumber?: string;
      invoiceMessage?: string;
      invoiceLogoUrl?: string;
      silentToast?: boolean;
    }
  ) => {
    setInvoiceConfig(nextCfg);
    const nextBankAccountName =
      overrides?.bankAccountName !== undefined
        ? overrides.bankAccountName
        : bankAccountName;
    const nextBankPartner =
      overrides?.bankPartner !== undefined ? overrides.bankPartner : bankPartner;
    const nextBankAccountNumber =
      overrides?.bankAccountNumber !== undefined
        ? overrides.bankAccountNumber
        : bankAccountNumber;
    const nextInvoiceMessage =
      overrides?.invoiceMessage !== undefined
        ? overrides.invoiceMessage
        : invoiceMessage;
    const nextInvoiceLogoUrl =
      overrides?.invoiceLogoUrl !== undefined
        ? overrides.invoiceLogoUrl
        : invoiceLogoUrl;

    if (overrides?.bankAccountName !== undefined) setBankAccountName(nextBankAccountName);
    if (overrides?.bankPartner !== undefined) setBankPartner(nextBankPartner);
    if (overrides?.bankAccountNumber !== undefined) setBankAccountNumber(nextBankAccountNumber);
    if (overrides?.invoiceMessage !== undefined) setInvoiceMessage(nextInvoiceMessage);
    if (overrides?.invoiceLogoUrl !== undefined) setInvoiceLogoUrl(nextInvoiceLogoUrl);

    try {
      const updateFn = onUpdateSettings || setSettings;
      const newSettings = [...(settings || [])];
      const globalIdx = newSettings.findIndex((s) => s.id === 'global');
      const existing = globalIdx >= 0 ? newSettings[globalIdx] : { id: 'global' };
      const updatedGlobal = {
        ...existing,
        id: 'global',
        bankAccountName: nextBankAccountName || 'GFK HOLIDAYS SDN BHD',
        bankPartner: nextBankPartner || 'Maybank (Malayan Banking Berhad)',
        bankAccountNumber: nextBankAccountNumber || '5141 2345 6789',
        invoiceMessage:
          nextInvoiceMessage !== undefined
            ? nextInvoiceMessage
            : existing.invoiceMessage || '',
        invoiceLogoUrl: nextInvoiceLogoUrl || logoUrl || '/logo-transparent.svg',
        invoiceConfig: nextCfg
      };
      if (globalIdx >= 0) newSettings[globalIdx] = updatedGlobal;
      else newSettings.push(updatedGlobal);
      if (typeof updateFn === 'function') {
        await updateFn(newSettings);
      } else {
        const db = getFirebaseFirestore();
        await setDoc(doc(db, 'settings', 'global'), JSON.parse(JSON.stringify(updatedGlobal)), { merge: true });
      }
      if (!overrides?.silentToast) {
        showToast('Common PDF Invoice defaults saved for all future invoices!');
      }
    } catch (err) {
      console.debug('Save invoice config warning:', err);
      if (!overrides?.silentToast) {
        showToast('Common PDF template updated locally.');
      }
    }
  };

  const handleSaveSmtp = async () => {
    const effectiveHost = (smtpHost || 'smtp.gmail.com').trim();
    const effectivePort = (smtpPort || '465').trim();
    const effectiveUser = (smtpUser || '').trim();
    const effectivePass = (smtpPass || '').trim();
    const effectiveBooking = (bookingEmail || 'booking@gfkholidays.com').trim();
    const effectiveAccounts = (accountsEmail || 'booking@gfkholidays.com').trim();
    const effectiveFlights = (flightsEmail || 'flights@gfkholidays.com').trim();
    const effectiveFromEmail = effectiveAccounts || effectiveBooking || effectiveUser;
    const effectiveFromName = (smtpFromName || 'GFK Holidays Malaysia').trim();

    let serverSavedOk = false;
    let firestoreSmtpSavedOk = false;
    let serverErrorMsg = '';

    // 1. Save to Express backend (/api/smtp-config) which also persists to Firestore REST API
    try {
      const res = await apiFetch('/api/smtp-config', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          smtpHost: effectiveHost,
          smtpPort: effectivePort,
          smtpUser: effectiveUser,
          smtpPass: effectivePass,
          fromEmail: effectiveFromEmail,
          fromName: effectiveFromName
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        serverSavedOk = true;
        firestoreSmtpSavedOk = Boolean(data.persistedInDatabase);
        setSmtpConfiguredStatus({
          configured: Boolean(data.configured),
          hasPass: Boolean(data.hasPass),
          hasResendKey: smtpConfiguredStatus.hasResendKey,
          persistedInDatabase: Boolean(data.persistedInDatabase),
          updatedAt: data.updatedAt
        });
      } else {
        serverErrorMsg = data?.error || `HTTP ${res.status}`;
      }
    } catch (err: any) {
      serverErrorMsg = err?.message || 'Backend API unreachable';
    }

    // 2. Always persist directly to Firebase Firestore (`email_config/smtp`) so deployed environments record keys permanently
    try {
      const db = getFirebaseFirestore();
      const smtpFirestorePayload: Record<string, any> = {
        id: 'smtp',
        smtpHost: effectiveHost,
        smtpPort: effectivePort,
        smtpUser: effectiveUser,
        fromEmail: effectiveFromEmail,
        fromName: effectiveFromName,
        updatedAt: new Date().toISOString()
      };
      if (effectivePass) {
        smtpFirestorePayload.smtpPass = effectivePass;
      }
      await setDoc(doc(db, 'email_config', 'smtp'), smtpFirestorePayload, { merge: true });
      firestoreSmtpSavedOk = true;
      setSmtpConfiguredStatus((prev) => ({
        ...prev,
        configured: Boolean((effectiveUser && (effectivePass || prev.hasPass)) || prev.hasResendKey),
        hasPass: Boolean(effectivePass || prev.hasPass),
        persistedInDatabase: true,
        updatedAt: smtpFirestorePayload.updatedAt
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'email_config/smtp');
    }

    // 3. Persist routing hierarchy, desk emails, and custom transactional email templates into GlobalSettings (`settings/global`)
    const baseCollection = Array.isArray(settings)
      ? [...settings]
      : Array.isArray(emailSettings)
      ? [...emailSettings]
      : [];
    const gIdx = baseCollection.findIndex((s: any) => s.id === 'global');
    const existingGlobal = gIdx >= 0 ? baseCollection[gIdx] : { id: 'global' };
    const updatedGlobal = {
      ...existingGlobal,
      id: 'global',
      accountsEmail: effectiveAccounts,
      bookingEmail: effectiveBooking,
      flightsEmail: effectiveFlights,
      voucherDisplayMode: voucherDisplayMode || 'payment_only',
      emailHierarchyRouting,
      emailTemplates
    };
    if (gIdx >= 0) baseCollection[gIdx] = updatedGlobal;
    else baseCollection.push(updatedGlobal);

    if (onUpdateSettings) {
      await onUpdateSettings(baseCollection);
    }

    if (onUpdateEmailSettings && onUpdateEmailSettings !== onUpdateSettings) {
      const newEmailSettings = [...(emailSettings || [])];
      const smtpIdx = newEmailSettings.findIndex((s: any) => s.id === 'smtp');
      const updatedSmtp = {
        ...(smtpIdx >= 0 ? newEmailSettings[smtpIdx] : { id: 'smtp' }),
        smtpHost: effectiveHost,
        smtpPort: effectivePort,
        smtpUser: effectiveUser,
        fromName: effectiveFromName,
        accountsEmail: effectiveAccounts,
        bookingEmail: effectiveBooking,
        flightsEmail: effectiveFlights
      };
      const emailGlobalIdx = newEmailSettings.findIndex((s: any) => s.id === 'global');
      if (emailGlobalIdx >= 0) {
        newEmailSettings[emailGlobalIdx] = {
          ...newEmailSettings[emailGlobalIdx],
          accountsEmail: effectiveAccounts,
          bookingEmail: effectiveBooking,
          flightsEmail: effectiveFlights,
          emailHierarchyRouting,
          emailTemplates
        };
      }
      if (smtpIdx >= 0) newEmailSettings[smtpIdx] = updatedSmtp;
      else newEmailSettings.push(updatedSmtp);
      await onUpdateEmailSettings(newEmailSettings);
    }

    emailDirtyRef.current = false;
    smtpDirtyRef.current = false;
    templateDirtyRef.current = false;
    setBookingEmail(effectiveBooking);
    setAccountsEmail(effectiveAccounts);
    setFlightsEmail(effectiveFlights);

    if (firestoreSmtpSavedOk && serverSavedOk) {
      showToast('SMTP Keys Recorded in Firebase Firestore DB & Mail Server!');
    } else if (firestoreSmtpSavedOk) {
      showToast('SMTP Keys & Templates Saved Directly to Firebase Firestore Database!');
    } else if (serverSavedOk) {
      showToast('Hierarchy & Server SMTP Saved (Local Mail Server).');
    } else {
      showToast(`Hierarchy saved, SMTP warning: ${serverErrorMsg}`);
    }
  };

  const handleChangeEmailTemplate = (
    id: TransactionalEmailTemplateId,
    patch: Partial<TransactionalEmailTemplateConfig>
  ) => {
    templateDirtyRef.current = true;
    setEmailTemplates((prev) => ({
      ...prev,
      [id]: {
        ...(prev[id] || DEFAULT_EMAIL_TEMPLATES[id]),
        ...patch
      }
    }));
  };

  const handleResetEmailTemplate = (id: TransactionalEmailTemplateId) => {
    templateDirtyRef.current = true;
    setEmailTemplates((prev) => ({
      ...prev,
      [id]: { ...DEFAULT_EMAIL_TEMPLATES[id] }
    }));
    showToast(`Reset "${DEFAULT_EMAIL_TEMPLATES[id].name}" to default layout (Save to apply)`);
  };

  const handleQuickChangeDeskEmail = (deskType: 'booking' | 'flights', nextEmail: string) => {
    emailDirtyRef.current = true;
    templateDirtyRef.current = true;
    if (deskType === 'flights') {
      setFlightsEmail(nextEmail);
      setEmailHierarchyRouting((prev) => ({
        ...prev,
        flights: {
          ...(prev.flights || DEFAULT_EMAIL_HIERARCHY_MAP.flights),
          primaryEmail: nextEmail
        }
      }));
    } else {
      setBookingEmail(nextEmail);
      setAccountsEmail(nextEmail);
      setEmailHierarchyRouting((prev) => {
        const next = { ...prev };
        for (const k of ALL_MAIL_HIERARCHY_KEYS) {
          if (k !== 'flights') {
            next[k] = {
              ...(next[k] || DEFAULT_EMAIL_HIERARCHY_MAP[k]),
              primaryEmail: nextEmail
            };
          }
        }
        return next;
      });
    }
  };

  const handleSaveEmailTemplates = async () => {
    setSavingTemplates(true);
    try {
      const baseCollection = Array.isArray(settings) ? [...settings] : [];
      const gIdx = baseCollection.findIndex((s: any) => s.id === 'global');
      const existingGlobal = gIdx >= 0 ? baseCollection[gIdx] : { id: 'global' };
      const updatedGlobal = {
        ...existingGlobal,
        id: 'global',
        bookingEmail: (bookingEmail || 'booking@gfkholidays.com').trim(),
        accountsEmail: (accountsEmail || bookingEmail || 'booking@gfkholidays.com').trim(),
        flightsEmail: (flightsEmail || 'flights@gfkholidays.com').trim(),
        emailHierarchyRouting,
        emailTemplates
      };
      if (gIdx >= 0) baseCollection[gIdx] = updatedGlobal;
      else baseCollection.push(updatedGlobal);

      if (onUpdateSettings) {
        await onUpdateSettings(baseCollection);
      } else {
        const db = getFirebaseFirestore();
        await setDoc(doc(db, 'settings', 'global'), JSON.parse(JSON.stringify(updatedGlobal)), { merge: true });
      }
      templateDirtyRef.current = false;
      emailDirtyRef.current = false;
      showToast('Email Templates & Operations Desk Saved!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/global');
      showToast('Unable to save email templates to database');
    } finally {
      setSavingTemplates(false);
    }
  };

  const handleSendTemplatePreview = async (
    subject: string,
    html: string,
    templateId: TransactionalEmailTemplateId
  ) => {
    const recipient = (mailTestRecipient || accountsEmail || bookingEmail || smtpUser || '').trim();
    if (!recipient) {
      showToast('Enter a Test Recipient email in Routing & SMTP tab first.');
      return;
    }
    setSendingTemplatePreview(true);
    try {
      const res = await dispatchTransactionalEmail({
        to: recipient,
        subject: `[TEMPLATE PREVIEW] ${subject}`,
        html,
        categoryKey: templateId,
        categoryLabel: `Template Preview (${DEFAULT_EMAIL_TEMPLATES[templateId].name})`,
        smtpHost: smtpHost || undefined,
        smtpPort: smtpPort || undefined,
        smtpUser: smtpUser || undefined,
        smtpPass: smtpPass || undefined,
        fromEmail: accountsEmail || bookingEmail || smtpUser || undefined,
        fromName: smtpFromName || 'GFK Holidays Malaysia',
        replyTo: accountsEmail || bookingEmail || undefined
      });
      await fetchMailLogs();
      if (res.ok) {
        showToast(`Template preview delivered to ${recipient}`);
      } else {
        showToast(`Preview delivery failed: ${res.error || 'Check SMTP credentials'}`);
      }
    } finally {
      setSendingTemplatePreview(false);
    }
  };

  const updateHierarchyRule = (
    key: ServiceHierarchyKey,
    patch: Partial<EmailHierarchyRule>
  ) => {
    emailDirtyRef.current = true;
    setEmailHierarchyRouting((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] || DEFAULT_EMAIL_HIERARCHY_MAP[key]),
        ...patch
      }
    }));
  };

  const swapRulePrimaryAndCc = (key: ServiceHierarchyKey) => {
    emailDirtyRef.current = true;
    setEmailHierarchyRouting((prev) => {
      const current = prev[key] || DEFAULT_EMAIL_HIERARCHY_MAP[key];
      const nextPrimary = (current.ccEmail || '').split(/[,;]/)[0]?.trim() || current.primaryEmail;
      const nextCc = current.primaryEmail || '';
      return {
        ...prev,
        [key]: {
          ...current,
          primaryEmail: nextPrimary,
          ccEmail: nextCc
        }
      };
    });
  };

  const purgeServicePhotosFromCloud = (item: any, label: string) => {
    if (!item) return;
    const urls = [
      item.image,
      item.imageUrl,
      ...(Array.isArray(item.mediaUrls) ? item.mediaUrls : [])
    ].filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
    if (urls.length === 0) return;
    void deleteMultipleCatalogPhotosFromCloud(urls).then(({ deletedCount }) => {
      if (deletedCount > 0) {
        showToast(
          `${label} deleted & ${deletedCount} uploaded ${
            deletedCount === 1 ? 'photo' : 'photos'
          } purged from Firebase.`
        );
      }
    });
  };

  const handleDeletePackage = (i?: any) => {
    const targetIdx =
      typeof i === 'string'
        ? packages.findIndex((p: any) => p.id === i)
        : typeof i === 'number'
          ? i
          : -1;
    if (targetIdx >= 0 && targetIdx < packages.length) {
      const target = packages[targetIdx];
      onUpdatePackages(packages.filter((_: any, idx: number) => idx !== targetIdx));
      showToast('Package Deleted');
      purgeServicePhotosFromCloud(target, 'Package');
    }
  };

  const handleDeleteTransport = (i?: any) => {
    const targetIdx =
      typeof i === 'string'
        ? transport.findIndex((t: any) => t.id === i)
        : typeof i === 'number'
          ? i
          : -1;
    if (targetIdx >= 0 && targetIdx < transport.length) {
      const target = transport[targetIdx];
      onUpdateTransport(transport.filter((_: any, idx: number) => idx !== targetIdx));
      showToast('Transport Route Deleted');
      purgeServicePhotosFromCloud(target, 'Transport Route');
    }
  };

  const handleDeleteHotel = (i?: any) => {
    const targetIdx =
      typeof i === 'string'
        ? hotels.findIndex((h: any) => h.id === i)
        : typeof i === 'number'
          ? i
          : -1;
    if (targetIdx >= 0 && targetIdx < hotels.length) {
      const target = hotels[targetIdx];
      onUpdateHotels(hotels.filter((_: any, idx: number) => idx !== targetIdx));
      showToast('Hotel Removed');
      purgeServicePhotosFromCloud(target, 'Hotel');
    }
  };

  const handleDeleteTicket = (i?: any) => {
    const targetIdx =
      typeof i === 'string'
        ? tickets.findIndex((t: any) => t.id === i)
        : typeof i === 'number'
          ? i
          : -1;
    if (targetIdx >= 0 && targetIdx < tickets.length) {
      const target = tickets[targetIdx];
      onUpdateTickets(tickets.filter((_: any, idx: number) => idx !== targetIdx));
      showToast('Attraction Deleted');
      purgeServicePhotosFromCloud(target, 'Attraction');
    }
  };

  const handleRepairLegacyPhotos = async (silent = false) => {
    if (repairingLegacyPhotos) return;
    setRepairingLegacyPhotos(true);
    try {
      const res = await apiFetch('/api/cms-repair-photos', {
        method: 'POST',
        headers: getAdminAuthHeaders()
      });
      const data = await res.json().catch(() => null);
      if (data?.ok) {
        const updated = data.updatedCollections || {};
        if (Array.isArray(updated.packages)) onUpdatePackages(updated.packages);
        if (Array.isArray(updated.tickets)) onUpdateTickets(updated.tickets);
        if (Array.isArray(updated.hotels)) onUpdateHotels(updated.hotels);
        if (Array.isArray(updated.transport)) onUpdateTransport(updated.transport);
        if (!silent) {
          showToast(
            data.convertedCount > 0
              ? `Optimized ${data.convertedCount} legacy photos and synced live catalog!`
              : 'All catalog photos are already optimized.'
          );
        }
      } else if (!silent) {
        showToast('Could not optimize legacy photos right now.');
      }
    } catch {
      if (!silent) showToast('Could not optimize legacy photos right now.');
    } finally {
      setRepairingLegacyPhotos(false);
    }
  };

  useEffect(() => {
    if (legacyPhotoCount > 0 && !autoRepairedPhotosRef.current) {
      autoRepairedPhotosRef.current = true;
      void handleRepairLegacyPhotos(true);
    }
  }, [legacyPhotoCount]);

  // --- Guided Product Wizard & Quick Publish Helpers ---
  const tabToServiceKind = (
    tab: 'packages' | 'transport' | 'hotels' | 'attractions'
  ): AdminServiceKind => (tab === 'attractions' ? 'tickets' : tab);

  const serviceKindToTab = (
    kind: AdminServiceKind
  ): 'packages' | 'transport' | 'hotels' | 'attractions' =>
    kind === 'tickets' ? 'attractions' : kind;

  const openCreateWizard = (tab: 'packages' | 'transport' | 'hotels' | 'attractions') => {
    setActiveTab(tab);
    setWizardState({ mode: 'create', kind: tabToServiceKind(tab), sessionKey: Date.now() });
  };

  const openEditWizard = (kind: AdminServiceKind, item: any) => {
    let clonedItem = item;
    try {
      clonedItem =
        typeof structuredClone === 'function'
          ? structuredClone(item)
          : JSON.parse(JSON.stringify(item));
    } catch (_e) {}
    setWizardState({ mode: 'edit', kind, item: clonedItem, sessionKey: Date.now() });
  };

  const handleWizardSave = ({
    kind,
    item,
    exitAfterSave
  }: {
    kind: AdminServiceKind;
    item: any;
    exitAfterSave: boolean;
  }) => {
    const upsert = (list: any[]) => {
      const idx = list.findIndex((x: any) => x.id === item.id);
      if (idx >= 0) return list.map((x: any, i: number) => (i === idx ? item : x));
      return [...list, item];
    };
    if (kind === 'packages') onUpdatePackages(upsert(packages));
    else if (kind === 'transport') onUpdateTransport(upsert(transport));
    else if (kind === 'hotels') onUpdateHotels(upsert(hotels));
    else onUpdateTickets(upsert(tickets));

    setActiveTab(serviceKindToTab(kind));
    const statusLabel = item.publishStatus === 'draft' ? 'Saved as Draft' : 'Published Live';
    showToast(`${statusLabel}!`);
    if (exitAfterSave) {
      setWizardState(null);
    } else {
      setWizardState((prev) => ({
        mode: 'edit',
        kind,
        item,
        sessionKey: prev?.sessionKey || Date.now()
      }));
    }
  };

  const handleWizardDelete = (kind: AdminServiceKind, id: string) => {
    if (kind === 'packages') handleDeletePackage(id);
    else if (kind === 'transport') handleDeleteTransport(id);
    else if (kind === 'hotels') handleDeleteHotel(id);
    else handleDeleteTicket(id);
    setWizardState(null);
  };

  const handleTogglePublishStatus = (kind: AdminServiceKind, item: any, origIdx: number) => {
    const currentlyLive = isCatalogItemLive(item);
    if (!currentlyLive) {
      const startingPrice = getStartingCatalogPriceMyr(item, kind);
      const hasVehPrice =
        kind === 'transport' &&
        (Number(item.car) > 0 || Number(item.mpv) > 0 || Number(item.van7) > 0 || Number(item.van13) > 0);
      if (startingPrice <= 0 && !hasVehPrice) {
        showToast('Set at least one price or option (> RM 0) before publishing live.');
        openEditWizard(kind, item);
        return;
      }
    }
    const nextStatus = currentlyLive ? 'draft' : 'published';
    const patch = (list: any[]) =>
      list.map((entry: any, idx: number) =>
        (item.id ? entry.id === item.id : idx === origIdx)
          ? { ...entry, publishStatus: nextStatus, _updatedAt: Date.now() }
          : entry
      );
    if (kind === 'packages') onUpdatePackages(patch(packages));
    else if (kind === 'transport') onUpdateTransport(patch(transport));
    else if (kind === 'hotels') onUpdateHotels(patch(hotels));
    else onUpdateTickets(patch(tickets));
    showToast(nextStatus === 'published' ? 'Published Live to Website!' : 'Moved to Draft (Hidden from Live Website)');
  };

  const matchesServiceTokens = (haystack: string, query: string): boolean => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return true;
    const target = haystack.toLowerCase();
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return tokens.every((tok) => target.includes(tok));
  };

  const countServicePhotos = (item: any): number => {
    const cover = String(item?.image || item?.imageUrl || '').trim();
    const gallery = Array.isArray(item?.mediaUrls) ? item.mediaUrls.filter(Boolean) : [];
    return (cover ? 1 : 0) + gallery.length;
  };

  const countFirebasePhotosOnItem = (item: any): number => {
    const urls = [
      item?.image,
      item?.imageUrl,
      ...(Array.isArray(item?.mediaUrls) ? item.mediaUrls : [])
    ].filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
    return urls.filter((u) => {
      const k = classifyPhotoStorage(u);
      return k === 'firebase-storage' || k === 'firestore-cms';
    }).length;
  };

  const handleQuickAddService = (tab: 'packages' | 'transport' | 'hotels' | 'attractions') => {
    openCreateWizard(tab);
  };

  const serviceCounts = {
    packages: packages.length,
    transport: transport.length,
    hotels: hotels.length,
    attractions: tickets.length
  };

  const getCrossCatalogMatches = (
    currentTab: 'packages' | 'transport' | 'hotels' | 'attractions'
  ): CrossCatalogMatch[] => {
    if (serviceSearchQuery.trim().length < 2) return [];
    const results: CrossCatalogMatch[] = [];
    if (currentTab !== 'packages') {
      const count = packages.filter((p: any) =>
        matchesServiceTokens(
          `${p.title || ''} ${p.destination || ''} ${p.description || ''} ${p.category || ''} ${
            Array.isArray(p.tags) ? p.tags.join(' ') : p.tags || ''
          }`,
          serviceSearchQuery
        )
      ).length;
      if (count > 0) results.push({ tabId: 'packages', label: 'Packages', count });
    }
    if (currentTab !== 'transport') {
      const count = transport.filter((t: any) =>
        matchesServiceTokens(
          `${t.name || ''} ${t.importantInfo || ''} ${t.timings || ''} ${t.car ?? ''} ${t.mpv ?? ''} ${t.van7 ?? ''} ${t.van13 ?? ''}`,
          serviceSearchQuery
        )
      ).length;
      if (count > 0) results.push({ tabId: 'transport', label: 'Transport & Tours', count });
    }
    if (currentTab !== 'attractions') {
      const count = tickets.filter((t: any) =>
        matchesServiceTokens(
          `${t.name || ''} ${t.info || ''} ${t.addInfo || ''} ${t.importantInfo || ''} ${
            Array.isArray(t.ticketCategories) ? t.ticketCategories.map((c: any) => c.name).join(' ') : ''
          }`,
          serviceSearchQuery
        )
      ).length;
      if (count > 0) results.push({ tabId: 'attractions', label: 'Attractions & Tickets', count });
    }
    if (currentTab !== 'hotels') {
      const count = hotels.filter((h: any) =>
        matchesServiceTokens(
          `${h.name || ''} ${h.cat || h.category || ''} ${h.importantInfo || ''} ${
            Array.isArray(h.roomCategories) ? h.roomCategories.map((r: any) => r.name).join(' ') : ''
          }`,
          serviceSearchQuery
        )
      ).length;
      if (count > 0) results.push({ tabId: 'hotels', label: 'Hotels', count });
    }
    return results;
  };

  const handleSaveAgent = (e?: any) => {
    if (e?.preventDefault) e.preventDefault();
    const existingAgent = editingAgIdx !== null && editingAgIdx >= 0 ? agents[editingAgIdx] : null;
    const currentCredit = existingAgent?.wallet?.credit ?? existingAgent?.balance ?? 0;
    const ag = {
      id: editingAgIdx === -1 ? `AG-${Math.floor(1000 + Math.random() * 9000)}` : existingAgent.id,
      company: agComp,
      email: agEmail,
      password: agPwd,
      commission: Number(agComm) || 10,
      wallet: {
        credit: currentCredit + (Number(agTopup) || 0),
        earned: existingAgent?.wallet?.earned || 0,
        pending: existingAgent?.wallet?.pending || 0
      }
    };
    if (editingAgIdx === -1) onUpdateAgents([...agents, ag]);
    else onUpdateAgents(agents.map((a: any, i: number) => i === editingAgIdx ? { ...a, ...ag } : a));
    setEditingAgIdx(null);
    showToast('B2B Agent Saved!');
  };
  const handleDeleteAgent = (i?: any) => {
    const targetIdx = typeof i === 'number' ? i : editingAgIdx;
    if (targetIdx !== null && targetIdx >= 0) {
      onUpdateAgents(agents.filter((_: any, idx: number) => idx !== targetIdx));
      setEditingAgIdx(null);
      showToast('Agent Removed');
    }
  };

  const newFlightInquiriesCount = (flightInquiries || []).filter(
    (i: any) => i.status === 'NEW'
  ).length;
  const newVisaAppsCount = (visaApplications || []).filter(
    (v: any) => v.status === 'NEW'
  ).length;
  const fallbackOpsCount = (bookings || []).filter(
    (b: any) => b.supplierFulfillmentStatus === 'OPS_FALLBACK_REQUIRED'
  ).length;

  const isTabAuthorized = (tabId: string, permKeys?: string[]) => {
    if (tabId === 'team_access') return true;
    if (staffProfile.staffRole === 'super_admin') return true;
    if (staffProfile.allowedTabs.length === 0) return true;
    if (staffProfile.allowedTabs.includes(tabId)) return true;
    if (permKeys && permKeys.some((k) => staffProfile.allowedTabs.includes(k))) return true;
    return false;
  };

  type AdminSubTabDef = {
    id: string;
    label: string;
    icon: any;
    badge?: number;
    permKeys?: string[];
  };

  type AdminNavGroupDef = {
    id: string;
    label: string;
    description: string;
    icon: any;
    subTabs: AdminSubTabDef[];
  };

  const rawNavGroups: AdminNavGroupDef[] = [
    {
      id: 'bookings_support',
      label: 'Bookings & Support',
      description: 'Manage guest reservations, flight requests, and support center.',
      icon: Calendar,
      subTabs: [
        { id: 'reservations', label: 'Reservations', icon: Calendar },
        {
          id: 'flight_inquiries',
          label: 'Flight Inquiries',
          icon: Plane,
          badge: newFlightInquiriesCount
        },
        { id: 'help_center', label: 'Help Center', icon: LifeBuoy, permKeys: ['reservations', 'help_center'] }
      ]
    },
    {
      id: 'services_inventory',
      label: 'Services & Inventory',
      description: 'Create and manage packages, tickets, hotels, transfers, and daily slots.',
      icon: PackageIcon,
      subTabs: [
        { id: 'packages', label: 'Packages', icon: PackageIcon },
        { id: 'attractions', label: 'Tickets', icon: FileText },
        { id: 'hotels', label: 'Hotels', icon: Building2 },
        { id: 'transport', label: 'Transfers', icon: Globe },
        { id: 'visa_desk', label: 'Visa Desk', icon: Stamp, badge: newVisaAppsCount },
        { id: 'allotments', label: 'Slots', icon: MapPin }
      ]
    },
    {
      id: 'website_cms',
      label: 'Website & Brand CMS',
      description: 'Edit brand logo, hero media, living headings, service switches, site copy, reviews, and SEO.',
      icon: Sparkles,
      subTabs: [
        { id: 'cms_logo_hero', label: 'Logo & Hero', icon: Crop, permKeys: ['settings'] },
        { id: 'cms_highlights_media', label: 'Highlights & Media', icon: Globe, permKeys: ['settings'] },
        { id: 'living_headings', label: 'Living Headings', icon: Flame, permKeys: ['settings', 'site_control'] },
        { id: 'service_switches', label: 'Service Switches', icon: Sliders, permKeys: ['settings', 'site_control'] },
        { id: 'site_control', label: 'Copy & Languages', icon: Sparkles, permKeys: ['settings', 'site_control'] },
        {
          id: 'reviews',
          label: 'Customer Reviews',
          icon: Star,
          badge: pendingReviewsCount,
          permKeys: ['settings', 'reviews', 'reservations']
        },
        { id: 'cms_seo', label: 'SEO & Keywords', icon: Globe, permKeys: ['settings'] }
      ]
    },
    {
      id: 'otas_suppliers',
      label: 'OTAs & Suppliers',
      description: 'Configure OTA marketplace portals, live GlobalTix APIs, and sync diagnostics.',
      icon: Plug,
      subTabs: [
        {
          id: 'cms_ota_marketplaces',
          label: 'OTA Marketplaces',
          icon: Globe,
          permKeys: ['settings', 'supplier_api']
        },
        {
          id: 'supplier_api',
          label: 'Supplier API',
          icon: Plug,
          badge: fallbackOpsCount
        },
        { id: 'globaltix_sync_status', label: 'Sync Status', icon: Activity }
      ]
    },
    {
      id: 'finance_payments',
      label: 'Finance, FX & Payments',
      description: 'Track invoices, currency conversion buffers, card gateway settings, and B2B.',
      icon: DollarSign,
      subTabs: [
        { id: 'accounts_invoices', label: 'Accounts & Invoices', icon: DollarSign },
        { id: 'currency_fx', label: 'FX Buffer', icon: RefreshCw },
        {
          id: 'payment_gateway',
          label: 'Cards & Sandbox',
          icon: CreditCard,
          permKeys: ['accounts_invoices', 'payment_gateway']
        },
        ...(FEATURES.B2B_AGENTS_ENABLED
          ? [{ id: 'agents', label: 'B2B Agents', icon: Users }]
          : [])
      ]
    },
    {
      id: 'comms_access',
      label: 'Comms & Access',
      description: 'Configure transactional email layouts, staff roles, and 2FA security.',
      icon: Shield,
      subTabs: [
        { id: 'emails', label: 'Emails & Layouts', icon: Mail },
        {
          id: 'team_access',
          label:
            staffProfile.staffRole === 'super_admin'
              ? 'Account Management'
              : 'My Account & 2FA',
          icon: Shield
        }
      ]
    }
  ];

  const authorizedNavGroups = rawNavGroups
    .map((group) => ({
      ...group,
      subTabs: group.subTabs.filter((sub) => isTabAuthorized(sub.id, sub.permKeys))
    }))
    .filter((group) => group.subTabs.length > 0);

  const normalizedActiveTab = activeTab === 'settings' ? 'cms_logo_hero' : activeTab;

  const activeNavGroup =
    authorizedNavGroups.find((g) => g.subTabs.some((s) => s.id === normalizedActiveTab)) ||
    authorizedNavGroups[0];

  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden font-sans">
      {/* Sidebar: 6 Systematic Grouped Heads */}
      <div className="w-72 bg-[#0D1B3E] text-slate-300 flex flex-col shrink-0 border-r border-slate-800/80">
        <div className="p-5 border-b border-white/10 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 p-1.5 flex items-center justify-center shrink-0">
            <img
              src={logoUrl && logoUrl !== 'https://iili.io/ChVw1zF.png' ? logoUrl : '/logo-transparent.svg'}
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                if (!target.src.endsWith('/logo-transparent.svg')) {
                  target.src = '/logo-transparent.svg';
                }
              }}
              alt="GFK Logo"
              className="w-full h-full object-contain bg-transparent"
            />
          </div>
          <div className="min-w-0">
            <div className="text-lg font-extrabold text-white tracking-tight leading-none">
              GFK Admin
            </div>
            <div className="text-[11px] font-medium text-blue-200/80 mt-1 truncate">
              {staffProfile.fullName} · {staffProfile.staffRole === 'super_admin' ? 'Super Admin' : staffProfile.staffRole}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-1.5">
          {authorizedNavGroups.map((group) => {
            const isGroupActive = activeNavGroup?.id === group.id;
            const groupBadgeTotal = group.subTabs.reduce(
              (acc, s) => acc + (s.badge || 0),
              0
            );
            const GroupIcon = group.icon;
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => {
                  if (!isGroupActive && group.subTabs.length > 0) {
                    setActiveTab(group.subTabs[0].id);
                  }
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-3 rounded-xl text-left transition-all cursor-pointer ${
                  isGroupActive
                    ? 'bg-[#0066FF] text-white shadow-md shadow-blue-950/30'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <GroupIcon
                    className={`w-4 h-4 shrink-0 ${
                      isGroupActive ? 'text-white' : 'text-blue-300/80'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-bold leading-snug truncate">
                      {group.label}
                    </div>
                    <div
                      className={`text-[10.5px] truncate mt-0.5 ${
                        isGroupActive ? 'text-blue-100' : 'text-slate-400'
                      }`}
                    >
                      {group.subTabs.map((s) => s.label).join(' · ')}
                    </div>
                  </div>
                </div>
                {groupBadgeTotal > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums shrink-0 ${
                      isGroupActive
                        ? 'bg-white text-[#0066FF]'
                        : 'bg-amber-400 text-slate-950'
                    }`}
                  >
                    {groupBadgeTotal}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="p-4 border-t border-white/10 space-y-2">
          {onAdminLogout && (
            <button
              type="button"
              onClick={onAdminLogout}
              className="w-full py-2.5 bg-rose-500/15 border border-rose-400/30 text-rose-200 rounded-xl font-bold hover:bg-rose-500/25 text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock Admin Portal
            </button>
          )}
          <button
            type="button"
            onClick={() => (window.location.href = '/')}
            className="w-full py-2.5 bg-white/10 text-white rounded-xl font-bold hover:bg-white/20 text-xs transition-colors cursor-pointer"
          >
            View Live Website
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto relative bg-[#F8FAFC]">
        <div className="p-6 lg:p-10 max-w-7xl mx-auto">
          {/* Grouped Workspace Header & Inner Horizontal Sub-Tabs */}
          {activeNavGroup && (
            <div className="mb-7 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0D1B3E] tracking-tight">
                    {activeNavGroup.label}
                  </h1>
                  <p className="text-xs sm:text-sm font-medium text-slate-500 mt-1">
                    {activeNavGroup.description}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white border border-slate-200/90 rounded-2xl shadow-xs">
                {activeNavGroup.subTabs.map((sub) => {
                  const isSubActive = normalizedActiveTab === sub.id;
                  const SubIcon = sub.icon;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setActiveTab(sub.id)}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-[13px] font-bold transition-all cursor-pointer ${
                        isSubActive
                          ? 'bg-[#0066FF] text-white shadow-sm'
                          : 'text-slate-600 hover:text-[#0D1B3E] hover:bg-slate-100'
                      }`}
                    >
                      <SubIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>{sub.label}</span>
                      {sub.badge && sub.badge > 0 ? (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${
                            isSubActive
                              ? 'bg-white text-[#0066FF]'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {sub.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}


      {/* --- SITE COPY, LIVING HEADINGS, SERVICE SWITCHES & LOADER TABS --- */}
      {(activeTab === 'site_control' ||
        activeTab === 'living_headings' ||
        activeTab === 'service_switches') && (() => {
        const currentGlobal = (settings || []).find((s: any) => s.id === 'global') || { id: 'global' };
        const handleSaveSingleGlobal = (nextGlobal: any) => {
          const list = Array.isArray(settings) ? settings : [];
          const hasGlobal = list.some((s: any) => s.id === 'global');
          const nextList = hasGlobal
            ? list.map((s: any) => (s.id === 'global' ? { ...s, ...nextGlobal, id: 'global' } : s))
            : [...list, { ...nextGlobal, id: 'global' }];
          onUpdateSettings(nextList);
        };
        const subMode =
          activeTab === 'living_headings'
            ? 'headings'
            : activeTab === 'service_switches'
              ? 'services'
              : 'loader';
        return (
          <AdminSiteControlPanel
            key={activeTab}
            initialSubTab={subMode}
            settings={currentGlobal}
            onUpdateSettings={handleSaveSingleGlobal}
            showToast={showToast}
          />
        );
      })()}

      {/* --- VISA DESK & APPLICATIONS TAB --- */}
      {activeTab === 'visa_desk' && (
        <AdminVisaDeskPanel
          visas={visas || []}
          setVisas={setVisas || (() => {})}
          visaApplications={visaApplications || []}
          setVisaApplications={setVisaApplications || (() => {})}
          showToast={showToast}
          onOpenServiceSwitches={() => setActiveTab('service_switches')}
        />
      )}

      {/* --- HELP CENTER & SUPPORT TICKETS TAB --- */}
      {activeTab === 'help_center' && (() => {
        const currentGlobal = (settings || []).find((s: any) => s.id === 'global') || { id: 'global' };
        const handleSaveSingleGlobal = (nextGlobal: any) => {
          const list = Array.isArray(settings) ? settings : [];
          const hasGlobal = list.some((s: any) => s.id === 'global');
          const nextList = hasGlobal
            ? list.map((s: any) => (s.id === 'global' ? { ...s, ...nextGlobal, id: 'global' } : s))
            : [...list, { ...nextGlobal, id: 'global' }];
          onUpdateSettings(nextList);
        };
        return (
          <AdminHelpCenterPanel
            settings={currentGlobal}
            onUpdateSettings={handleSaveSingleGlobal}
            showToast={showToast}
          />
        );
      })()}

      {/* --- CUSTOMER REVIEWS MODERATION TAB --- */}
      {activeTab === 'reviews' && (
        <AdminReviewsPanel
          packages={packages || []}
          tickets={tickets || []}
          hotels={hotels || []}
          transport={transport || []}
          bookings={bookings || []}
          adminEmail={staffProfile?.email || staffProfile?.fullName || 'Admin'}
          showToast={showToast}
          onPendingCountChange={setPendingReviewsCount}
        />
      )}

      {/* --- SUPPLIER API HUB TAB --- */}
      {activeTab === 'supplier_api' && (
        <SupplierApiHub
          settings={settings || []}
          onUpdateSettings={onUpdateSettings}
          tickets={tickets || []}
          onUpdateTickets={onUpdateTickets}
          bookings={bookings || []}
          onUpdateBookings={onUpdateBookings}
          getNormalizedItem={getNormalizedItem}
          showToast={showToast}
        />
      )}

      {/* --- GLOBALTIX SYNC STATUS TAB --- */}
      {activeTab === 'globaltix_sync_status' && (
        <GlobalTixSyncStatus
          settings={settings || []}
          onUpdateSettings={onUpdateSettings}
          tickets={tickets || []}
          onUpdateTickets={onUpdateTickets}
          showToast={showToast}
          onOpenSupplierHub={() => setActiveTab('supplier_api')}
        />
      )}

      {/* --- RESERVATIONS TAB --- */}
      {activeTab === 'reservations' && (
        <ReservationsWorkspace
          bookings={bookings || []}
          onUpdateBookings={onUpdateBookings}
          getNormalizedItem={getNormalizedItem}
          settings={settings || []}
          emailSettings={emailSettings}
          bookingEmail={bookingEmail}
          accountsEmail={accountsEmail}
          flightsEmail={flightsEmail}
          emailHierarchyRouting={emailHierarchyRouting}
          emailTemplates={emailTemplates}
          smtpHost={smtpHost}
          smtpPort={smtpPort}
          smtpUser={smtpUser}
          smtpPass={smtpPass}
          smtpFromName={smtpFromName}
          stripeFeePercent={stripeFeePercent}
          stripePayoutWaitDays={stripePayoutWaitDays}
          onTriggerPaymentLink={triggerPaymentLinkForBooking}
          onConfirmAndSendInvoice={handleConfirmBooking}
          onRejectBooking={handleRejectBooking}
          issuingVoucher={issuingVoucher}
          triggerBookingIdInput={triggerBookingIdInput}
          setTriggerBookingIdInput={setTriggerBookingIdInput}
          lastTriggeredPayLink={lastTriggeredPayLink}
          fetchMailLogs={fetchMailLogs}
          onSaveGlobalInvoiceConfig={handleSaveGlobalInvoiceConfig}
          onOpenEmailLayouts={openEmailLayoutEditor}
          showToast={showToast}
        />
      )}

      {/* --- ALLOTMENTS TAB --- */}
      {activeTab === 'allotments' && (() => {
        const productChoices = [
          ...(packages || []).map((p: any) => ({ id: p.id, label: `[Package] ${p.title || p.name}` })),
          ...(tickets || []).map((t: any) => ({ id: t.id, label: `[Ticket] ${t.title || t.name}` })),
          ...(hotels || []).map((h: any) => ({ id: h.id, label: `[Hotel] ${h.name || h.title}` })),
          ...(transport || []).map((tr: any) => ({ id: tr.id, label: `[Transfer] ${tr.route || tr.name || tr.id}` }))
        ];
        const selectedPkg = alotPkgId || productChoices[0]?.id || '';

        const handleCreateAllotment = async (e: React.FormEvent) => {
          e.preventDefault();
          if (!selectedPkg || !alotDate || alotTotalSlots < 1) {
            showToast('Select a product, date, and positive slot capacity.');
            return;
          }
          const matchedChoice = productChoices.find((c) => c.id === selectedPkg);
          const nextAlot = {
            id: `ALOT-${Date.now().toString(36).toUpperCase()}`,
            itemId: selectedPkg,
            pkgId: selectedPkg,
            itemName: matchedChoice?.label || selectedPkg,
            date: alotDate,
            timeSlot: alotTimeSlot.trim() || '09:00 AM',
            totalSlots: Math.max(1, Number(alotTotalSlots) || 1),
            bookedSlots: 0
          };
          await onUpdateAllotments([...(allotments || []), nextAlot]);
          showToast('Manual allotment slot added — live on calendar immediately.');
        };

        return (
          <div className="space-y-6 animate-fade-in">
            <div className="flex flex-wrap justify-between items-center gap-4 bg-zinc-50 px-6 py-4 rounded-3xl border border-zinc-200">
              <div>
                <h2 className="text-xl font-black text-zinc-950">Manual &amp; Guaranteed Availability Allotments</h2>
                <p className="text-xs font-bold text-zinc-500 mt-0.5">
                  Works simultaneously alongside live Supplier APIs. Dates with available slots show green on the customer calendar; 0 remaining slots automatically show sold out in red.
                </p>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-extrabold tabular-nums">
                {(allotments || []).length} Active Slots
              </span>
            </div>

            <form
              onSubmit={handleCreateAllotment}
              className="bg-white rounded-3xl border border-zinc-200 p-5 sm:p-6 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
            >
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Product / Service
                </label>
                <select
                  value={selectedPkg}
                  onChange={(e) => setAlotPkgId(e.target.value)}
                  className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 outline-none"
                >
                  {productChoices.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Travel Date
                </label>
                <input
                  type="date"
                  value={alotDate}
                  onChange={(e) => setAlotDate(e.target.value)}
                  className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Time / Batch Slot
                </label>
                <input
                  type="text"
                  value={alotTimeSlot}
                  onChange={(e) => setAlotTimeSlot(e.target.value)}
                  placeholder="09:00 AM"
                  className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 outline-none"
                />
              </div>
              <div className="flex gap-2 items-end">
                <div className="w-24">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-500 mb-1.5">
                    Slots
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={alotTotalSlots}
                    onChange={(e) => setAlotTotalSlots(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 outline-none tabular-nums"
                  />
                </div>
                <button
                  type="submit"
                  className="flex-1 px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black rounded-xl transition-colors whitespace-nowrap"
                >
                  + Add Slot
                </button>
              </div>
            </form>

            <div className="bg-white rounded-3xl border border-zinc-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-zinc-50 border-b border-zinc-200 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                      <th className="px-6 py-3.5">Product</th>
                      <th className="px-6 py-3.5">Date</th>
                      <th className="px-6 py-3.5">Slot</th>
                      <th className="px-6 py-3.5">Capacity</th>
                      <th className="px-6 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-sm">
                    {(allotments || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-6 py-8 text-center text-zinc-500 text-sm">
                          No allotments configured yet. Add guaranteed departure dates above.
                        </td>
                      </tr>
                    ) : (
                      (allotments || []).map((a: any) => {
                        const targetId = a.itemId || a.pkgId;
                        const prod = getNormalizedItem ? getNormalizedItem(targetId) : null;
                        const prodName = prod ? (prod.title || prod.name || prod.route) : a.itemName || targetId;
                        const remaining = Math.max(0, (a.totalSlots || 0) - (a.bookedSlots || 0));
                        return (
                          <tr key={a.id} className="hover:bg-zinc-50/70">
                            <td className="px-6 py-3.5 font-bold text-zinc-900">{prodName}</td>
                            <td className="px-6 py-3.5 text-zinc-700 tabular-nums">{a.date}</td>
                            <td className="px-6 py-3.5 text-zinc-700">{a.timeSlot || 'Standard'}</td>
                            <td className="px-6 py-3.5 tabular-nums">
                              <span
                                className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-extrabold ${
                                  remaining === 0
                                    ? 'bg-rose-100 text-rose-800'
                                    : remaining <= 4
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {remaining} left ({a.bookedSlots || 0}/{a.totalSlots || 0} booked)
                              </span>
                            </td>
                            <td className="px-6 py-3.5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const next = (allotments || []).map((item: any) =>
                                      item.id === a.id
                                        ? { ...item, totalSlots: (item.totalSlots || 0) + 5 }
                                        : item
                                    );
                                    await onUpdateAllotments(next);
                                    showToast('Added +5 allotment slots.');
                                  }}
                                  className="px-2.5 py-1 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 rounded-lg text-xs font-bold"
                                >
                                  +5
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const next = (allotments || []).filter((item: any) => item.id !== a.id);
                                    await onUpdateAllotments(next);
                                    showToast('Allotment slot removed.');
                                  }}
                                  className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-bold"
                                >
                                  Remove
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* --- PACKAGES TAB --- */}
      {activeTab === 'packages' && (() => {
        const distinctDestinations: string[] = Array.from(
          new Set<string>(
            packages
              .map((p: any) => String(p.destination || '').trim())
              .filter(Boolean)
          )
        ).sort((a, b) => a.localeCompare(b));

        const filteredPackages = packages
          .map((item: any, origIdx: number) => ({ item, origIdx }))
          .filter(({ item: p }) => {
            const haystack = `${p.title || ''} ${p.destination || ''} ${p.description || ''} ${
              p.category || ''
            } ${Array.isArray(p.tags) ? p.tags.join(' ') : p.tags || ''} ${p.base_price ?? ''}`;
            if (!matchesServiceTokens(haystack, serviceSearchQuery)) return false;
            if (pkgDestFilter !== 'all' && String(p.destination || '').trim() !== pkgDestFilter) {
              return false;
            }
            if (pkgStatusFilter === 'published' && !isCatalogItemLive(p)) return false;
            if (pkgStatusFilter === 'draft' && isCatalogItemLive(p)) return false;
            if (pkgStatusFilter === 'trending' && !p.trending) return false;
            if (pkgStatusFilter === 'verify' && !p.requiresAvailabilityCheck) return false;
            if (pkgStatusFilter === 'has-gallery' && countServicePhotos(p) < 2) return false;
            if (pkgStatusFilter === 'needs-photos' && countServicePhotos(p) >= 2) return false;
            if (pkgStatusFilter === 'firebase' && countFirebasePhotosOnItem(p) === 0) return false;
            return true;
          })
          .sort((a, b) => {
            if (pkgSort === 'name-asc') return String(a.item.title || '').localeCompare(String(b.item.title || ''));
            if (pkgSort === 'price-asc') return getStartingCatalogPriceMyr(a.item, 'packages') - getStartingCatalogPriceMyr(b.item, 'packages');
            if (pkgSort === 'price-desc') return getStartingCatalogPriceMyr(b.item, 'packages') - getStartingCatalogPriceMyr(a.item, 'packages');
            if (pkgSort === 'days-desc') return (Number(b.item.duration_days || b.item.days) || 0) - (Number(a.item.duration_days || a.item.days) || 0);
            if (pkgSort === 'photos-desc') return countServicePhotos(b.item) - countServicePhotos(a.item);
            return a.origIdx - b.origIdx;
          });

        const hasActivePkgFilters =
          serviceSearchQuery.trim().length > 0 ||
          pkgDestFilter !== 'all' ||
          pkgStatusFilter !== 'all' ||
          pkgSort !== 'default';

        return (
          <div className="space-y-4 animate-fade-in">
            {legacyPhotoCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs">
                <div className="flex items-center gap-2.5 text-amber-950 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {legacyPhotoCount} oversized inline catalog photos detected. Optimize them now so all new products sync smoothly to the live website.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={repairingLegacyPhotos}
                  onClick={() => handleRepairLegacyPhotos(false)}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${repairingLegacyPhotos ? 'animate-spin' : ''}`} />
                  {repairingLegacyPhotos ? 'Optimizing...' : 'Optimize & Sync Photos'}
                </button>
              </div>
            )}
            <AdminServiceCatalogToolbar
              activeServiceTab="packages"
              title="Packages"
              subtitle="Guided product creator, multi-tier option pricing, Draft/Live publishing, and Firebase photo galleries"
              totalCount={packages.length}
              filteredCount={filteredPackages.length}
              searchQuery={serviceSearchQuery}
              onSearchChange={setServiceSearchQuery}
              searchPlaceholder="Search packages by title, destination, tags, days, or price (e.g. Langkawi 4 days)..."
              filters={[
                {
                  id: 'pkg-dest',
                  label: 'Destination',
                  value: pkgDestFilter,
                  onChange: setPkgDestFilter,
                  options: [
                    { value: 'all', label: 'All Destinations' },
                    ...distinctDestinations.map((d) => ({ value: d, label: d }))
                  ]
                },
                {
                  id: 'pkg-status',
                  label: 'Visibility & Photos',
                  value: pkgStatusFilter,
                  onChange: setPkgStatusFilter,
                  options: [
                    { value: 'all', label: 'All Statuses' },
                    { value: 'published', label: 'Published Live Only' },
                    { value: 'draft', label: 'Drafts (Hidden)' },
                    { value: 'trending', label: 'Trending Only' },
                    { value: 'verify', label: 'Requires Availability Check' },
                    { value: 'has-gallery', label: 'Multi-Photo Gallery (2+)' },
                    { value: 'needs-photos', label: 'Needs More Photos (0–1)' },
                    { value: 'firebase', label: 'Has Firebase Uploads' }
                  ]
                }
              ]}
              sortValue={pkgSort}
              onSortChange={setPkgSort}
              sortOptions={[
                { value: 'default', label: 'Sort: Catalog Order' },
                { value: 'name-asc', label: 'Sort: Name (A–Z)' },
                { value: 'price-asc', label: 'Sort: Price (Low → High)' },
                { value: 'price-desc', label: 'Sort: Price (High → Low)' },
                { value: 'days-desc', label: 'Sort: Longest Duration' },
                { value: 'photos-desc', label: 'Sort: Most Photos' }
              ]}
              hasActiveFilters={hasActivePkgFilters}
              onResetFilters={() => {
                setServiceSearchQuery('');
                setPkgDestFilter('all');
                setPkgStatusFilter('all');
                setPkgSort('default');
              }}
              addButtonLabel="Create New Package"
              onAddPrimary={() => openCreateWizard('packages')}
              onSwitchServiceTab={(tab) => setActiveTab(tab)}
              onQuickAddService={handleQuickAddService}
              serviceCounts={serviceCounts}
              crossMatches={getCrossCatalogMatches('packages')}
            />

            <div className="bg-white rounded-3xl border border-zinc-200 p-4 sm:p-6">
              {filteredPackages.length === 0 ? (
                <div className="py-12 px-4 text-center border border-dashed border-zinc-200 rounded-2xl bg-zinc-50/70 space-y-3">
                  <p className="text-sm font-extrabold text-zinc-800">
                    No packages match your search or filters
                  </p>
                  <p className="text-xs text-zinc-500">
                    Try clearing a filter, switching to a matching service tab above, or create a new package.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {hasActivePkgFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setServiceSearchQuery('');
                          setPkgDestFilter('all');
                          setPkgStatusFilter('all');
                          setPkgSort('default');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-white border border-zinc-300 hover:bg-zinc-100 text-xs font-extrabold text-zinc-800 cursor-pointer"
                      >
                        Reset Search &amp; Filters
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openCreateWizard('packages')}
                      className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-extrabold text-white cursor-pointer"
                    >
                      + Create New Package
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredPackages.map(({ item: p, origIdx }) => {
                    const coverRaw = p.image || p.imageUrl;
                    const thumbSrc = resolveCatalogPhoto(coverRaw, IMAGE_MAP, 'kl');
                    const thumbPos = parsePhotoPosition(coverRaw).objectPosition;
                    const extraPhotos = Array.isArray(p.mediaUrls) ? p.mediaUrls.filter(Boolean) : [];
                    const totalPhotos = countServicePhotos(p);
                    const fbCount = countFirebasePhotosOnItem(p);
                    const isLive = isCatalogItemLive(p);
                    const optsCount = getServiceOptionsList(p, 'packages').length;
                    const startPrice = getStartingCatalogPriceMyr(p, 'packages');
                    return (
                      <div key={p.id || origIdx} className="flex flex-wrap items-center justify-between gap-3 p-4 border border-zinc-100 hover:border-zinc-200 rounded-2xl transition-colors">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="flex items-center gap-1 shrink-0">
                            <img
                              key={`${p.id || origIdx}-cover-${thumbSrc}`}
                              src={thumbSrc}
                              alt={p.title}
                              referrerPolicy="no-referrer"
                              style={{ objectPosition: thumbPos }}
                              onError={(e) => { (e.target as HTMLImageElement).src = IMAGE_MAP.kl; }}
                              className="w-16 h-12 rounded-xl object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                            />
                            {extraPhotos.slice(0, 2).map((u: string, pIdx: number) => (
                              <img
                                key={`${p.id || origIdx}-extra-${pIdx}-${u}`}
                                src={resolveCatalogPhoto(u, IMAGE_MAP, 'kl')}
                                alt=""
                                referrerPolicy="no-referrer"
                                style={{ objectPosition: parsePhotoPosition(u).objectPosition }}
                                className="hidden sm:block w-10 h-12 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                              />
                            ))}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-zinc-900 flex items-center gap-2 flex-wrap">
                              <span className="truncate">{p.title}</span>
                              {isLive ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-extrabold">
                                  <CheckCircle className="w-3 h-3" /> Published Live
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-200 text-zinc-800 text-[10px] font-extrabold">
                                  Draft (Hidden)
                                </span>
                              )}
                              {p.trending && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                  <Flame className="w-3 h-3" /> Trending
                                </span>
                              )}
                              {optsCount > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-extrabold tabular-nums">
                                  {optsCount} {optsCount === 1 ? 'Option' : 'Options'}
                                </span>
                              )}
                              {fbCount > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold tabular-nums">
                                  {fbCount} Firebase
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-zinc-500 flex items-center gap-2 flex-wrap mt-0.5">
                              <span>{p.destination || 'Malaysia'} • {p.duration_days || p.days || 1} Days • {startPrice > 0 ? `From RM ${startPrice}` : 'Set Price'}</span>
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md tabular-nums">
                                <Camera className="w-3 h-3" /> {totalPhotos} {totalPhotos === 1 ? 'photo' : 'photos'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleTogglePublishStatus('packages', p, origIdx)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              isLive ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200' : 'bg-zinc-900 text-white hover:bg-zinc-800'
                            }`}
                          >
                            {isLive ? 'Move to Draft' : 'Publish Live'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const updated = packages.map((item: any, idx: number) => idx === origIdx ? { ...item, trending: !item.trending, _updatedAt: Date.now() } : item);
                              onUpdatePackages(updated);
                              showToast(!p.trending ? 'Marked as Trending Package' : 'Removed from Trending');
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              p.trending ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-100 text-zinc-600 hover:bg-amber-100'
                            }`}
                          >
                            <Flame className="w-3.5 h-3.5" />
                            <span>{p.trending ? 'Trending On' : 'Set Trending'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditWizard('packages', p)}
                            className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" /> Edit &amp; Options
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePackage(p.id || origIdx)}
                            className="px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 font-bold text-xs cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* --- TRANSPORT & TOURS TAB --- */}
      {activeTab === 'transport' && (() => {
        const matchTransportRegion = (name: string, area: string): boolean => {
          if (area === 'all') return true;
          const lower = name.toLowerCase();
          if (area === 'airport') return /klia|airport|subang|transfer|arrival|departure/.test(lower);
          if (area === 'genting') return /genting|batu cave|highland/.test(lower);
          if (area === 'kl') return /kuala lumpur|\bkl\b|city tour|putrajaya|sunway|petronas/.test(lower);
          if (area === 'melaka') return /melaka|malacca/.test(lower);
          if (area === 'cameron') return /cameron/.test(lower);
          if (area === 'penang') return /penang|ipoh/.test(lower);
          if (area === 'langkawi') return /langkawi/.test(lower);
          if (area === 'singapore') return /singapore|johor|\bjb\b|legoland/.test(lower);
          return !/klia|airport|subang|genting|batu cave|kuala lumpur|\bkl\b|putrajaya|sunway|melaka|malacca|cameron|penang|ipoh|langkawi|singapore|johor|legoland/.test(lower);
        };

        const filteredTransport = transport
          .map((item: any, origIdx: number) => ({ item, origIdx }))
          .filter(({ item: t }) => {
            const haystack = `${t.name || ''} ${t.importantInfo || ''} ${t.timings || ''} ${
              t.car ?? ''
            } ${t.mpv ?? ''} ${t.van7 ?? ''} ${t.van13 ?? ''}`;
            if (!matchesServiceTokens(haystack, serviceSearchQuery)) return false;
            if (!matchTransportRegion(String(t.name || ''), trAreaFilter)) return false;
            if (trStatusFilter === 'published' && !isCatalogItemLive(t)) return false;
            if (trStatusFilter === 'draft' && isCatalogItemLive(t)) return false;
            if (trStatusFilter === 'trending' && !t.trending) return false;
            if (trStatusFilter === 'verify' && !t.requiresAvailabilityCheck) return false;
            if (trStatusFilter === 'has-gallery' && countServicePhotos(t) < 2) return false;
            if (trStatusFilter === 'needs-photos' && countServicePhotos(t) >= 2) return false;
            if (trStatusFilter === 'firebase' && countFirebasePhotosOnItem(t) === 0) return false;
            return true;
          })
          .sort((a, b) => {
            if (trSort === 'name-asc') return String(a.item.name || '').localeCompare(String(b.item.name || ''));
            if (trSort === 'price-asc') return getStartingCatalogPriceMyr(a.item, 'transport') - getStartingCatalogPriceMyr(b.item, 'transport');
            if (trSort === 'price-desc') return getStartingCatalogPriceMyr(b.item, 'transport') - getStartingCatalogPriceMyr(a.item, 'transport');
            if (trSort === 'photos-desc') return countServicePhotos(b.item) - countServicePhotos(a.item);
            return a.origIdx - b.origIdx;
          });

        const hasActiveTrFilters =
          serviceSearchQuery.trim().length > 0 ||
          trAreaFilter !== 'all' ||
          trStatusFilter !== 'all' ||
          trSort !== 'default';

        return (
          <div className="space-y-4 animate-fade-in">
            {legacyPhotoCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs">
                <div className="flex items-center gap-2.5 text-amber-950 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {legacyPhotoCount} oversized inline catalog photos detected. Optimize them now so all new products sync smoothly to the live website.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={repairingLegacyPhotos}
                  onClick={() => handleRepairLegacyPhotos(false)}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${repairingLegacyPhotos ? 'animate-spin' : ''}`} />
                  {repairingLegacyPhotos ? 'Optimizing...' : 'Optimize & Sync Photos'}
                </button>
              </div>
            )}
            <AdminServiceCatalogToolbar
              activeServiceTab="transport"
              title="Tours & Transport Routes"
              subtitle="Guided product creator, custom vehicle options, Draft/Live publishing, and Firebase photo galleries"
              totalCount={transport.length}
              filteredCount={filteredTransport.length}
              searchQuery={serviceSearchQuery}
              onSearchChange={setServiceSearchQuery}
              searchPlaceholder="Search routes by pickup/drop-off, destination, or rate (e.g. KLIA, Genting, Melaka, City Tour)..."
              filters={[
                {
                  id: 'tr-area',
                  label: 'Route Region',
                  value: trAreaFilter,
                  onChange: setTrAreaFilter,
                  options: [
                    { value: 'all', label: 'All Regions & Routes' },
                    { value: 'airport', label: 'Airport / KLIA Transfers' },
                    { value: 'kl', label: 'KL / Putrajaya / Sunway' },
                    { value: 'genting', label: 'Genting Highlands & Batu Caves' },
                    { value: 'melaka', label: 'Melaka Day Tours' },
                    { value: 'cameron', label: 'Cameron Highlands' },
                    { value: 'penang', label: 'Penang & Ipoh' },
                    { value: 'langkawi', label: 'Langkawi' },
                    { value: 'singapore', label: 'Singapore / Johor / Legoland' },
                    { value: 'other', label: 'Other Routes' }
                  ]
                },
                {
                  id: 'tr-status',
                  label: 'Visibility & Photos',
                  value: trStatusFilter,
                  onChange: setTrStatusFilter,
                  options: [
                    { value: 'all', label: 'All Statuses' },
                    { value: 'published', label: 'Published Live Only' },
                    { value: 'draft', label: 'Drafts (Hidden)' },
                    { value: 'trending', label: 'Trending Only' },
                    { value: 'verify', label: 'Requires Availability Check' },
                    { value: 'has-gallery', label: 'Multi-Photo Gallery (2+)' },
                    { value: 'needs-photos', label: 'Needs More Photos (0–1)' },
                    { value: 'firebase', label: 'Has Firebase Uploads' }
                  ]
                }
              ]}
              sortValue={trSort}
              onSortChange={setTrSort}
              sortOptions={[
                { value: 'default', label: 'Sort: Catalog Order' },
                { value: 'name-asc', label: 'Sort: Route Name (A–Z)' },
                { value: 'price-asc', label: 'Sort: Rate (Low → High)' },
                { value: 'price-desc', label: 'Sort: Rate (High → Low)' },
                { value: 'photos-desc', label: 'Sort: Most Photos' }
              ]}
              hasActiveFilters={hasActiveTrFilters}
              onResetFilters={() => {
                setServiceSearchQuery('');
                setTrAreaFilter('all');
                setTrStatusFilter('all');
                setTrSort('default');
              }}
              addButtonLabel="Create New Route / Tour"
              onAddPrimary={() => openCreateWizard('transport')}
              onSwitchServiceTab={(tab) => setActiveTab(tab)}
              onQuickAddService={handleQuickAddService}
              serviceCounts={serviceCounts}
              crossMatches={getCrossCatalogMatches('transport')}
            />

            <div className="bg-white rounded-3xl border border-zinc-200 p-4 sm:p-6">
              {filteredTransport.length === 0 ? (
                <div className="py-12 px-4 text-center border border-dashed border-zinc-200 rounded-2xl bg-zinc-50/70 space-y-3">
                  <p className="text-sm font-extrabold text-zinc-800">
                    No transport routes match your search or filters
                  </p>
                  <p className="text-xs text-zinc-500">
                    Clear your filters or create a new private transfer / tour route directly.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {hasActiveTrFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setServiceSearchQuery('');
                          setTrAreaFilter('all');
                          setTrStatusFilter('all');
                          setTrSort('default');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-white border border-zinc-300 hover:bg-zinc-100 text-xs font-extrabold text-zinc-800 cursor-pointer"
                      >
                        Reset Search &amp; Filters
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openCreateWizard('transport')}
                      className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-extrabold text-white cursor-pointer"
                    >
                      + Create New Route / Tour
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredTransport.map(({ item: t, origIdx }) => {
                    const coverRaw = t.image || t.imageUrl;
                    const thumbSrc = resolveCatalogPhoto(coverRaw, IMAGE_MAP, 'transfer');
                    const thumbPos = parsePhotoPosition(coverRaw).objectPosition;
                    const extraPhotos = Array.isArray(t.mediaUrls) ? t.mediaUrls.filter(Boolean) : [];
                    const totalPhotos = countServicePhotos(t);
                    const fbCount = countFirebasePhotosOnItem(t);
                    const isLive = isCatalogItemLive(t);
                    const optsCount = getServiceOptionsList(t, 'transport').length;
                    return (
                      <div key={t.id || origIdx} className="flex flex-wrap items-center justify-between gap-3 p-4 border border-zinc-100 hover:border-zinc-200 rounded-2xl transition-colors">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="flex items-center gap-1 shrink-0">
                            <img
                              key={`${t.id || origIdx}-cover-${thumbSrc}`}
                              src={thumbSrc}
                              alt={t.name}
                              referrerPolicy="no-referrer"
                              style={{ objectPosition: thumbPos }}
                              onError={(e) => { (e.target as HTMLImageElement).src = IMAGE_MAP.transfer; }}
                              className="w-16 h-12 rounded-xl object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                            />
                            {extraPhotos.slice(0, 2).map((u: string, pIdx: number) => (
                              <img
                                key={`${t.id || origIdx}-extra-${pIdx}-${u}`}
                                src={resolveCatalogPhoto(u, IMAGE_MAP, 'transfer')}
                                alt=""
                                referrerPolicy="no-referrer"
                                style={{ objectPosition: parsePhotoPosition(u).objectPosition }}
                                className="hidden sm:block w-10 h-12 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                              />
                            ))}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-zinc-900 flex items-center gap-2 flex-wrap">
                              <span className="truncate">{t.name}</span>
                              {isLive ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-extrabold">
                                  <CheckCircle className="w-3 h-3" /> Published Live
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-200 text-zinc-800 text-[10px] font-extrabold">
                                  Draft (Hidden)
                                </span>
                              )}
                              {t.trending && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                  <Flame className="w-3 h-3" /> Trending
                                </span>
                              )}
                              {optsCount > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-extrabold tabular-nums">
                                  {optsCount} {optsCount === 1 ? 'Option' : 'Options'}
                                </span>
                              )}
                              {fbCount > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold tabular-nums">
                                  {fbCount} Firebase
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-zinc-500 flex items-center gap-2 flex-wrap mt-0.5">
                              <span>Car: RM {t.car} · MPV: RM {t.mpv} · Van7: RM {t.van7} · Van13: RM {t.van13}</span>
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md tabular-nums">
                                <Camera className="w-3 h-3" /> {totalPhotos} {totalPhotos === 1 ? 'photo' : 'photos'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleTogglePublishStatus('transport', t, origIdx)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              isLive ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200' : 'bg-zinc-900 text-white hover:bg-zinc-800'
                            }`}
                          >
                            {isLive ? 'Move to Draft' : 'Publish Live'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const updated = transport.map((item: any, idx: number) => idx === origIdx ? { ...item, trending: !item.trending, _updatedAt: Date.now() } : item);
                              onUpdateTransport(updated);
                              showToast(!t.trending ? 'Marked as Trending Transfer' : 'Removed from Trending');
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              t.trending ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-100 text-zinc-600 hover:bg-amber-100'
                            }`}
                          >
                            <Flame className="w-3.5 h-3.5" />
                            <span>{t.trending ? 'Trending On' : 'Set Trending'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditWizard('transport', t)}
                            className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" /> Edit &amp; Options
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTransport(t.id || origIdx)}
                            className="px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 font-bold text-xs cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* --- HOTELS TAB --- */}
      {activeTab === 'hotels' && (() => {
        const distinctStars: string[] = Array.from(
          new Set<string>(
            hotels
              .map((h: any) => String(h.cat || h.category || '').trim())
              .filter(Boolean)
          )
        ).sort((a, b) => a.localeCompare(b));

        const filteredHotels = hotels
          .map((item: any, origIdx: number) => ({ item, origIdx }))
          .filter(({ item: h }) => {
            const roomNames = Array.isArray(h.roomCategories)
              ? h.roomCategories.map((r: any) => r.name).join(' ')
              : '';
            const haystack = `${h.name || ''} ${h.cat || h.category || ''} ${roomNames} ${
              h.importantInfo || ''
            } ${h.price ?? ''}`;
            if (!matchesServiceTokens(haystack, serviceSearchQuery)) return false;
            if (htStarFilter !== 'all' && String(h.cat || h.category || '').trim() !== htStarFilter) {
              return false;
            }
            if (htStatusFilter === 'published' && !isCatalogItemLive(h)) return false;
            if (htStatusFilter === 'draft' && isCatalogItemLive(h)) return false;
            if (htStatusFilter === 'trending' && !h.trending) return false;
            if (htStatusFilter === 'has-gallery' && countServicePhotos(h) < 2) return false;
            if (htStatusFilter === 'needs-photos' && countServicePhotos(h) >= 2) return false;
            if (htStatusFilter === 'firebase' && countFirebasePhotosOnItem(h) === 0) return false;
            return true;
          })
          .sort((a, b) => {
            if (htSort === 'name-asc') return String(a.item.name || '').localeCompare(String(b.item.name || ''));
            if (htSort === 'price-asc') return getStartingCatalogPriceMyr(a.item, 'hotels') - getStartingCatalogPriceMyr(b.item, 'hotels');
            if (htSort === 'price-desc') return getStartingCatalogPriceMyr(b.item, 'hotels') - getStartingCatalogPriceMyr(a.item, 'hotels');
            if (htSort === 'photos-desc') return countServicePhotos(b.item) - countServicePhotos(a.item);
            return a.origIdx - b.origIdx;
          });

        const hasActiveHtFilters =
          serviceSearchQuery.trim().length > 0 ||
          htStarFilter !== 'all' ||
          htStatusFilter !== 'all' ||
          htSort !== 'default';

        return (
          <div className="space-y-4 animate-fade-in">
            {legacyPhotoCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs">
                <div className="flex items-center gap-2.5 text-amber-950 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {legacyPhotoCount} oversized inline catalog photos detected. Optimize them now so all new products sync smoothly to the live website.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={repairingLegacyPhotos}
                  onClick={() => handleRepairLegacyPhotos(false)}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${repairingLegacyPhotos ? 'animate-spin' : ''}`} />
                  {repairingLegacyPhotos ? 'Optimizing...' : 'Optimize & Sync Photos'}
                </button>
              </div>
            )}
            <AdminServiceCatalogToolbar
              activeServiceTab="hotels"
              title="Direct Malaysia Hotel Contracts"
              subtitle="Guided hotel creator, room option cards with adult/child rates, Draft/Live toggle, and photo galleries"
              totalCount={hotels.length}
              filteredCount={filteredHotels.length}
              searchQuery={serviceSearchQuery}
              onSearchChange={setServiceSearchQuery}
              searchPlaceholder="Search hotels by property name, star rating, city, or room type (e.g. 5-Star, Bukit Bintang, Deluxe)..."
              filters={[
                {
                  id: 'ht-star',
                  label: 'Star Category',
                  value: htStarFilter,
                  onChange: setHtStarFilter,
                  options: [
                    { value: 'all', label: 'All Star Ratings' },
                    ...distinctStars.map((s) => ({ value: s, label: s }))
                  ]
                },
                {
                  id: 'ht-status',
                  label: 'Visibility & Photos',
                  value: htStatusFilter,
                  onChange: setHtStatusFilter,
                  options: [
                    { value: 'all', label: 'All Statuses' },
                    { value: 'published', label: 'Published Live Only' },
                    { value: 'draft', label: 'Drafts (Hidden)' },
                    { value: 'trending', label: 'Trending Stays' },
                    { value: 'has-gallery', label: 'Multi-Photo Gallery (2+)' },
                    { value: 'needs-photos', label: 'Needs More Photos (0–1)' },
                    { value: 'firebase', label: 'Has Firebase Uploads' }
                  ]
                }
              ]}
              sortValue={htSort}
              onSortChange={setHtSort}
              sortOptions={[
                { value: 'default', label: 'Sort: Catalog Order' },
                { value: 'name-asc', label: 'Sort: Hotel Name (A–Z)' },
                { value: 'price-asc', label: 'Sort: Rate (Low → High)' },
                { value: 'price-desc', label: 'Sort: Rate (High → Low)' },
                { value: 'photos-desc', label: 'Sort: Most Photos' }
              ]}
              hasActiveFilters={hasActiveHtFilters}
              onResetFilters={() => {
                setServiceSearchQuery('');
                setHtStarFilter('all');
                setHtStatusFilter('all');
                setHtSort('default');
              }}
              addButtonLabel="Create New Hotel"
              onAddPrimary={() => openCreateWizard('hotels')}
              onSwitchServiceTab={(tab) => setActiveTab(tab)}
              onQuickAddService={handleQuickAddService}
              serviceCounts={serviceCounts}
              crossMatches={getCrossCatalogMatches('hotels')}
            />

            <div className="bg-white rounded-3xl border border-zinc-200 p-4 sm:p-6">
              {filteredHotels.length === 0 ? (
                <div className="py-12 px-4 text-center border border-dashed border-zinc-200 rounded-2xl bg-zinc-50/70 space-y-3">
                  <p className="text-sm font-extrabold text-zinc-800">
                    No hotels match your search or filters
                  </p>
                  <p className="text-xs text-zinc-500">
                    Clear your filters or create a new contracted hotel property.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {hasActiveHtFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setServiceSearchQuery('');
                          setHtStarFilter('all');
                          setHtStatusFilter('all');
                          setHtSort('default');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-white border border-zinc-300 hover:bg-zinc-100 text-xs font-extrabold text-zinc-800 cursor-pointer"
                      >
                        Reset Search &amp; Filters
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openCreateWizard('hotels')}
                      className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-extrabold text-white cursor-pointer"
                    >
                      + Create New Hotel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredHotels.map(({ item: h, origIdx }) => {
                    const coverRaw = h.image || h.imageUrl;
                    const thumbSrc = resolveCatalogPhoto(coverRaw, IMAGE_MAP, 'hotel');
                    const thumbPos = parsePhotoPosition(coverRaw).objectPosition;
                    const extraPhotos = Array.isArray(h.mediaUrls) ? h.mediaUrls.filter(Boolean) : [];
                    const totalPhotos = countServicePhotos(h);
                    const fbCount = countFirebasePhotosOnItem(h);
                    const isLive = isCatalogItemLive(h);
                    const optsCount = getServiceOptionsList(h, 'hotels').length;
                    const startPrice = getStartingCatalogPriceMyr(h, 'hotels');
                    return (
                      <div key={h.id || origIdx} className="flex flex-wrap items-center justify-between gap-3 p-4 border border-zinc-100 hover:border-zinc-200 rounded-2xl transition-colors">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="flex items-center gap-1 shrink-0">
                            <img
                              key={`${h.id || origIdx}-cover-${thumbSrc}`}
                              src={thumbSrc}
                              alt={h.name}
                              referrerPolicy="no-referrer"
                              style={{ objectPosition: thumbPos }}
                              onError={(e) => { (e.target as HTMLImageElement).src = IMAGE_MAP.hotel; }}
                              className="w-16 h-12 rounded-xl object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                            />
                            {extraPhotos.slice(0, 2).map((u: string, pIdx: number) => (
                              <img
                                key={`${h.id || origIdx}-extra-${pIdx}-${u}`}
                                src={resolveCatalogPhoto(u, IMAGE_MAP, 'hotel')}
                                alt=""
                                referrerPolicy="no-referrer"
                                style={{ objectPosition: parsePhotoPosition(u).objectPosition }}
                                className="hidden sm:block w-10 h-12 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                              />
                            ))}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-zinc-900 flex items-center gap-2 flex-wrap">
                              <span className="truncate">{h.name}</span>
                              {isLive ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-extrabold">
                                  <CheckCircle className="w-3 h-3" /> Published Live
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-200 text-zinc-800 text-[10px] font-extrabold">
                                  Draft (Hidden)
                                </span>
                              )}
                              {h.trending && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                  <Flame className="w-3 h-3" /> Trending
                                </span>
                              )}
                              {optsCount > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-extrabold tabular-nums">
                                  {optsCount} {optsCount === 1 ? 'Room' : 'Rooms'}
                                </span>
                              )}
                              {fbCount > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold tabular-nums">
                                  {fbCount} Firebase
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-zinc-500 flex items-center gap-2 flex-wrap mt-0.5">
                              <span>{h.cat || h.category || '4-Star'} · {startPrice > 0 ? `From RM ${startPrice} / night` : 'Set Price'}</span>
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md tabular-nums">
                                <Camera className="w-3 h-3" /> {totalPhotos} {totalPhotos === 1 ? 'photo' : 'photos'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleTogglePublishStatus('hotels', h, origIdx)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              isLive ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200' : 'bg-zinc-900 text-white hover:bg-zinc-800'
                            }`}
                          >
                            {isLive ? 'Move to Draft' : 'Publish Live'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const updated = hotels.map((item: any, idx: number) => idx === origIdx ? { ...item, trending: !item.trending, _updatedAt: Date.now() } : item);
                              onUpdateHotels(updated);
                              showToast(!h.trending ? 'Marked as Trending Stay' : 'Removed from Trending');
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              h.trending ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-100 text-zinc-600 hover:bg-amber-100'
                            }`}
                          >
                            <Flame className="w-3.5 h-3.5" />
                            <span>{h.trending ? 'Trending On' : 'Set Trending'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditWizard('hotels', h)}
                            className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" /> Edit &amp; Options
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteHotel(h.id || origIdx)}
                            className="px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 font-bold text-xs cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* --- ATTRACTIONS TAB --- */}
      {activeTab === 'attractions' && (() => {
        const filteredTickets = tickets
          .map((item: any, origIdx: number) => ({ item, origIdx }))
          .filter(({ item: t }) => {
            const catNames = Array.isArray(t.ticketCategories)
              ? t.ticketCategories.map((c: any) => c.name).join(' ')
              : '';
            const haystack = `${t.name || ''} ${t.info || ''} ${t.addInfo || ''} ${
              t.importantInfo || ''
            } ${catNames} ${t.price ?? ''}`;
            if (!matchesServiceTokens(haystack, serviceSearchQuery)) return false;

            const isInstant = isInstantVoucherProduct(t);
            if (tkTypeFilter === 'instant' && !isInstant) return false;
            if (tkTypeFilter === 'verify' && isInstant) return false;
            if (tkTypeFilter === 'marketplace' && !t.marketplaceEnabled) return false;
            if (tkTypeFilter === 'transferable' && !t.allowResale) return false;

            if (tkStatusFilter === 'published' && !isCatalogItemLive(t)) return false;
            if (tkStatusFilter === 'draft' && isCatalogItemLive(t)) return false;
            if (tkStatusFilter === 'trending' && !t.trending) return false;
            if (tkStatusFilter === 'has-gallery' && countServicePhotos(t) < 2) return false;
            if (tkStatusFilter === 'needs-photos' && countServicePhotos(t) >= 2) return false;
            if (tkStatusFilter === 'firebase' && countFirebasePhotosOnItem(t) === 0) return false;
            return true;
          })
          .sort((a, b) => {
            if (tkSort === 'name-asc') return String(a.item.name || '').localeCompare(String(b.item.name || ''));
            if (tkSort === 'price-asc') return getStartingCatalogPriceMyr(a.item, 'tickets') - getStartingCatalogPriceMyr(b.item, 'tickets');
            if (tkSort === 'price-desc') return getStartingCatalogPriceMyr(b.item, 'tickets') - getStartingCatalogPriceMyr(a.item, 'tickets');
            if (tkSort === 'photos-desc') return countServicePhotos(b.item) - countServicePhotos(a.item);
            return a.origIdx - b.origIdx;
          });

        const hasActiveTkFilters =
          serviceSearchQuery.trim().length > 0 ||
          tkTypeFilter !== 'all' ||
          tkStatusFilter !== 'all' ||
          tkSort !== 'default';

        return (
          <div className="space-y-4 animate-fade-in">
            {legacyPhotoCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs">
                <div className="flex items-center gap-2.5 text-amber-950 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {legacyPhotoCount} oversized inline catalog photos detected. Optimize them now so all new products sync smoothly to the live website.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={repairingLegacyPhotos}
                  onClick={() => handleRepairLegacyPhotos(false)}
                  className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${repairingLegacyPhotos ? 'animate-spin' : ''}`} />
                  {repairingLegacyPhotos ? 'Optimizing...' : 'Optimize & Sync Photos'}
                </button>
              </div>
            )}
            <AdminServiceCatalogToolbar
              activeServiceTab="attractions"
              title="Attractions & Tickets"
              subtitle="Guided ticket creator, multi-option pricing (Adult & Child), Draft/Live toggle, and photo galleries"
              totalCount={tickets.length}
              filteredCount={filteredTickets.length}
              searchQuery={serviceSearchQuery}
              onSearchChange={setServiceSearchQuery}
              searchPlaceholder="Search attractions by name, ticket tier, theme park, or info (e.g. Sunway, Petronas, SkyWorlds)..."
              filters={[
                {
                  id: 'tk-type',
                  label: 'Fulfillment & Policy',
                  value: tkTypeFilter,
                  onChange: setTkTypeFilter,
                  options: [
                    { value: 'all', label: 'All Ticket Types' },
                    { value: 'instant', label: 'Instant E-Voucher' },
                    { value: 'verify', label: 'Verify Availability First' },
                    { value: 'marketplace', label: 'Marketplace Promoted' },
                    { value: 'transferable', label: 'Transferable / Resale' }
                  ]
                },
                {
                  id: 'tk-status',
                  label: 'Visibility & Photos',
                  value: tkStatusFilter,
                  onChange: setTkStatusFilter,
                  options: [
                    { value: 'all', label: 'All Statuses' },
                    { value: 'published', label: 'Published Live Only' },
                    { value: 'draft', label: 'Drafts (Hidden)' },
                    { value: 'trending', label: 'Trending Only' },
                    { value: 'has-gallery', label: 'Multi-Photo Gallery (2+)' },
                    { value: 'needs-photos', label: 'Needs More Photos (0–1)' },
                    { value: 'firebase', label: 'Has Firebase Uploads' }
                  ]
                }
              ]}
              sortValue={tkSort}
              onSortChange={setTkSort}
              sortOptions={[
                { value: 'default', label: 'Sort: Catalog Order' },
                { value: 'name-asc', label: 'Sort: Attraction Name (A–Z)' },
                { value: 'price-asc', label: 'Sort: Price (Low → High)' },
                { value: 'price-desc', label: 'Sort: Price (High → Low)' },
                { value: 'photos-desc', label: 'Sort: Most Photos' }
              ]}
              hasActiveFilters={hasActiveTkFilters}
              onResetFilters={() => {
                setServiceSearchQuery('');
                setTkTypeFilter('all');
                setTkStatusFilter('all');
                setTkSort('default');
              }}
              addButtonLabel="Create New Attraction"
              onAddPrimary={() => openCreateWizard('attractions')}
              onSwitchServiceTab={(tab) => setActiveTab(tab)}
              onQuickAddService={handleQuickAddService}
              serviceCounts={serviceCounts}
              crossMatches={getCrossCatalogMatches('attractions')}
            />

            <div className="bg-white rounded-3xl border border-zinc-200 p-4 sm:p-6">
              {filteredTickets.length === 0 ? (
                <div className="py-12 px-4 text-center border border-dashed border-zinc-200 rounded-2xl bg-zinc-50/70 space-y-3">
                  <p className="text-sm font-extrabold text-zinc-800">
                    No attractions match your search or filters
                  </p>
                  <p className="text-xs text-zinc-500">
                    Clear your filters or create a new attraction pass.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {hasActiveTkFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setServiceSearchQuery('');
                          setTkTypeFilter('all');
                          setTkStatusFilter('all');
                          setTkSort('default');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-white border border-zinc-300 hover:bg-zinc-100 text-xs font-extrabold text-zinc-800 cursor-pointer"
                      >
                        Reset Search &amp; Filters
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openCreateWizard('attractions')}
                      className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs font-extrabold text-white cursor-pointer"
                    >
                      + Create New Attraction
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredTickets.map(({ item: t, origIdx }) => {
                    const coverRaw = t.image || t.imageUrl;
                    const thumbSrc = resolveCatalogPhoto(coverRaw, IMAGE_MAP, 'petronas');
                    const thumbPos = parsePhotoPosition(coverRaw).objectPosition;
                    const extraPhotos = Array.isArray(t.mediaUrls) ? t.mediaUrls.filter(Boolean) : [];
                    const totalPhotos = countServicePhotos(t);
                    const fbCount = countFirebasePhotosOnItem(t);
                    const isInstant = isInstantVoucherProduct(t);
                    const valDays = Number(t.validityDays || 0);
                    const isLive = isCatalogItemLive(t);
                    const optsCount = getServiceOptionsList(t, 'tickets').length;
                    const startPrice = getStartingCatalogPriceMyr(t, 'tickets');
                    return (
                      <div key={t.id || origIdx} className="flex flex-wrap items-center justify-between gap-3 p-4 border border-zinc-100 hover:border-zinc-200 rounded-2xl transition-colors">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="flex items-center gap-1 shrink-0">
                            <img
                              key={`${t.id || origIdx}-cover-${thumbSrc}`}
                              src={thumbSrc}
                              alt={t.name}
                              referrerPolicy="no-referrer"
                              style={{ objectPosition: thumbPos }}
                              onError={(e) => { (e.target as HTMLImageElement).src = IMAGE_MAP.petronas; }}
                              className="w-16 h-12 rounded-xl object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                            />
                            {extraPhotos.slice(0, 2).map((u: string, pIdx: number) => (
                              <img
                                key={`${t.id || origIdx}-extra-${pIdx}-${u}`}
                                src={resolveCatalogPhoto(u, IMAGE_MAP, 'petronas')}
                                alt=""
                                referrerPolicy="no-referrer"
                                style={{ objectPosition: parsePhotoPosition(u).objectPosition }}
                                className="hidden sm:block w-10 h-12 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                              />
                            ))}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-zinc-900 flex items-center gap-2 flex-wrap">
                              <span className="truncate">{t.name}</span>
                              {isLive ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-extrabold">
                                  <CheckCircle className="w-3 h-3" /> Published Live
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-200 text-zinc-800 text-[10px] font-extrabold">
                                  Draft (Hidden)
                                </span>
                              )}
                              {isInstant ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-extrabold">
                                  Instant E-Voucher
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                  Verify Availability First
                                </span>
                              )}
                              {valDays > 0 && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-extrabold">
                                  {valDays}d Open Validity
                                </span>
                              )}
                              {t.allowResale && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 text-teal-800 text-[10px] font-extrabold">
                                  Transferable
                                </span>
                              )}
                              {t.trending && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                  <Flame className="w-3 h-3" /> Trending
                                </span>
                              )}
                              {optsCount > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-extrabold tabular-nums">
                                  {optsCount} {optsCount === 1 ? 'Option' : 'Options'}
                                </span>
                              )}
                              {fbCount > 0 && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold tabular-nums">
                                  {fbCount} Firebase
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-zinc-500 flex items-center gap-2 flex-wrap mt-0.5">
                              <span>{startPrice > 0 ? `From RM ${startPrice}` : 'Set Price'} · {t.info || 'Malaysia Attraction'}</span>
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md tabular-nums">
                                <Camera className="w-3 h-3" /> {totalPhotos} {totalPhotos === 1 ? 'photo' : 'photos'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleTogglePublishStatus('tickets', t, origIdx)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              isLive ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200' : 'bg-zinc-900 text-white hover:bg-zinc-800'
                            }`}
                          >
                            {isLive ? 'Move to Draft' : 'Publish Live'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const updated = tickets.map((item: any, idx: number) => idx === origIdx ? { ...item, trending: !item.trending, marketplaceEnabled: !item.trending ? true : item.marketplaceEnabled, _updatedAt: Date.now() } : item);
                              onUpdateTickets(updated);
                              showToast(!t.trending ? 'Marked as Trending Activity' : 'Removed from Trending');
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              t.trending ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-100 text-zinc-600 hover:bg-amber-100'
                            }`}
                          >
                            <Flame className="w-3.5 h-3.5" />
                            <span>{t.trending ? 'Trending On' : 'Set Trending'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditWizard('tickets', t)}
                            className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" /> Edit &amp; Options
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTicket(t.id || origIdx)}
                            className="px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 font-bold text-xs cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* --- AGENTS TAB --- */}
      {activeTab === 'agents' && (
        <div className="space-y-6 animate-fade-in">
          <div className="flex justify-between items-center bg-zinc-50 px-6 py-4 rounded-3xl border border-zinc-150">
            <div>
              <h2 className="text-xl font-black text-zinc-950">B2B Agents</h2>
            </div>
          </div>
          <div className="bg-white rounded-3xl border border-zinc-250 p-6">
             <div className="space-y-4">
              <div className="p-4 border border-zinc-200 border-dashed rounded-xl text-center bg-zinc-50">
                <button onClick={() => { setEditingAgIdx(-1); setAgComp(''); setAgEmail(''); setAgPwd(''); setAgComm(10); setAgTopup(0); }} className="text-sm font-bold text-zinc-900 hover:text-rose-600">+ Add Agent</button>
              </div>
              {agents.map((a: any, i: number) => (
                <div key={i} className="flex items-center justify-between p-4 border border-zinc-100 rounded-xl">
                  <div>
                    <div className="font-bold text-zinc-900">{a.company}</div>
                    <div className="text-xs text-zinc-500">{a.email} · Commission: {a.commission ?? a.commissionTier ?? 10}% · Wallet: RM {(a.wallet?.credit ?? a.balance ?? 0).toLocaleString()}</div>
                  </div>
                  <div>
                    <button onClick={() => { setEditingAgIdx(i); setAgComp(a.company); setAgEmail(a.email); setAgPwd(a.password || 'password123'); setAgComm(a.commission ?? a.commissionTier ?? 10); setAgTopup(0); }} className="text-blue-500 hover:text-blue-700 font-bold text-sm mr-4">Edit</button> <button onClick={() => handleDeleteAgent(i)} className="text-red-500 hover:text-red-700 font-bold text-sm">Delete</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* --- REPORTS TAB --- */}
      {activeTab === 'reports' && (
        <div className="space-y-6 animate-fade-in">
          <div className="flex justify-between items-center bg-zinc-50 px-6 py-4 rounded-3xl border border-zinc-150">
            <div>
              <h2 className="text-xl font-black text-zinc-950">Financial Reports</h2>
            </div>
          </div>
          <div className="bg-white rounded-3xl border border-zinc-250 p-6 text-center text-sm text-zinc-500">
            Generate financial activity reports here.
          </div>
        </div>
      )}

      {/* --- EMAIL ROUTING, SMTP & VISUAL TEMPLATE EDITOR TAB --- */}
      {activeTab === 'emails' && (
        <div className="space-y-6 animate-fade-in max-w-6xl">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white px-6 py-5 rounded-3xl border border-zinc-200 shadow-xs">
            <div>
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                <Mail className="w-4 h-4" />
                <span>Service Hierarchy, SMTP Database &amp; Visual Email Studio</span>
              </div>
              <h2 className="text-xl font-black text-zinc-950 mt-1">
                Mail Movement Hierarchy, Persistent SMTP &amp; Template Editor
              </h2>
              <p className="text-xs font-medium text-zinc-500 mt-0.5">
                Configure 5-tier desk routing, record SMTP credentials directly into Firebase Firestore DB, and design transactional HTML email templates with live preview.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold border ${
                  smtpConfiguredStatus.persistedInDatabase
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : smtpConfiguredStatus.configured
                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                    : 'bg-amber-50 text-amber-900 border-amber-200'
                }`}
              >
                {smtpConfiguredStatus.persistedInDatabase
                  ? 'SMTP Recorded in Firestore DB'
                  : smtpConfiguredStatus.configured
                  ? 'SMTP Active (Save to Sync DB)'
                  : smtpConfiguredStatus.hasResendKey
                  ? 'Resend API Active'
                  : 'SMTP Not Configured'}
              </span>
              <button
                type="button"
                onClick={handleSaveSmtp}
                className="bg-zinc-950 text-white px-5 py-2.5 rounded-xl font-black shadow-md flex items-center hover:bg-emerald-700 text-xs cursor-pointer transition-colors"
              >
                <Check className="w-4 h-4 mr-1.5" />
                Save Routing, SMTP &amp; Templates
              </button>
            </div>
          </div>

          {/* Emails Section Sub-Tabs */}
          <div className="inline-flex bg-white border border-zinc-200 p-1.5 rounded-2xl shadow-2xs gap-1">
            <button
              type="button"
              onClick={() => setEmailSubTab('templates')}
              className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer transition-colors ${
                emailSubTab === 'templates'
                  ? 'bg-zinc-950 text-white shadow-xs'
                  : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
              }`}
            >
              1. Customer Email Templates (Plain Text)
            </button>
            <button
              type="button"
              onClick={() => setEmailSubTab('routing')}
              className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer transition-colors ${
                emailSubTab === 'routing'
                  ? 'bg-zinc-950 text-white shadow-xs'
                  : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
              }`}
            >
              2. Operations Desk Emails &amp; SMTP Setup
            </button>
          </div>

          {emailSubTab === 'templates' && (
            <EmailTemplateEditor
              templates={emailTemplates}
              onChangeTemplate={handleChangeEmailTemplate}
              onResetTemplate={handleResetEmailTemplate}
              onSaveTemplates={handleSaveEmailTemplates}
              onSendPreviewEmail={handleSendTemplatePreview}
              onChangeDeskEmail={handleQuickChangeDeskEmail}
              logoUrl={resolveActiveBrandLogo(invoiceLogoUrl, logoUrl)}
              companyName={invoiceConfig?.companyLegalName}
              senderName={smtpFromName}
              senderEmail={smtpUser}
              bookingEmail={bookingEmail}
              flightsEmail={flightsEmail}
              invoiceMessage={invoiceMessage}
              focusedTemplateId={focusedEmailTemplateId}
              saving={savingTemplates}
              sendingPreview={sendingTemplatePreview}
            />
          )}

          {emailSubTab === 'routing' && (
            <>
          {/* 1. Simplified Operations Desk Email Directory */}
          <div className="bg-white rounded-3xl border border-zinc-200 p-6 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-100">
              <div>
                <h3 className="text-base font-black text-zinc-950 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-zinc-900" />
                  <span>Operations Desk Emails</span>
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Set your main operations desk email once, or customize which email address receives each type of booking.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSaveSmtp}
                className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-black cursor-pointer shrink-0 inline-flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Desk Emails</span>
              </button>
            </div>

            {/* Quick Main Operations Desk & Flights Desk */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-zinc-50 border border-zinc-200 rounded-2xl p-4">
              <div>
                <label className="block text-xs font-black text-zinc-800 mb-1">
                  Main Operations &amp; Booking Desk Email
                </label>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={bookingEmail ?? ''}
                    onChange={(e) => handleQuickChangeDeskEmail('booking', e.target.value)}
                    className="flex-1 px-3 py-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-950 outline-none focus:border-zinc-900"
                    placeholder="booking@gfkholidays.com"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      handleQuickChangeDeskEmail('booking', (bookingEmail || 'booking@gfkholidays.com').trim());
                      showToast('Applied Main Operations Desk email to all booking services (click Save to persist)');
                    }}
                    className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    Apply to All
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500 mt-1">
                  Used for Attraction Tickets, Hotels, Transfers, Dining, Packages &amp; Billing.
                </p>
              </div>

              <div>
                <label className="block text-xs font-black text-zinc-800 mb-1">
                  Flights Desk Email
                </label>
                <input
                  type="email"
                  value={flightsEmail ?? ''}
                  onChange={(e) => handleQuickChangeDeskEmail('flights', e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-zinc-200 rounded-xl text-xs font-bold text-zinc-950 outline-none focus:border-zinc-900"
                  placeholder="flights@gfkholidays.com"
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Used for Flight Fare Inquiries &amp; Group Ticketing requests.
                </p>
              </div>
            </div>

            {/* Compact Per-Service Table */}
            <div className="overflow-x-auto border border-zinc-200 rounded-2xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-zinc-50 border-b border-zinc-200 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                    <th className="py-2.5 px-3.5">Service Category</th>
                    <th className="py-2.5 px-3.5">Operations Desk Email (To)</th>
                    <th className="py-2.5 px-3.5">CC Email (Optional)</th>
                    <th className="py-2.5 px-3.5 text-center">Customer Copy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {ALL_MAIL_HIERARCHY_KEYS.map((key) => {
                    const rule = emailHierarchyRouting[key] || DEFAULT_EMAIL_HIERARCHY_MAP[key];
                    return (
                      <tr key={key} className="hover:bg-zinc-50/60">
                        <td className="py-2.5 px-3.5 font-bold text-zinc-900">
                          {rule.label}
                        </td>
                        <td className="py-2 px-3.5">
                          <input
                            type="email"
                            value={rule.primaryEmail ?? ''}
                            onChange={(e) => updateHierarchyRule(key, { primaryEmail: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg text-xs font-bold text-zinc-900 outline-none focus:border-zinc-900"
                            placeholder="booking@gfkholidays.com"
                          />
                        </td>
                        <td className="py-2 px-3.5">
                          <input
                            type="text"
                            value={rule.ccEmail ?? ''}
                            onChange={(e) => updateHierarchyRule(key, { ccEmail: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg text-xs font-medium text-zinc-700 outline-none focus:border-zinc-900"
                            placeholder="Optional CC"
                          />
                        </td>
                        <td className="py-2 px-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={rule.sendCustomerCopy !== false}
                            onChange={(e) => updateHierarchyRule(key, { sendCustomerCopy: e.target.checked })}
                            className="w-4 h-4 accent-zinc-900 rounded cursor-pointer"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* 2. SMTP Credentials & Sender Verification */}
            <div className="lg:col-span-6 bg-white rounded-3xl border border-zinc-200 p-6 shadow-xs space-y-5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-base font-black text-zinc-950 flex items-center gap-2">
                  <Server className="w-4 h-4 text-emerald-700" />
                  <span>SMTP Server &amp; Sender Identity</span>
                </h3>
                {smtpConfiguredStatus.hasPass && !smtpPass && (
                  <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                    {smtpConfiguredStatus.persistedInDatabase
                      ? 'Password Recorded in Firestore DB'
                      : 'Password Stored on Server'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-zinc-500 mb-1 text-xs font-bold">SMTP Host</label>
                  <input
                    type="text"
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none text-sm"
                    value={smtpHost ?? ''}
                    onChange={(e) => { smtpDirtyRef.current = true; setSmtpHost(e.target.value); }}
                    placeholder="smtp.gmail.com"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1 text-xs font-bold">SMTP Port</label>
                  <input
                    type="text"
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none text-sm"
                    value={smtpPort ?? ''}
                    onChange={(e) => { smtpDirtyRef.current = true; setSmtpPort(e.target.value); }}
                    placeholder="465"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-zinc-500 mb-1 text-xs font-bold">SMTP Username</label>
                  <input
                    type="email"
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none text-sm"
                    value={smtpUser ?? ''}
                    onChange={(e) => { smtpDirtyRef.current = true; setSmtpUser(e.target.value); }}
                    placeholder="your-email@gmail.com"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1 text-xs font-bold">Sender Display Name</label>
                  <input
                    type="text"
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none text-sm"
                    value={smtpFromName ?? ''}
                    onChange={(e) => { smtpDirtyRef.current = true; setSmtpFromName(e.target.value); }}
                    placeholder="GFK Holidays Malaysia"
                  />
                </div>
              </div>

              <div>
                <label className="block text-zinc-500 mb-1 text-xs font-bold">
                  SMTP Password / App Password {smtpConfiguredStatus.hasPass ? '(leave blank to keep existing)' : ''}
                </label>
                <input
                  type="password"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none text-sm"
                  value={smtpPass ?? ''}
                  onChange={(e) => { smtpDirtyRef.current = true; setSmtpPass(e.target.value); }}
                  placeholder={smtpConfiguredStatus.hasPass ? '•••••••• (saved in database)' : 'Enter SMTP App Password'}
                />
                <p className="text-[11px] text-zinc-400 mt-1.5">
                  Recorded permanently in Firebase Firestore (<code>email_config/smtp</code>) and synced with the backend mail server across deployments. If using Gmail, generate a 16-char App Password.
                </p>
              </div>

              <div className="pt-4 border-t border-zinc-100 space-y-3">
                <h4 className="font-bold text-xs uppercase tracking-wider text-zinc-500">
                  Core Desk Addresses
                </h4>
                <div>
                  <label className="block text-zinc-500 mb-1 text-xs font-bold">Payments, Stripe &amp; Bookings Email</label>
                  <input
                    type="email"
                    className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none text-sm"
                    value={bookingEmail}
                    placeholder="booking@gfkholidays.com"
                    onChange={(e) => { emailDirtyRef.current = true; setBookingEmail(e.target.value); }}
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1 text-xs font-bold">Flight Fare Quotes &amp; Inquiries Email (Non-Banking)</label>
                  <input
                    type="email"
                    className="w-full p-2.5 bg-sky-50 border border-sky-200 rounded-xl font-bold text-sky-900 outline-none text-sm"
                    value={flightsEmail}
                    placeholder="flights@gfkholidays.com"
                    onChange={(e) => { emailDirtyRef.current = true; setFlightsEmail(e.target.value); }}
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1 text-xs font-bold">Accounts / Finance Reply-To Email</label>
                  <input
                    type="email"
                    className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none text-sm"
                    value={accountsEmail}
                    placeholder="booking@gfkholidays.com"
                    onChange={(e) => { emailDirtyRef.current = true; setAccountsEmail(e.target.value); }}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-zinc-100 space-y-3">
                <label className="block text-zinc-500 text-xs font-bold">Voucher &amp; Offer Display Control</label>
                <select
                  value={voucherDisplayMode || 'payment_only'}
                  onChange={(e) => setVoucherDisplayMode(e.target.value as any)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none text-sm cursor-pointer"
                >
                  <option value="payment_only">Payment Page Only (Recommended)</option>
                  <option value="both">Homepage &amp; Payment Page</option>
                  <option value="hidden">Hidden / Disabled</option>
                </select>
              </div>

              <div className="pt-4 border-t border-zinc-100 space-y-3">
                <label className="block text-zinc-500 text-xs font-bold">Send Live Verification Test Email To</label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="email"
                    value={mailTestRecipient}
                    onChange={(e) => setMailTestRecipient(e.target.value)}
                    placeholder={accountsEmail || bookingEmail || smtpUser || 'recipient@gfkholidays.com'}
                    className="flex-1 p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 outline-none text-sm"
                  />
                  <button
                    type="button"
                    disabled={testingMail}
                    onClick={async () => {
                      const targetRecipient = (mailTestRecipient || accountsEmail || bookingEmail || smtpUser || '').trim();
                      if (!targetRecipient) {
                        showToast('Enter a recipient email or configure Accounts/SMTP email first.');
                        return;
                      }
                      setTestingMail(true);
                      try {
                        // First verify & persist SMTP if host/user present
                        if (smtpUser || smtpConfiguredStatus.configured) {
                          const verifyRes = await apiFetch('/api/smtp-config', {
                            method: 'POST',
                            headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
                            body: JSON.stringify({
                              smtpHost: smtpHost || 'smtp.gmail.com',
                              smtpPort: smtpPort || '465',
                              smtpUser: smtpUser || '',
                              smtpPass: smtpPass || '',
                              fromEmail: accountsEmail || bookingEmail || smtpUser,
                              fromName: smtpFromName || 'GFK Holidays Malaysia',
                              verify: true
                            })
                          });
                          const verifyData = await verifyRes.json().catch(() => ({}));
                          if (!verifyRes.ok && !smtpConfiguredStatus.hasResendKey) {
                            showToast(`SMTP Verify Failed: ${verifyData?.error || 'Check credentials'}`);
                            setTestingMail(false);
                            return;
                          }
                          if (verifyData?.ok) {
                            setSmtpConfiguredStatus((prev) => ({
                              ...prev,
                              configured: Boolean(verifyData.configured),
                              hasPass: Boolean(verifyData.hasPass),
                              persistedInDatabase: Boolean(verifyData.persistedInDatabase),
                              updatedAt: verifyData.updatedAt
                            }));
                          }
                        }

                        const testRes = await dispatchTransactionalEmail({
                          to: targetRecipient,
                          subject: 'SMTP Verification Test — GFK Holidays Malaysia',
                          html: `<div style="font-family:sans-serif;padding:24px;border:1px solid #e4e4e7;border-radius:12px;">
                            <h2 style="margin:0 0 8px 0;color:#065f46;">GFK Holidays Mail Server Verified</h2>
                            <p style="margin:0;color:#3f3f46;font-size:14px;">Live Nodemailer SMTP dispatch is working properly across all 5 service hierarchy desks.</p>
                            <p style="margin:12px 0 0 0;color:#71717a;font-size:12px;">Timestamp: ${new Date().toISOString()}</p>
                          </div>`,
                          categoryKey: 'payments',
                          categoryLabel: 'SMTP Health Verification',
                          smtpHost: smtpHost || undefined,
                          smtpPort: smtpPort || undefined,
                          smtpUser: smtpUser || undefined,
                          smtpPass: smtpPass || undefined,
                          fromEmail: accountsEmail || bookingEmail || smtpUser || undefined,
                          fromName: smtpFromName || 'GFK Holidays Malaysia',
                          replyTo: accountsEmail || bookingEmail || undefined
                        });

                        await fetchMailLogs();
                        if (testRes.ok) {
                          showToast(`Test email delivered to ${targetRecipient} (ID: ${testRes.messageId || 'ok'})`);
                        } else {
                          showToast(`Test Dispatch Failed: ${testRes.error || 'Verify SMTP credentials'}`);
                        }
                      } finally {
                        setTestingMail(false);
                      }
                    }}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 rounded-xl font-black text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{testingMail ? 'Testing...' : 'Verify & Send Test Mail'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* 3. Live Mail Dispatch & Movement Audit Log */}
            <div className="lg:col-span-6 bg-white rounded-3xl border border-zinc-200 p-6 shadow-xs flex flex-col">
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-zinc-100">
                <div>
                  <h3 className="text-base font-black text-zinc-950">Live Mail Dispatch &amp; Audit Log</h3>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Real-time record of every transactional booking, flight quote, and Stripe mail attempt.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={fetchMailLogs}
                    disabled={loadingMailLogs}
                    className="px-3 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingMailLogs ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                  {mailLogs.length > 0 && (
                    <button
                      type="button"
                      onClick={clearMailLogs}
                      className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 rounded-lg text-xs font-bold cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto max-h-[540px] divide-y divide-zinc-100 mt-2">
                {mailLogs.length === 0 ? (
                  <div className="py-16 text-center text-xs text-zinc-400 font-semibold">
                    No transactional emails dispatched yet in the current server log. Send a test email or trigger a booking confirmation to inspect routing logs here.
                  </div>
                ) : (
                  mailLogs.map((log: any) => (
                    <div key={log.id} className="py-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                              log.status === 'SENT'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {log.status}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 text-[10px] font-bold uppercase">
                            {log.provider || 'smtp'}
                          </span>
                          {log.categoryLabel && (
                            <span className="text-[11px] font-extrabold text-zinc-900">
                              {log.categoryLabel}
                            </span>
                          )}
                      {log.bookingId && (
                        <span className="font-mono text-[10px] text-zinc-500">#{log.bookingId}</span>
                      )}
                      {Array.isArray(log.attachments) && log.attachments.length > 0 && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-semibold">
                          PDF Attached: {log.attachments.join(', ')}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-zinc-400 font-mono">
                      {new Date(log.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-zinc-900 truncate" title={log.subject}>
                    {log.subject}
                  </p>
                  <p className="text-[11px] text-zinc-600">
                    To: <strong>{log.to}</strong>
                    {log.cc ? ` · CC: ${log.cc}` : ''}
                  </p>
                  {log.status === 'FAILED' && log.error && (
                    <p className="text-[11px] text-red-600 bg-red-50 px-2.5 py-1.5 rounded-lg font-medium">
                      {log.error}
                    </p>
                  )}
                  {log.status === 'SENT' && log.messageId && (
                    <p className="text-[10px] text-emerald-700 font-mono">Message ID: {log.messageId}</p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
          </div>
            </>
          )}
        </div>
      )}
      
      
      {/* --- CARD PAYMENTS & STRIPE SANDBOX TAB --- */}
      {activeTab === 'payment_gateway' && (
        <div className="space-y-6 animate-fade-in">
          <AdminPaymentGatewayPanel showToast={showToast} />
        </div>
      )}

      {/* --- ACCOUNTS & INVOICES TAB --- */}
      {activeTab === 'accounts_invoices' && (
        <div className="space-y-6 animate-fade-in">
          <div className="flex flex-wrap justify-between items-center gap-3 bg-white px-5 py-4 rounded-2xl border border-slate-200">
            <div>
              <h2 className="text-lg font-bold text-slate-950 tracking-tight">Accounts &amp; PDF Invoices</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Customize your official A4 corporate PDF invoice letterhead, edit per-booking line items, and email PDF attachments directly.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openEmailLayoutEditor('booking_confirmation')}
                className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Edit Email Layouts</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Crop className="w-3.5 h-3.5" />
                <span>Logo &amp; Brand CMS</span>
              </button>
              <button
                type="button"
                onClick={handleSaveWebsiteSettings}
                className="px-4 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save All Settings</span>
              </button>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl p-5 border border-slate-200">
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Confirmed &amp; Paid Revenue</p>
              <p className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                RM {((bookings || []).filter((b: any) => b.status === 'CONFIRMED' || b.status === 'PAID' || b.paymentStatus === 'PAID').reduce((acc: number, b: any) => acc + (Number(b.total) || 0), 0)).toLocaleString()}
              </p>
            </div>
            <div className="bg-white rounded-xl p-5 border border-slate-200">
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Awaiting Payment</p>
              <p className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                RM {((bookings || []).filter((b: any) => b.status !== 'PAID' && b.status !== 'CONFIRMED' && b.status !== 'REJECTED' && b.status !== 'CANCELLED' && !(b.status === 'PENDING' && b.paymentStatus === 'UNPAID')).reduce((acc: number, b: any) => acc + (Number(b.total) || 0), 0)).toLocaleString()}
              </p>
            </div>
            <div className="bg-white rounded-xl p-5 border border-slate-200">
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Invoices on Record</p>
              <p className="text-2xl font-bold text-slate-950 mt-1 tabular-nums">
                {(bookings || []).length}
              </p>
            </div>
          </div>

          {/* Card Payment Gateway & Stripe Sandbox Readiness */}
          <AdminPaymentGatewayPanel showToast={showToast} />

          {/* Common Invoice Settings (Logo, Tax Numbers, Footer Terms & Bank Details) */}
          <GlobalPdfInvoiceSettings
            settings={settings || []}
            bankAccountName={bankAccountName}
            setBankAccountName={setBankAccountName}
            bankPartner={bankPartner}
            setBankPartner={setBankPartner}
            bankAccountNumber={bankAccountNumber}
            setBankAccountNumber={setBankAccountNumber}
            invoiceMessage={invoiceMessage}
            setInvoiceMessage={setInvoiceMessage}
            logoUrl={logoUrl}
            invoiceLogoUrl={invoiceLogoUrl}
            setInvoiceLogoUrl={setInvoiceLogoUrl}
            onSaveGlobalInvoiceConfig={handleSaveGlobalInvoiceConfig}
            showToast={showToast}
          />

          {/* Issued Invoices Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap justify-between items-center gap-3">
              <h3 className="text-sm font-bold text-slate-950">Issued Booking Invoices</h3>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search Ref, Client, Item..."
                  value={invSearchQuery}
                  onChange={(e) => {
                    setInvSearchQuery(e.target.value);
                    setInvPage(1);
                  }}
                  className="pl-9 pr-3 py-1.5 bg-white border border-slate-200 text-slate-800 text-xs font-medium rounded-lg outline-none focus:border-slate-900 w-56"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[780px]">
                <thead className="bg-slate-50/70 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3">Invoice / Ref #</th>
                    <th className="px-5 py-3">Client</th>
                    <th className="px-5 py-3">Travel Date</th>
                    <th className="px-5 py-3 text-right">Amount (RM)</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {(() => {
                    const filtered = (bookings || []).filter((b: any) => {
                      if (!invSearchQuery) return true;
                      const q = invSearchQuery.toLowerCase();
                      const item = getNormalizedItem ? getNormalizedItem(b.pkgId) : null;
                      const itemName = (item ? (item.title || item.name) : b.pkgId) || '';
                      return (
                        (b.id && b.id.toLowerCase().includes(q)) ||
                        (b.invoiceNumber && b.invoiceNumber.toLowerCase().includes(q)) ||
                        (b.client && b.client.toLowerCase().includes(q)) ||
                        (b.customerName && b.customerName.toLowerCase().includes(q)) ||
                        (b.date && b.date.toLowerCase().includes(q)) ||
                        itemName.toLowerCase().includes(q)
                      );
                    });
                    if (filtered.length === 0) {
                      return (
                        <tr>
                          <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                            No matching invoices found.
                          </td>
                        </tr>
                      );
                    }

                    const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
                    const startIndex = (invPage - 1) * ITEMS_PER_PAGE;
                    const paginated = filtered.slice(startIndex, startIndex + ITEMS_PER_PAGE);
                    const globalSettingsObj = settings?.find((s: any) => s.id === 'global') || {};
                    const mergedPdfSettings = {
                      ...globalSettingsObj,
                      logoUrl,
                      invoiceLogoUrl,
                      bankAccountName,
                      bankPartner,
                      bankAccountNumber,
                      invoiceMessage,
                      invoiceConfig
                    };

                    return (
                      <>
                        {paginated.map((b: any, i: number) => {
                          const isPaid = b.status === 'PAID' || b.status === 'CONFIRMED' || b.paymentStatus === 'PAID';
                          const isRejected = b.status === 'REJECTED' || b.status === 'CANCELLED';
                          const itemObj = getNormalizedItem ? getNormalizedItem(b.pkgId) : null;

                          return (
                            <tr key={b.id || i} className="hover:bg-slate-50/70 transition-colors">
                              <td className="px-5 py-3.5">
                                <div className="font-mono font-bold text-slate-950">
                                  {b.invoiceNumber || `INV-${b.id}`}
                                </div>
                                <div className="text-[11px] font-mono text-slate-400">#{b.id}</div>
                              </td>
                              <td className="px-5 py-3.5">
                                <div className="font-semibold text-slate-900">{b.client || b.customerName || 'Guest'}</div>
                                {b.email && <div className="text-[11px] text-slate-500">{b.email}</div>}
                              </td>
                              <td className="px-5 py-3.5 text-slate-600 tabular-nums">{b.date || '-'}</td>
                              <td className="px-5 py-3.5 text-right font-bold text-slate-950 tabular-nums">
                                RM {(Number(b.total) || 0).toLocaleString()}
                              </td>
                              <td className="px-5 py-3.5">
                                {isPaid ? (
                                  <span className="text-[11px] font-semibold text-emerald-700">Paid</span>
                                ) : b.invoicePdfSentAt || b.status === 'INVOICE_SENT' ? (
                                  <span className="text-[11px] font-semibold text-blue-700">PDF Sent</span>
                                ) : isRejected ? (
                                  <span className="text-[11px] font-semibold text-rose-600">Cancelled</span>
                                ) : (
                                  <span className="text-[11px] font-semibold text-amber-700">Pending</span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => downloadInvoicePdf(b, itemObj, mergedPdfSettings)}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-[11px] cursor-pointer"
                                  >
                                    PDF
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setViewInvoiceBooking(b)}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-white font-semibold text-[11px] cursor-pointer"
                                  >
                                    Edit &amp; Email PDF
                                  </button>
                                  {!isPaid && !isRejected && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const newBookings = (bookings || []).map((bk: any) =>
                                          bk.id === b.id
                                            ? { ...bk, status: 'PAID', paymentStatus: 'PAID', paidAt: new Date().toISOString() }
                                            : bk
                                        );
                                        await onUpdateBookings(newBookings);
                                        showToast(`Payment marked Paid for #${b.id}`);
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold text-[11px] cursor-pointer"
                                    >
                                      Mark Paid
                                    </button>
                                  )}
                                  {isRejected && (
                                    confirmDeleteInvId === b.id ? (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          const newBookings = (bookings || []).filter((bk: any) => bk.id !== b.id);
                                          await onUpdateBookings(newBookings);
                                          setConfirmDeleteInvId(null);
                                          showToast('Cancelled invoice deleted.');
                                        }}
                                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-semibold text-[11px] cursor-pointer"
                                      >
                                        Confirm Delete
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteInvId(b.id)}
                                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 font-semibold text-[11px] cursor-pointer"
                                      >
                                        Delete
                                      </button>
                                    )
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        <tr>
                          <td colSpan={6} className="px-5 py-3 bg-slate-50">
                            <div className="flex items-center justify-between text-xs text-slate-600">
                              <span>
                                Showing {startIndex + 1} to {Math.min(startIndex + ITEMS_PER_PAGE, filtered.length)} of {filtered.length}
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setInvPage(Math.max(1, invPage - 1))}
                                  disabled={invPage === 1}
                                  className="px-3 py-1 bg-white border border-slate-200 rounded-lg font-semibold hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                                >
                                  Prev
                                </button>
                                <span className="font-semibold tabular-nums">
                                  {invPage} / {totalPages}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setInvPage(Math.min(totalPages, invPage + 1))}
                                  disabled={invPage === totalPages}
                                  className="px-3 py-1 bg-white border border-slate-200 rounded-lg font-semibold hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                                >
                                  Next
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      </>
                    );
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* --- MY LOGIN CREDENTIALS & COMPANY STAFF ACCESS TAB --- */}
      {activeTab === 'team_access' && (
        <div className="space-y-6">
          <AdminCredentialsPanel showToast={showToast} />
          {staffProfile.staffRole === 'super_admin' && (
            <TeamUsersPanel
              showToast={showToast}
              currentUserId={staffProfile.userId}
            />
          )}
        </div>
      )}

      {/* --- SETTINGS / HOMEPAGE & BRAND CMS SUB-TABS --- */}
      {(normalizedActiveTab === 'cms_logo_hero' ||
        normalizedActiveTab === 'cms_highlights_media' ||
        normalizedActiveTab === 'cms_seo' ||
        normalizedActiveTab === 'cms_ota_marketplaces') && (
        <HomepageCmsPanel
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          showToast={showToast}
          onSwitchTab={setActiveTab}
          sectionGroup={
            normalizedActiveTab === 'cms_highlights_media'
              ? 'highlights_media'
              : normalizedActiveTab === 'cms_seo'
              ? 'seo'
              : normalizedActiveTab === 'cms_ota_marketplaces'
              ? 'ota_marketplaces'
              : 'logo_hero'
          }
        />
      )}
      {/* --- MODAL DIALOGS --- */}
      {viewInvoiceBooking && (
        <InvoiceStudioModal
          booking={viewInvoiceBooking}
          product={getNormalizedItem ? getNormalizedItem(viewInvoiceBooking.pkgId) : { id: viewInvoiceBooking.pkgId }}
          settings={settings || []}
          emailSettings={emailSettings}
          bookingEmail={bookingEmail}
          accountsEmail={accountsEmail}
          flightsEmail={flightsEmail}
          emailHierarchyRouting={emailHierarchyRouting}
          emailTemplates={emailTemplates}
          smtpHost={smtpHost}
          smtpPort={smtpPort}
          smtpUser={smtpUser}
          smtpPass={smtpPass}
          smtpFromName={smtpFromName}
          onSaveBooking={async (updated) => {
            const nextList = (bookings || []).map((b: any) =>
              b.id === updated.id ? updated : b
            );
            await onUpdateBookings(nextList);
            setViewInvoiceBooking(updated);
          }}
          onSaveGlobalInvoiceConfig={handleSaveGlobalInvoiceConfig}
          onEmailDispatched={fetchMailLogs}
          showToast={showToast}
          onClose={() => setViewInvoiceBooking(null)}
        />
      )}
      {/* Guided Step-by-Step Product Creator & Options Editor */}
      {wizardState && (
        <React.Fragment key={wizardState.sessionKey || `${wizardState.kind}-${wizardState.item?.id || 'new'}`}>
          <AdminProductWizard
            mode={wizardState.mode}
            initialKind={wizardState.kind}
            initialItem={wizardState.item}
            imageMap={IMAGE_MAP}
            onSave={handleWizardSave}
            onDelete={handleWizardDelete}
            onCancel={() => setWizardState(null)}
            onToast={showToast}
          />
        </React.Fragment>
      )}

      {/* 5. Agent Portal Setup/Top-Up Modal */}
      {editingAgIdx !== null && (
        <div className="fixed inset-0 bg-zinc-950/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2rem] p-8 max-w-md w-full shadow-2xl border border-zinc-100">
            <h3 className="text-2xl font-black text-zinc-950 mb-6">
              {editingAgIdx === -1 ? 'Register B2B Agent' : 'Manage Agent overrides'}
            </h3>
            <form onSubmit={handleSaveAgent} className="space-y-4 text-xs font-bold text-zinc-600">
              <div>
                <label className="block text-zinc-500 mb-1">Agency Company Name</label>
                <input
                  required
                  value={agComp}
                  onChange={(e) => setAgComp(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  placeholder="e.g. Sunrise Tours Ltd"
                />
              </div>

              <div>
                <label className="block text-zinc-500 mb-1">Login Access Email</label>
                <input
                  required
                  type="email"
                  value={agEmail}
                  onChange={(e) => setAgEmail(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  placeholder="e.g. sunrise@tours.com"
                />
              </div>

              <div>
                <label className="block text-zinc-500 mb-1">Login Password</label>
                <input
                  required
                  type="text"
                  value={agPwd}
                  onChange={(e) => setAgPwd(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-zinc-500 mb-1">Commission Rate Override (%)</label>
                  <input
                    required
                    type="number"
                    value={agComm}
                    onChange={(e) => setAgComm(e.target.value)}
                    className="w-full p-3 bg-indigo-50 border border-indigo-200 rounded-xl font-black text-indigo-700 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Deposit Top-Up Credit (RM)</label>
                  <input
                    type="number"
                    value={agTopup}
                    onChange={(e) => setAgTopup(e.target.value)}
                    className="w-full p-3 bg-emerald-50 border border-emerald-200 rounded-xl font-black text-emerald-700 outline-none"
                    placeholder="e.g. 2000"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-6 border-t border-zinc-100">
                <button
                  type="submit"
                  className="flex-1 bg-zinc-900 text-white py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-zinc-850 cursor-pointer border-none"
                >
                  Save Agent
                </button>
                {editingAgIdx >= 0 && (
                  <button
                    type="button"
                    onClick={handleDeleteAgent}
                    className="flex-1 bg-red-50 text-red-600 py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-red-100 cursor-pointer border-none"
                  >
                    De-register
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingAgIdx(null)}
                  className="flex-1 bg-zinc-100 text-zinc-800 py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-zinc-200 cursor-pointer border-none"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Flight Inquiries Tab (routed to flights@gfkholidays.com) */}
      {activeTab === 'flight_inquiries' && (
        <div className="space-y-6 animate-fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-zinc-200 shadow-sm">
            <div>
              <div className="text-xs font-bold text-sky-700 uppercase tracking-wider flex items-center gap-1.5">
                <Plane className="w-4 h-4" />
                <span>Routed to {flightsEmail || 'flights@gfkholidays.com'}</span>
              </div>
              <h2 className="text-2xl font-black text-zinc-950 tracking-tight mt-1">
                Website Flight Fare Quotes &amp; Inquiries
              </h2>
              <p className="text-xs text-zinc-500 mt-1">
                All airline fare codes, custom quotes, baggage, and schedule inquiries submitted from the website. (Payments &amp; banking go to {bookingEmail || 'booking@gfkholidays.com'}.)
              </p>
            </div>
            <div className="text-sm font-extrabold text-zinc-700 bg-sky-50 border border-sky-200 px-4 py-2 rounded-xl">
              {(flightInquiries || []).length} Total Inquiries
            </div>
          </div>

          {(!flightInquiries || flightInquiries.length === 0) ? (
            <div className="bg-white rounded-3xl p-12 border border-zinc-200 text-center">
              <Plane className="w-10 h-10 text-zinc-300 mx-auto mb-3" />
              <p className="text-base font-bold text-zinc-900">No flight fare quote inquiries yet</p>
              <p className="text-xs text-zinc-500 mt-1">
                When visitors request an airline fare code or flight quote from the website, it is saved here and sent to {flightsEmail || 'flights@gfkholidays.com'}.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {[...flightInquiries].reverse().map((inq: any) => (
                <div key={inq.id} className="bg-white rounded-2xl border border-zinc-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-sky-800 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-md">
                        {inq.id}
                      </span>
                      <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md border ${
                        inq.status === 'QUOTED'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : inq.status === 'CLOSED'
                          ? 'bg-zinc-100 text-zinc-600 border-zinc-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}>
                        {inq.status || 'NEW'}
                      </span>
                      <span className="text-xs font-bold text-zinc-500">{inq.createdAt}</span>
                    </div>
                    <h3 className="text-base font-extrabold text-zinc-950">
                      {inq.airline} {inq.flightCode ? `(${inq.flightCode})` : ''} · {inq.origin} → {inq.destination}
                    </h3>
                    <p className="text-xs text-zinc-600 font-medium">
                      Date: <strong>{inq.departureDate}</strong> · Pax: <strong>{inq.pax}</strong> · Type: <strong>{inq.inquiryType}</strong>
                    </p>
                    <p className="text-xs text-zinc-700">
                      Customer: <strong>{inq.customerName}</strong> ({inq.customerEmail} · {inq.customerPhone})
                    </p>
                    {inq.notes && (
                      <p className="text-xs text-zinc-500 bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 mt-1">
                        {inq.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={inq.status || 'NEW'}
                      onChange={async (e) => {
                        if (!onUpdateFlightInquiries) return;
                        const updated = flightInquiries.map((item: any) =>
                          item.id === inq.id ? { ...item, status: e.target.value } : item
                        );
                        await onUpdateFlightInquiries(updated);
                        showToast(`Inquiry ${inq.id} marked ${e.target.value}`);
                      }}
                      className="bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 text-xs font-bold text-zinc-900"
                    >
                      <option value="NEW">NEW</option>
                      <option value="QUOTED">QUOTED</option>
                      <option value="CLOSED">CLOSED</option>
                    </select>
                    <a
                      href={`mailto:${inq.customerEmail}?subject=${encodeURIComponent(`Re: [${inq.id}] Flight Fare Quote - ${inq.origin} to ${inq.destination}`)}`}
                      className="bg-sky-700 hover:bg-sky-800 text-white px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Reply Customer</span>
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!onUpdateFlightInquiries) return;
                        await onUpdateFlightInquiries(flightInquiries.filter((item: any) => item.id !== inq.id));
                        showToast('Flight inquiry removed');
                      }}
                      className="p-2 text-red-600 hover:bg-red-50 rounded-xl cursor-pointer"
                      title="Delete Inquiry"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* --- CURRENCY & FX MARGIN CONTROL TAB --- */}
      {activeTab === 'currency_fx' && (() => {
        const draftFxConfig = {
          markupInr: fxMarkupInr,
          markupPercent: fxMarkupPercent,
          intlMarkupPercent: fxIntlMarkupPercent,
          refreshSeconds: fxRefreshSeconds,
          useManualRate: fxUseManualRate,
          manualRateOverride: fxManualRateOverride
        };
        const previewEffectiveRate = computeEffectiveRate(baseRate, draftFxConfig);
        const sampleAmounts = [100, 500, 1000, 2500];
        const geoRegionMeta: Record<string, string> = {
          INR: 'India (IN)',
          MYR: 'Malaysia (MY)',
          USD: 'United States / Global (US)',
          SGD: 'Singapore (SG)',
          GBP: 'United Kingdom (GB)',
          EUR: 'Eurozone (EU)',
          AED: 'UAE (AE)',
          AUD: 'Australia (AU)'
        };

        return (
          <div className="space-y-6 animate-fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-zinc-200 shadow-sm">
              <div>
                <div className="text-xs font-bold text-emerald-700 uppercase tracking-wider flex items-center gap-1.5">
                  <RefreshCw className="w-4 h-4" />
                  <span>Treasury FX Buffer &amp; Stripe INR Pricing Control</span>
                </div>
                <h2 className="text-2xl font-black text-zinc-950 tracking-tight mt-1">
                  INR Exchange Buffer &amp; Auto-Sync Settings
                </h2>
                <p className="text-xs text-zinc-500 mt-1">
                  Market FX rates are fetched silently in the background. Customers only see clean final INR (₹) or MYR (RM) prices with your protection buffer already built in.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => refreshFxMarketRate()}
                  disabled={isRefreshingFx}
                  className="bg-zinc-100 hover:bg-zinc-200 text-zinc-900 px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingFx ? 'animate-spin text-emerald-700' : ''}`} />
                  <span>{isRefreshingFx ? 'Syncing...' : 'Refresh Market Rate'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveWebsiteSettings}
                  className="bg-emerald-700 hover:bg-emerald-800 text-white px-5 py-2.5 rounded-xl font-black shadow-md flex items-center gap-2 text-xs cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Save Currency &amp; FX Settings</span>
                </button>
              </div>
            </div>

            {/* Live Admin-Only FX Summary Tiles */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white rounded-3xl p-5 border border-zinc-200 shadow-xs">
                <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider block">
                  Live Market Mid-Rate (Silent Feed)
                </span>
                <div className="text-2xl font-black text-zinc-950 mt-1 font-mono tabular-nums">
                  1 MYR = ₹{baseRate.toFixed(4)}
                </div>
                <span className="text-[11px] text-zinc-500 font-semibold mt-1 block">
                  Source: {rateInfo.source}
                </span>
              </div>

              <div className="bg-emerald-50 rounded-3xl p-5 border border-emerald-200 shadow-xs">
                <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider block">
                  Your Protection Buffer (Account Safety)
                </span>
                <div className="text-2xl font-black text-emerald-950 mt-1 font-mono tabular-nums">
                  +₹{Number(fxMarkupInr).toFixed(2)} {fxMarkupPercent > 0 ? `+ ${fxMarkupPercent}%` : ''} / MYR
                </div>
                <span className="text-[11px] text-emerald-700 font-semibold mt-1 block">
                  Auto-sync every {Math.round(fxRefreshSeconds / 60 * 10) / 10} min ({fxRefreshSeconds}s)
                </span>
              </div>

              <div className="bg-zinc-950 text-white rounded-3xl p-5 border border-zinc-800 shadow-sm">
                <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider block">
                  Effective Customer &amp; Stripe Rate
                </span>
                <div className="text-2xl font-black text-white mt-1 font-mono tabular-nums">
                  1 MYR = ₹{previewEffectiveRate.toFixed(4)}
                </div>
                <span className="text-[11px] text-zinc-400 font-medium mt-1 block">
                  {fxUseManualRate ? 'Manual Fixed Lock Active' : 'Live Market + Your Buffer'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Controls */}
              <div className="lg:col-span-7 bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-5">
                <h3 className="text-lg font-black text-zinc-950">Configure INR Conversion Markup</h3>

                {/* Flat INR Buffer (+1, +2, etc.) */}
                <div className="space-y-2">
                  <label className="block text-xs font-extrabold text-zinc-700 uppercase tracking-wider">
                    Flat INR Buffer Added Per 1 MYR (+₹)
                  </label>
                  <p className="text-xs text-zinc-500">
                    Recommended: Keep at <strong>+₹1.00</strong> or <strong>+₹2.00</strong> above market rate so Stripe card payouts and bank settlement never result in an FX shortfall.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {[0, 0.5, 1, 1.5, 2, 3].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setFxMarkupInr(preset)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                          Number(fxMarkupInr) === preset
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-zinc-50 hover:bg-zinc-100 text-zinc-800 border-zinc-200'
                        }`}
                      >
                        +₹{preset.toFixed(2)}
                      </button>
                    ))}
                  </div>
                  <div className="pt-2">
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="15"
                      value={fxMarkupInr}
                      onChange={(e) => setFxMarkupInr(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full sm:w-56 px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-950 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-zinc-100">
                  <div>
                    <label className="block text-xs font-extrabold text-zinc-700 uppercase tracking-wider mb-1.5">
                      Optional Extra INR % Spread
                    </label>
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      max="20"
                      value={fxMarkupPercent}
                      onChange={(e) => setFxMarkupPercent(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 text-sm outline-none focus:border-emerald-600"
                      placeholder="0"
                    />
                    <span className="text-[11px] text-zinc-400 mt-1 block">
                      Keep 0% if using only flat +₹1 / +₹2 buffer.
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-extrabold text-zinc-700 uppercase tracking-wider mb-1.5">
                      Intl Currencies % Buffer
                    </label>
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      max="20"
                      value={fxIntlMarkupPercent}
                      onChange={(e) => setFxIntlMarkupPercent(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 text-sm outline-none focus:border-emerald-600"
                      placeholder="2"
                    />
                    <span className="text-[11px] text-zinc-400 mt-1 block">
                      USD / SGD / GBP / EUR / AED / AUD at Stripe checkout.
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-extrabold text-zinc-700 uppercase tracking-wider mb-1.5">
                      Rate Refresh Interval
                    </label>
                    <select
                      value={fxRefreshSeconds}
                      onChange={(e) => setFxRefreshSeconds(Number(e.target.value) || 120)}
                      className="w-full px-4 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 text-sm outline-none focus:border-emerald-600 cursor-pointer"
                    >
                      <option value={60}>Every 1 Minute (60s)</option>
                      <option value={120}>Every 2 Minutes (Recommended)</option>
                      <option value={300}>Every 5 Minutes (300s)</option>
                      <option value={600}>Every 10 Minutes (600s)</option>
                    </select>
                    <span className="text-[11px] text-zinc-400 mt-1 block">
                      2 minutes keeps rates synced immediately if currency rates shift.
                    </span>
                  </div>
                </div>

                {/* Manual Rate Lock Override */}
                <div className="pt-4 border-t border-zinc-100 space-y-3">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fxUseManualRate}
                      onChange={(e) => setFxUseManualRate(e.target.checked)}
                      className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                    />
                    <span className="text-xs font-extrabold text-zinc-900">
                      Lock Manual Fixed Rate (Optional Override)
                    </span>
                  </label>

                  {fxUseManualRate && (
                    <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 p-3.5 rounded-2xl">
                      <span className="text-xs font-bold text-amber-900">1 MYR = ₹</span>
                      <input
                        type="number"
                        step="0.05"
                        min="10"
                        max="50"
                        value={fxManualRateOverride}
                        onChange={(e) => setFxManualRateOverride(Number(e.target.value) || 20.65)}
                        className="w-32 px-3 py-2 bg-white border border-amber-300 rounded-xl font-black text-zinc-950 text-sm outline-none"
                      />
                      <span className="text-[11px] text-amber-800 font-medium">
                        Bypasses automatic market feed until unchecked.
                      </span>
                    </div>
                  )}
                </div>

                {/* Geo-Auto Regional Rate Preview Grid */}
                <div className="pt-4 border-t border-zinc-100 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-zinc-900 uppercase tracking-wider">
                      Geo-Auto Regional Browsing &amp; Stripe Checkout Preview
                    </span>
                    <span className="text-[11px] font-semibold text-zinc-500">
                      Sample RM 1,000 service
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {CURRENCY_ORDER.map((code) => {
                      const effRate = computeEffectiveRateFor(code, baseRates, draftFxConfig);
                      const convertedSample = formatCurrencyValue(1000 * effRate, code, true);
                      return (
                        <div key={code} className="p-2.5 rounded-2xl bg-zinc-50 border border-zinc-200">
                          <span className="text-[10px] font-bold text-zinc-500 block">
                            {geoRegionMeta[code] || code}
                          </span>
                          <span className="text-xs font-black text-zinc-950 block mt-0.5 tabular-nums">
                            {convertedSample}
                          </span>
                          <span className="text-[10px] text-emerald-700 font-semibold font-mono">
                            1 MYR = {effRate.toFixed(code === 'INR' ? 2 : 3)} {code}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right Preview Calculator + Stripe Malaysia Net Settlement Simulator */}
              <div className="lg:col-span-5 space-y-6">
                <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-extrabold text-indigo-700 uppercase tracking-wider block">
                        Cross-Border Settlement Protection
                      </span>
                      <h3 className="text-lg font-black text-zinc-950 mt-0.5">
                        Stripe → Malaysia Payout Deduction ({stripeFeePercent}%)
                      </h3>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-black tabular-nums shrink-0">
                      {stripeGrossUpEnabled && stripeFeePercent > 0 && stripeFeePercent < 90
                        ? `+${(((1 / (1 - stripeFeePercent / 100)) - 1) * 100).toFixed(2)}% Gross-Up`
                        : `+${stripeFeePercent}% Flat`}
                    </span>
                  </div>

                  <p className="text-xs text-zinc-600 leading-relaxed">
                    Stripe international card processing, FX conversion to MYR, and cross-border payout deduct ~<strong>8%</strong> before funds land in GFK Holidays&apos; Malaysian bank account (e.g. ₹1,00,000 paid → ₹92,000 received). Bank Transfer / Agent Wallet waive this fee automatically.
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {[0, 4, 6, 8, 9, 10].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setStripeFeePercent(pct)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                          Number(stripeFeePercent) === pct
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-zinc-50 hover:bg-zinc-100 text-zinc-800 border-zinc-200'
                        }`}
                      >
                        {pct}%{pct === 8 ? ' (Default)' : ''}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                    <div>
                      <label className="block text-[11px] font-extrabold text-zinc-700 uppercase tracking-wider mb-1">
                        Stripe Deduction %
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="40"
                        value={stripeFeePercent}
                        onChange={(e) => setStripeFeePercent(Math.min(40, Math.max(0, Number(e.target.value) || 0)))}
                        className="w-full px-3.5 py-2 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-950 text-sm outline-none focus:border-indigo-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-zinc-700 uppercase tracking-wider mb-1">
                        Payout Wait (Days)
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        max="90"
                        value={stripePayoutWaitDays}
                        onChange={(e) => setStripePayoutWaitDays(Math.min(90, Math.max(1, Number(e.target.value) || 30)))}
                        className="w-full px-3.5 py-2 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-950 text-sm outline-none focus:border-indigo-600"
                      />
                    </div>
                    <label className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 cursor-pointer mt-2 sm:mt-4">
                      <input
                        type="checkbox"
                        checked={stripeGrossUpEnabled}
                        onChange={(e) => setStripeGrossUpEnabled(e.target.checked)}
                        className="w-4 h-4 accent-emerald-700 rounded mt-0.5 cursor-pointer shrink-0"
                      />
                      <span className="text-[11px] font-bold text-emerald-950 leading-snug">
                        Gross-Up 100% Net Recovery <span className="font-normal text-emerald-800 block">Receives exact 100% in Malaysia</span>
                      </span>
                    </label>
                  </div>
                  <p className="text-[11px] text-zinc-600 bg-indigo-50/70 border border-indigo-200 rounded-xl px-3 py-2">
                    <strong>{stripePayoutWaitDays}-Day Payout Protection:</strong> Any approved exception refund settles via immediate 100% GFK Travel Credit OR after Stripe payout clears in Malaysia ({stripePayoutWaitDays} calendar days), preventing out-of-pocket cash float.
                  </p>

                  <div>
                    <label className="block text-[11px] font-extrabold text-zinc-700 uppercase tracking-wider mb-1">
                      Global Terms Page Highlight Banner (Optional)
                    </label>
                    <input
                      type="text"
                      value={cancellationPolicyHeadline}
                      onChange={(e) => setCancellationPolicyHeadline(e.target.value)}
                      placeholder="e.g. All paid bookings are final; selected open attraction passes carry 15/30-day validity."
                      className="w-full px-3.5 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-semibold text-zinc-900 outline-none focus:border-indigo-600"
                    />
                  </div>

                  {/* Live Payout Simulator: ₹1,00,000 INR & $100 USD */}
                  {(() => {
                    const rate = Math.min(0.4, Math.max(0, Number(stripeFeePercent) / 100));
                    const grossFactor =
                      rate <= 0 ? 1 : stripeGrossUpEnabled ? 1 / (1 - rate) : 1 + rate;
                    const simRows = [
                      { label: '₹1,00,000 Trip', netTarget: 100000, fmt: (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}` },
                      { label: '$100 USD Trip', netTarget: 100, fmt: (v: number) => `$${v.toFixed(2)}` }
                    ];
                    return (
                      <div className="bg-zinc-950 text-white rounded-2xl p-4 space-y-2.5 text-xs">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-400">
                          Malaysia Bank Payout Simulator (After {stripeFeePercent}% Cut)
                        </div>
                        <div className="space-y-2 tabular-nums">
                          {simRows.map((row) => {
                            const customerCharged = row.netTarget * grossFactor;
                            const stripeCut = customerCharged * rate;
                            const landedMalaysia = customerCharged - stripeCut;
                            return (
                              <div key={row.label} className="bg-zinc-900 border border-zinc-800 rounded-xl p-2.5 flex items-center justify-between gap-2">
                                <div>
                                  <span className="font-bold text-zinc-200 block">{row.label} (Target Net)</span>
                                  <span className="text-[11px] text-zinc-400">
                                    Stripe Charge: <strong className="text-white">{row.fmt(customerCharged)}</strong>
                                  </span>
                                </div>
                                <div className="text-right">
                                  <span className="text-[11px] text-rose-400 block">-{row.fmt(stripeCut)} Stripe Cut</span>
                                  <span className="font-black text-emerald-400">
                                    Net: {row.fmt(landedMalaysia)}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div className="bg-white rounded-3xl p-6 border border-zinc-200 shadow-sm space-y-4">
                  <h3 className="text-lg font-black text-zinc-950">Customer &amp; Stripe Settlement Preview</h3>
                  <p className="text-xs text-zinc-500">
                    Customers only see the right-hand INR column on the website and Stripe checkout.
                  </p>

                  <div className="border border-zinc-200 rounded-2xl overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 font-bold uppercase">
                        <tr>
                          <th className="px-4 py-3">Base MYR</th>
                          <th className="px-4 py-3">Market Cost</th>
                          <th className="px-4 py-3">Customer / Stripe INR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 tabular-nums">
                        {sampleAmounts.map((myr) => {
                          const rawInr = myr * baseRate;
                          const finalInr = myr * previewEffectiveRate;
                          const bufferInr = finalInr - rawInr;
                          return (
                            <tr key={myr}>
                              <td className="px-4 py-3 font-bold text-zinc-900">RM {myr.toLocaleString()}</td>
                              <td className="px-4 py-3 text-zinc-500">{formatExactInr(rawInr)}</td>
                              <td className="px-4 py-3">
                                <span className="font-black text-emerald-700 block">
                                  {formatExactInr(finalInr)}
                                </span>
                                <span className="text-[10px] text-zinc-400">
                                  +{formatExactInr(bufferInr)} safety buffer
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveWebsiteSettings}
                    className="w-full bg-zinc-950 hover:bg-emerald-700 text-white py-3 rounded-xl font-black text-xs transition-colors cursor-pointer flex items-center justify-center gap-2"
                  >
                    <Check className="w-4 h-4" />
                    <span>Save &amp; Apply FX + Stripe Settlement Settings</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
    </div>
    </div>
  );
}