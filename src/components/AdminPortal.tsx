import React, { useState, useEffect, useRef } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { fetchFirestoreDocRest, getFirebaseFirestore } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../hooks/useFirestore';
import { getAdminAuthHeaders, getAdminProfile } from '../lib/adminSession';
import { apiFetch } from '../lib/csrf';
import { FEATURES } from '../config/features';
import { Package, MapPin, Users, Calendar, Settings, Image as ImageIcon, Plus, Trash2, Shield, Mail, Phone, CreditCard, DollarSign, Clock, CheckCircle, XCircle, Search, Filter, AlertTriangle, FileText, Check, LayoutDashboard, Ticket, Building2, Truck, Box, Package as PackageIcon, Globe, X, Edit, Crop, Plane, RefreshCw, Flame, ArrowRightLeft, Send, Server, Camera, Plug, Activity, Lock } from 'lucide-react';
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
import { resolveCatalogPhoto } from '../lib/photoStorage';
import {
  isCompletePackageProduct,
  isHotelProduct,
  isInstantVoucherProduct,
  requiresAvailabilityCheckFirst
} from '../lib/pricing';
import { ACTIVITY_TC_PRESETS } from '../lib/legalTerms';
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
import CatalogPhotoManager from './CatalogPhotoManager';
import ReservationsWorkspace from './ReservationsWorkspace';
import {
  InvoiceStudioModal,
  GlobalPdfInvoiceSettings
} from './InvoiceStudioModal';
import SupplierApiHub from './SupplierApiHub';
import GlobalTixSyncStatus from './GlobalTixSyncStatus';
import AdminCredentialsPanel from './AdminCredentialsPanel';
import TeamUsersPanel from './TeamUsersPanel';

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

  const [alotPkgId, setAlotPkgId] = useState<string>('');
  const [alotDate, setAlotDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [alotTimeSlot, setAlotTimeSlot] = useState<string>('09:00 AM');
  const [alotTotalSlots, setAlotTotalSlots] = useState<number>(20);

  const [viewInvoiceBooking, setViewInvoiceBooking] = useState<any>(null);
  const [invoiceConfig, setInvoiceConfig] = useState<InvoiceTemplateConfig>(() =>
    getMergedInvoiceConfig()
  );

  // other tabs states
  const [editingItem, setEditingItem] = useState<any>(null);
  const [newItemType, setNewItemType] = useState<string | null>(null);

  const [trChild, setTrChild] = useState<any>(null);
  const [editingTrIdx, setEditingTrIdx] = useState<number | null>(null);
  
  const [editingHtIdx, setEditingHtIdx] = useState<number | null>(null);
  const [htName, setHtName] = useState('');
  const [htCat, setHtCat] = useState('');
  const [htPrice, setHtPrice] = useState(0);
  const [htImage, setHtImage] = useState('');
  const [htMediaUrls, setHtMediaUrls] = useState<string[]>([]);
  const [htInst, setHtInst] = useState('');
  const [htImportant, setHtImportant] = useState('');
  const [htTC, setHtTC] = useState('');
  const [htTiming, setHtTiming] = useState('');
  const [htChild, setHtChild] = useState<any>(null);
  const [htRooms, setHtRooms] = useState<any[]>([]);
  const [htTrending, setHtTrending] = useState(false);

  const [editingTkIdx, setEditingTkIdx] = useState<number | null>(null);
  const [tkName, setTkName] = useState('');
  const [tkPrice, setTkPrice] = useState(0);
  const [tkInfo, setTkInfo] = useState('');
  const [tkAddInfo, setTkAddInfo] = useState('');
  const [tkImage, setTkImage] = useState('');
  const [tkMediaUrls, setTkMediaUrls] = useState<string[]>([]);
  const [tkInst, setTkInst] = useState('');
  const [tkImportant, setTkImportant] = useState('');
  const [tkTC, setTkTC] = useState('');
  const [tkTiming, setTkTiming] = useState('');
  const [tkChild, setTkChild] = useState<any>(null);
  const [tkCats, setTkCats] = useState<any[]>([]);
  const [tkTrending, setTkTrending] = useState(false);
  const [tkInstantVoucher, setTkInstantVoucher] = useState(true);
  const [tkValidityDays, setTkValidityDays] = useState<number>(0);
  const [tkAllowResale, setTkAllowResale] = useState(false);
  const [tkReqCheck, setTkReqCheck] = useState(false);
  const [tkMarketplaceEnabled, setTkMarketplaceEnabled] = useState(false);
  const [tkGygUrl, setTkGygUrl] = useState('');
  const [tkViatorUrl, setTkViatorUrl] = useState('');
  const [tkTripadvisorUrl, setTkTripadvisorUrl] = useState('');
  const [tkKlookUrl, setTkKlookUrl] = useState('');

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

  const [editingPkgIdx, setEditingPkgIdx] = useState<number | null>(null);
  const [pkgTitle, setPkgTitle] = useState('');
  const [pkgCategory, setPkgCategory] = useState('');
  const [pkgDest, setPkgDest] = useState('');
  const [pkgPub, setPkgPub] = useState(0);
  const [pkgNet, setPkgNet] = useState(0);
  const [pkgDays, setPkgDays] = useState(0);
  const [pkgTags, setPkgTags] = useState('');
  const [pkgImg, setPkgImg] = useState('');
  const [pkgRating, setPkgRating] = useState(5);
  const [pkgVideoUrl, setPkgVideoUrl] = useState('');
  const [pkgMediaUrls, setPkgMediaUrls] = useState<string[]>([]);
  const [pkgDesc, setPkgDesc] = useState('');
  const [pkgInst, setPkgInst] = useState('');
  const [pkgImportant, setPkgImportant] = useState('');
  const [pkgTC, setPkgTC] = useState('');
  const [pkgTiming, setPkgTiming] = useState('');
  const [pkgChild, setPkgChild] = useState<any>(null);
  const [pkgItinerary, setPkgItinerary] = useState<any[]>([]);
  const [pkgTrending, setPkgTrending] = useState(false);
  const [pkgReqCheck, setPkgReqCheck] = useState(false);

  const [trName, setTrName] = useState('');
  const [trCar, setTrCar] = useState(0);
  const [trMpv, setTrMpv] = useState(0);
  const [trVan7, setTrVan7] = useState(0);
  const [trVan13, setTrVan13] = useState(0);
  const [trImage, setTrImage] = useState('');
  const [trMediaUrls, setTrMediaUrls] = useState<string[]>([]);
  const [trInst, setTrInst] = useState('');
  const [trImportant, setTrImportant] = useState('');
  const [trTC, setTrTC] = useState('');
  const [trTiming, setTrTiming] = useState('');
  const [trTrending, setTrTrending] = useState(false);
  const [trReqCheck, setTrReqCheck] = useState(false);
  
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
    try {
      const res = await apiFetch('/api/smtp-config', {
        cache: 'no-store',
        headers: getAdminAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) {
          loadedFromServer = true;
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
          if (data.persistedInDatabase && data.smtpUser && data.hasPass) {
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
            <strong>Tap to Pay via Stripe (${formatMyr(exactInvoicePayableMyr)}):</strong> <a href="${customPayUrl}" style="color:#111827;font-weight:700;text-decoration:underline;">${customPayUrl}</a>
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
          policyNote: 'Your official PDF invoice with your direct Stripe payment link is attached.',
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

  const toUrlArray = (val: unknown): string[] => {
    if (Array.isArray(val)) return val.map((s) => String(s).trim()).filter(Boolean);
    if (typeof val === 'string') return val.split(',').map((s) => s.trim()).filter(Boolean);
    return [];
  };

  const handleSavePackage = (e?: any) => {
    if (e?.preventDefault) e.preventDefault();
    const pkg = {
      id: editingPkgIdx === -1 ? `pkg-${Date.now()}` : packages[editingPkgIdx!].id,
      title: pkgTitle,
      description: pkgDesc,
      destination: pkgDest,
      duration_days: Number(pkgDays) || 1,
      image: pkgImg || 'kl',
      videoUrl: pkgVideoUrl,
      mediaUrls: toUrlArray(pkgMediaUrls),
      category: pkgCategory || 'Packages',
      tags: typeof pkgTags === 'string' ? pkgTags.split(',').map((s: string) => s.trim()).filter(Boolean) : pkgTags,
      base_price: Number(pkgPub) || 0,
      net_price: Number(pkgNet) || 0,
      childPolicy: pkgChild ? pkgChild.toString() : undefined,
      importantInfo: pkgImportant,
      termsAndConditions: pkgTC,
      instructions: pkgInst,
      timings: pkgTiming,
      itinerary: pkgItinerary,
      rating: Number(pkgRating) || 5,
      trending: Boolean(pkgTrending),
      requiresAvailabilityCheck: Boolean(pkgReqCheck)
    };
    if (editingPkgIdx === -1) onUpdatePackages([...packages, pkg]);
    else onUpdatePackages(packages.map((p: any, i: number) => i === editingPkgIdx ? { ...p, ...pkg } : p));
    setEditingPkgIdx(null);
    showToast('Malaysia Package & Photos Saved!');
  };
  const handleDeletePackage = (i?: any) => {
    const targetIdx = typeof i === 'number' ? i : editingPkgIdx;
    if (targetIdx !== null && targetIdx >= 0) {
      onUpdatePackages(packages.filter((_: any, idx: number) => idx !== targetIdx));
      setEditingPkgIdx(null);
      showToast('Package Deleted');
    }
  };
  
  const handleSaveTransport = (e?: any) => {
    if (e?.preventDefault) e.preventDefault();
    const tr = {
      id: editingTrIdx === -1 ? `tr-${Date.now()}` : transport[editingTrIdx!].id,
      name: trName,
      car: Number(trCar) || 0,
      mpv: Number(trMpv) || 0,
      van7: Number(trVan7) || 0,
      van13: Number(trVan13) || 0,
      childPolicy: trChild ? trChild.toString() : undefined,
      image: trImage || 'transfer',
      mediaUrls: toUrlArray(trMediaUrls),
      importantInfo: trImportant,
      termsAndConditions: trTC,
      instructions: trInst,
      timings: trTiming,
      trending: Boolean(trTrending),
      requiresAvailabilityCheck: Boolean(trReqCheck)
    };
    if (editingTrIdx === -1) onUpdateTransport([...transport, tr]);
    else onUpdateTransport(transport.map((t: any, i: number) => i === editingTrIdx ? { ...t, ...tr } : t));
    setEditingTrIdx(null);
    showToast('Tour / Transfer Route & Photos Saved!');
  };
  const handleDeleteTransport = (i?: any) => {
    const targetIdx = typeof i === 'number' ? i : editingTrIdx;
    if (targetIdx !== null && targetIdx >= 0) {
      onUpdateTransport(transport.filter((_: any, idx: number) => idx !== targetIdx));
      setEditingTrIdx(null);
      showToast('Transport Route Deleted');
    }
  };
  
  const handleSaveHotel = (e?: any) => {
    if (e?.preventDefault) e.preventDefault();
    const ht = {
      id: editingHtIdx === -1 ? `ht-${Date.now()}` : hotels[editingHtIdx!].id,
      name: htName,
      cat: htCat || '4-Star',
      price: Number(htPrice) || 0,
      roomCategories: Array.isArray(htRooms) && htRooms.length > 0 ? htRooms : [{ name: 'Standard Room', price: Number(htPrice) || 0, pax: 2 }],
      childPolicy: htChild ? htChild.toString() : undefined,
      image: htImage || 'hotel',
      mediaUrls: toUrlArray(htMediaUrls),
      importantInfo: htImportant,
      termsAndConditions: htTC,
      instructions: htInst,
      timings: htTiming,
      trending: Boolean(htTrending)
    };
    if (editingHtIdx === -1) onUpdateHotels([...hotels, ht]);
    else onUpdateHotels(hotels.map((h: any, i: number) => i === editingHtIdx ? { ...h, ...ht } : h));
    setEditingHtIdx(null);
    showToast('Hotel Contract & Photos Saved!');
  };
  const handleDeleteHotel = (i?: any) => {
    const targetIdx = typeof i === 'number' ? i : editingHtIdx;
    if (targetIdx !== null && targetIdx >= 0) {
      onUpdateHotels(hotels.filter((_: any, idx: number) => idx !== targetIdx));
      setEditingHtIdx(null);
      showToast('Hotel Removed');
    }
  };

  const handleSaveTicket = (e?: any) => {
    if (e?.preventDefault) e.preventDefault();
    const needsVerification = Boolean(tkReqCheck) || !Boolean(tkInstantVoucher);
    const tk = {
      id: editingTkIdx === -1 ? `tk-${Date.now()}` : tickets[editingTkIdx!].id,
      name: tkName,
      ticketCategories: tkCats,
      price: Number(tkPrice) || 0,
      childPolicy: tkChild ? tkChild.toString() : undefined,
      info: tkInfo,
      addInfo: tkAddInfo,
      image: tkImage || 'petronas',
      mediaUrls: toUrlArray(tkMediaUrls),
      importantInfo: tkImportant,
      termsAndConditions: tkTC,
      instructions: tkInst,
      timings: tkTiming,
      trending: Boolean(tkTrending),
      instantVoucher: !needsVerification && Boolean(tkInstantVoucher),
      requiresAvailabilityCheck: needsVerification,
      validityDays: Number(tkValidityDays) || 0,
      allowResale: Boolean(tkAllowResale),
      marketplaceEnabled: Boolean(tkMarketplaceEnabled),
      getyourguideUrl: tkGygUrl.trim(),
      klookUrl: tkKlookUrl.trim(),
      viatorUrl: tkViatorUrl.trim(),
      tripadvisorUrl: tkTripadvisorUrl.trim()
    };
    if (editingTkIdx === -1) onUpdateTickets([...tickets, tk]);
    else onUpdateTickets(tickets.map((t: any, i: number) => i === editingTkIdx ? { ...t, ...tk } : t));
    setEditingTkIdx(null);
    showToast('Attraction Ticket, Policy & Photos Saved!');
  };
  const handleDeleteTicket = (i?: any) => {
    const targetIdx = typeof i === 'number' ? i : editingTkIdx;
    if (targetIdx !== null && targetIdx >= 0) {
      onUpdateTickets(tickets.filter((_: any, idx: number) => idx !== targetIdx));
      setEditingTkIdx(null);
      showToast('Attraction Deleted');
    }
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

  return (
    <div className="flex h-screen bg-zinc-100 overflow-hidden font-sans">
      {/* Sidebar */}
      <div className="w-72 bg-zinc-950 text-zinc-400 flex flex-col shrink-0">
        <div className="p-6 border-b border-zinc-800 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-zinc-900 border border-zinc-800 p-1 flex items-center justify-center shrink-0">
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
          <div>
            <div className="text-xl font-black text-white tracking-tighter leading-none">GFK ADMIN</div>
            <div className="text-[10px] font-bold text-zinc-500 mt-1 uppercase tracking-widest truncate max-w-[165px]">
              {staffProfile.fullName} · {staffProfile.staffRole === 'super_admin' ? 'Super Admin' : staffProfile.staffRole}
            </div>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-1">
          {[
            { id: 'reservations', icon: Calendar, label: 'Reservations' },
            { id: 'flight_inquiries', icon: Plane, label: `Flight Inquiries (${(flightInquiries || []).filter((i: any) => i.status === 'NEW').length})` },
            { id: 'settings', icon: Crop, label: 'Logo Cropping & Homepage CMS' },
            { id: 'packages', icon: PackageIcon, label: 'Malaysia Packages' },
            { id: 'attractions', icon: FileText, label: 'Attraction Tickets' },
            { id: 'hotels', icon: Building2, label: 'Hotel Contracts' },
            { id: 'transport', icon: Globe, label: 'Transport Routes' },
            { id: 'allotments', icon: MapPin, label: 'Allotment Slots' },
            ...(FEATURES.B2B_AGENTS_ENABLED
              ? [{ id: 'agents', icon: Users, label: 'B2B Agents' }]
              : []),
            { id: 'currency_fx', icon: RefreshCw, label: 'Currency & FX Buffer' },
            { id: 'accounts_invoices', icon: DollarSign, label: 'Accounts & Invoices' },
            {
              id: 'supplier_api',
              icon: Plug,
              label:
                (bookings || []).filter((b: any) => b.supplierFulfillmentStatus === 'OPS_FALLBACK_REQUIRED').length > 0
                  ? `Supplier API Hub (${(bookings || []).filter((b: any) => b.supplierFulfillmentStatus === 'OPS_FALLBACK_REQUIRED').length})`
                  : 'Supplier API Hub'
            },
            { id: 'globaltix_sync_status', icon: Activity, label: 'GlobalTix Sync Status' },
            { id: 'emails', icon: Mail, label: 'Emails & Layouts' },
            {
              id: 'team_access',
              icon: Shield,
              label:
                staffProfile.staffRole === 'super_admin'
                  ? 'Company Staff & Access'
                  : 'My Login & Password'
            }
          ]
            .filter(
              (t) =>
                t.id === 'team_access' ||
                staffProfile.staffRole === 'super_admin' ||
                staffProfile.allowedTabs.length === 0 ||
                staffProfile.allowedTabs.includes(t.id)
            )
            .map(t => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`w-full flex items-center px-4 py-3 rounded-xl text-sm font-bold transition-all ${activeTab === t.id ? 'bg-white text-zinc-900 shadow-md' : 'hover:bg-zinc-900 hover:text-white'}`}
            >
              <t.icon className={`w-4 h-4 mr-3 ${activeTab === t.id ? 'text-zinc-900' : 'text-zinc-500'}`} />
              {t.label}
            </button>
          ))}
        </div>
        <div className="p-4 border-t border-zinc-800 space-y-2">
          {onAdminLogout && (
            <button
              type="button"
              onClick={onAdminLogout}
              className="w-full py-2.5 bg-red-600/20 border border-red-500/40 text-red-300 rounded-xl font-bold hover:bg-red-600/30 text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <Lock className="w-4 h-4" />
              Lock Admin Portal
            </button>
          )}
          <button onClick={() => window.location.href = '/'} className="w-full py-3 bg-zinc-800 text-white rounded-xl font-bold hover:bg-zinc-700 text-sm">Exit Admin</button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto relative bg-zinc-50">
        <div className="p-8 lg:p-12 max-w-7xl mx-auto">
          {/* Header */}
          <div className="mb-8">
            <h1 className="text-3xl font-black text-zinc-950 tracking-tight">System Dashboard</h1>
            <p className="text-sm font-bold text-zinc-500 mt-2">Manage inventory, bookings, and system settings.</p>
          </div>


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
      {activeTab === 'packages' && (
        <div className="space-y-6 animate-fade-in">
          <div className="flex justify-between items-center bg-zinc-50 px-6 py-4 rounded-3xl border border-zinc-150">
            <div>
              <h2 className="text-xl font-black text-zinc-950">Packages</h2>
              <p className="text-xs font-bold text-zinc-400 mt-0.5">Manage tour packages, cover images &amp; multi-photo galleries</p>
            </div>
          </div>
          <div className="bg-white rounded-3xl border border-zinc-250 p-6">
            <div className="space-y-4">
              {packages.map((p: any, i: number) => {
                const thumbSrc = resolveCatalogPhoto(p.image || p.imageUrl, IMAGE_MAP, 'kl');
                const extraPhotos = Array.isArray(p.mediaUrls) ? p.mediaUrls.filter(Boolean) : [];
                const extraCount = extraPhotos.length;
                return (
                <div key={i} className="flex flex-wrap items-center justify-between gap-3 p-4 border border-zinc-100 rounded-xl">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex items-center gap-1 shrink-0">
                      <img
                        src={thumbSrc}
                        alt={p.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => { (e.target as HTMLImageElement).src = IMAGE_MAP.kl; }}
                        className="w-16 h-12 rounded-xl object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                      />
                      {extraPhotos.slice(0, 2).map((u: string, pIdx: number) => (
                        <img
                          key={pIdx}
                          src={resolveCatalogPhoto(u, IMAGE_MAP, 'kl')}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="hidden sm:block w-10 h-12 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                        />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-zinc-900 flex items-center gap-2 flex-wrap">
                        <span className="truncate">{p.title}</span>
                        {p.trending && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                            <Flame className="w-3 h-3" /> Trending
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-500 flex items-center gap-2 flex-wrap mt-0.5">
                        <span>{p.destination} • {p.duration_days || p.days || 1} Days • RM {p.base_price}</span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md tabular-nums">
                          <Camera className="w-3 h-3" /> {1 + extraCount} {1 + extraCount === 1 ? 'photo' : 'photos'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        const updated = packages.map((item: any, idx: number) => idx === i ? { ...item, trending: !item.trending } : item);
                        onUpdatePackages(updated);
                        showToast(!p.trending ? 'Marked as Trending Package' : 'Removed from Trending');
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                        p.trending ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-100 text-zinc-600 hover:bg-amber-100'
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5" />
                      <span>{p.trending ? 'Trending On' : 'Set Trending'}</span>
                    </button>
                    <button onClick={() => { setEditingPkgIdx(i); setPkgTitle(p.title); setPkgDesc(p.description); setPkgDest(p.destination); setPkgDays(p.duration_days || p.days || 1); setPkgImg(p.image || p.imageUrl || ''); setPkgVideoUrl(p.videoUrl || ''); setPkgMediaUrls(toUrlArray(p.mediaUrls)); setPkgCategory(p.category || 'Packages'); setPkgTags(Array.isArray(p.tags) ? p.tags.join(', ') : (p.tags || '')); setPkgNet(p.net_price || p.pricing?.net || 0); setPkgPub(p.base_price || p.pricing?.published || 0); setPkgChild(p.childPolicy || ''); setPkgImportant(p.importantInfo || p.importantNotes || ''); setPkgTC(p.termsAndConditions || ''); setPkgInst(p.instructions || ''); setPkgTiming(p.timings || p.timing || ''); setPkgItinerary(p.itinerary || []); setPkgRating(p.rating || 5); setPkgTrending(Boolean(p.trending)); setPkgReqCheck(Boolean(p.requiresAvailabilityCheck)); }} className="px-3 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs inline-flex items-center gap-1 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" /> Edit &amp; Photos
                    </button>
                    <button onClick={() => handleDeletePackage(i)} className="text-red-500 hover:text-red-700 font-bold text-sm cursor-pointer">Delete</button>
                  </div>
                </div>
                );
              })}
              <div className="p-4 border border-zinc-200 border-dashed rounded-xl text-center bg-zinc-50">
                <button onClick={() => { setEditingPkgIdx(-1); setPkgTitle(''); setPkgDesc(''); setPkgDest(''); setPkgDays(3); setPkgImg(''); setPkgVideoUrl(''); setPkgMediaUrls([]); setPkgCategory('Packages'); setPkgTags('Luxury, Malaysia'); setPkgNet(0); setPkgPub(0); setPkgChild(''); setPkgImportant(''); setPkgTC(''); setPkgInst(''); setPkgTiming(''); setPkgItinerary([]); setPkgRating(5); setPkgTrending(false); setPkgReqCheck(false); }} className="text-sm font-bold text-zinc-900 hover:text-rose-600 cursor-pointer">+ Add Malaysia Package</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- TRANSPORT & TOURS TAB --- */}
      {activeTab === 'transport' && (
        <div className="space-y-6 animate-fade-in">
          <div className="flex justify-between items-center bg-zinc-50 px-6 py-4 rounded-3xl border border-zinc-150">
            <div>
              <h2 className="text-xl font-black text-zinc-950">Tours &amp; Transport Routes</h2>
              <p className="text-xs font-bold text-zinc-400 mt-0.5">Manage transfer &amp; tour services, cover photos, and photo galleries</p>
            </div>
          </div>
          <div className="bg-white rounded-3xl border border-zinc-250 p-6">
             <div className="space-y-4">
              <div className="p-4 border border-zinc-200 border-dashed rounded-xl text-center bg-zinc-50">
                <button onClick={() => { setEditingTrIdx(-1); setTrName(''); setTrCar(0); setTrMpv(0); setTrVan7(0); setTrVan13(0); setTrChild(''); setTrImage(''); setTrMediaUrls([]); setTrImportant(''); setTrTC(''); setTrInst(''); setTrTiming(''); setTrTrending(false); setTrReqCheck(false); }} className="text-sm font-bold text-zinc-900 hover:text-rose-600 cursor-pointer">+ Add Tour / Transport Route</button>
              </div>
              {transport.map((t: any, i: number) => {
                const thumbSrc = resolveCatalogPhoto(t.image || t.imageUrl, IMAGE_MAP, 'transfer');
                const extraPhotos = Array.isArray(t.mediaUrls) ? t.mediaUrls.filter(Boolean) : [];
                const extraCount = extraPhotos.length;
                return (
                <div key={i} className="flex flex-wrap items-center justify-between gap-3 p-4 border border-zinc-100 rounded-xl">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex items-center gap-1 shrink-0">
                      <img
                        src={thumbSrc}
                        alt={t.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => { (e.target as HTMLImageElement).src = IMAGE_MAP.transfer; }}
                        className="w-16 h-12 rounded-xl object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                      />
                      {extraPhotos.slice(0, 2).map((u: string, pIdx: number) => (
                        <img
                          key={pIdx}
                          src={resolveCatalogPhoto(u, IMAGE_MAP, 'transfer')}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="hidden sm:block w-10 h-12 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                        />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-zinc-900 flex items-center gap-2 flex-wrap">
                        <span className="truncate">{t.name}</span>
                        {t.trending && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                            <Flame className="w-3 h-3" /> Trending
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-500 flex items-center gap-2 flex-wrap mt-0.5">
                        <span>Car: RM {t.car} · MPV: RM {t.mpv} · Van7: RM {t.van7} · Van13: RM {t.van13}</span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md tabular-nums">
                          <Camera className="w-3 h-3" /> {1 + extraCount} {1 + extraCount === 1 ? 'photo' : 'photos'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        const updated = transport.map((item: any, idx: number) => idx === i ? { ...item, trending: !item.trending } : item);
                        onUpdateTransport(updated);
                        showToast(!t.trending ? 'Marked as Trending Transfer' : 'Removed from Trending');
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                        t.trending ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-100 text-zinc-600 hover:bg-amber-100'
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5" />
                      <span>{t.trending ? 'Trending On' : 'Set Trending'}</span>
                    </button>
                    <button onClick={() => { setEditingTrIdx(i); setTrName(t.name); setTrCar(t.car ?? t.vehicles?.car ?? 0); setTrMpv(t.mpv ?? t.vehicles?.mpv ?? 0); setTrVan7(t.van7 ?? t.vehicles?.van7 ?? 0); setTrVan13(t.van13 ?? t.vehicles?.van13 ?? 0); setTrChild(t.childPolicy || ''); setTrImage(t.image || t.imageUrl || ''); setTrMediaUrls(toUrlArray(t.mediaUrls)); setTrImportant(t.importantInfo || t.importantNotes || ''); setTrTC(t.termsAndConditions || ''); setTrInst(t.instructions || ''); setTrTiming(t.timings || t.timing || ''); setTrTrending(Boolean(t.trending)); setTrReqCheck(Boolean(t.requiresAvailabilityCheck)); }} className="px-3 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs inline-flex items-center gap-1 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" /> Edit &amp; Photos
                    </button>
                    <button onClick={() => handleDeleteTransport(i)} className="text-red-500 hover:text-red-700 font-bold text-sm cursor-pointer">Delete</button>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* --- HOTELS TAB --- */}
      {activeTab === 'hotels' && (
        <div className="space-y-6 animate-fade-in">
          <div className="flex justify-between items-center bg-zinc-50 px-6 py-4 rounded-3xl border border-zinc-150">
            <div>
              <h2 className="text-xl font-black text-zinc-950">Direct Malaysia Hotel Contracts</h2>
              <p className="text-xs font-bold text-zinc-400 mt-0.5">Manage contracted 3-star to 5-star hotels, photos &amp; galleries displayed on the live website</p>
            </div>
          </div>
          <div className="bg-white rounded-3xl border border-zinc-250 p-6">
             <div className="space-y-4">
              <div className="p-4 border border-zinc-200 border-dashed rounded-xl text-center bg-zinc-50">
                <button onClick={() => { setEditingHtIdx(-1); setHtName(''); setHtCat('4-Star'); setHtPrice(0); setHtChild(''); setHtRooms([{ name: 'Standard Room', price: 0, pax: 2 }]); setHtImage(''); setHtMediaUrls([]); setHtImportant(''); setHtTC(''); setHtInst(''); setHtTiming(''); setHtTrending(false); }} className="text-sm font-bold text-zinc-900 hover:text-rose-600 cursor-pointer">+ Add Contracted Hotel</button>
              </div>
              {hotels.map((h: any, i: number) => {
                const thumbSrc = resolveCatalogPhoto(h.image || h.imageUrl, IMAGE_MAP, 'hotel');
                const extraPhotos = Array.isArray(h.mediaUrls) ? h.mediaUrls.filter(Boolean) : [];
                const extraCount = extraPhotos.length;
                return (
                <div key={i} className="flex flex-wrap items-center justify-between gap-3 p-4 border border-zinc-100 rounded-xl">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex items-center gap-1 shrink-0">
                      <img
                        src={thumbSrc}
                        alt={h.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => { (e.target as HTMLImageElement).src = IMAGE_MAP.hotel; }}
                        className="w-16 h-12 rounded-xl object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                      />
                      {extraPhotos.slice(0, 2).map((u: string, pIdx: number) => (
                        <img
                          key={pIdx}
                          src={resolveCatalogPhoto(u, IMAGE_MAP, 'hotel')}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="hidden sm:block w-10 h-12 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                        />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-zinc-900 flex items-center gap-2 flex-wrap">
                        <span className="truncate">{h.name}</span>
                        {h.trending && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                            <Flame className="w-3 h-3" /> Trending
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-500 flex items-center gap-2 flex-wrap mt-0.5">
                        <span>{h.cat} · RM {h.price} / night</span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md tabular-nums">
                          <Camera className="w-3 h-3" /> {1 + extraCount} {1 + extraCount === 1 ? 'photo' : 'photos'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        const updated = hotels.map((item: any, idx: number) => idx === i ? { ...item, trending: !item.trending } : item);
                        onUpdateHotels(updated);
                        showToast(!h.trending ? 'Marked as Trending Stay' : 'Removed from Trending');
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                        h.trending ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-100 text-zinc-600 hover:bg-amber-100'
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5" />
                      <span>{h.trending ? 'Trending On' : 'Set Trending'}</span>
                    </button>
                    <button onClick={() => { setEditingHtIdx(i); setHtName(h.name); setHtCat(h.cat || h.category || '4-Star'); setHtPrice(h.price || h.priceOptions?.[0]?.price || 0); setHtChild(h.childPolicy || ''); setHtRooms(Array.isArray(h.roomCategories) ? h.roomCategories : [{ name: 'Standard Room', price: h.price || 0, pax: 2 }]); setHtImage(h.image || h.imageUrl || ''); setHtMediaUrls(toUrlArray(h.mediaUrls)); setHtImportant(h.importantInfo || h.importantNotes || ''); setHtTC(h.termsAndConditions || ''); setHtInst(h.instructions || ''); setHtTiming(h.timings || h.timing || ''); setHtTrending(Boolean(h.trending)); }} className="px-3 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs inline-flex items-center gap-1 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" /> Edit &amp; Photos
                    </button>
                    <button onClick={() => handleDeleteHotel(i)} className="text-red-500 hover:text-red-700 font-bold text-sm cursor-pointer">Delete</button>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* --- ATTRACTIONS TAB --- */}
      {activeTab === 'attractions' && (
        <div className="space-y-6 animate-fade-in">
          <div className="flex justify-between items-center bg-zinc-50 px-6 py-4 rounded-3xl border border-zinc-150">
            <div>
              <h2 className="text-xl font-black text-zinc-950">Attractions &amp; Tickets</h2>
              <p className="text-xs font-bold text-zinc-400 mt-0.5">Manage attraction passes, photos &amp; galleries, and marketplace promotion</p>
            </div>
          </div>
          <div className="bg-white rounded-3xl border border-zinc-250 p-6">
             <div className="space-y-4">
              <div className="p-4 border border-zinc-200 border-dashed rounded-xl text-center bg-zinc-50">
                <button onClick={() => { setEditingTkIdx(-1); setTkName(''); setTkCats([]); setTkPrice(0); setTkChild(''); setTkInfo(''); setTkAddInfo(''); setTkImage(''); setTkMediaUrls([]); setTkImportant(''); setTkTC(''); setTkInst(''); setTkTiming(''); setTkTrending(false); setTkInstantVoucher(true); setTkValidityDays(15); setTkAllowResale(false); setTkReqCheck(false); setTkMarketplaceEnabled(false); setTkGygUrl(''); setTkViatorUrl(''); setTkTripadvisorUrl(''); setTkKlookUrl(''); }} className="text-sm font-bold text-zinc-900 hover:text-rose-600 cursor-pointer">+ Add Attraction</button>
              </div>
              {tickets.map((t: any, i: number) => {
                const thumbSrc = resolveCatalogPhoto(t.image || t.imageUrl, IMAGE_MAP, 'petronas');
                const extraPhotos = Array.isArray(t.mediaUrls) ? t.mediaUrls.filter(Boolean) : [];
                const extraCount = extraPhotos.length;
                const isInstant = isInstantVoucherProduct(t);
                const valDays = Number(t.validityDays || 0);
                return (
                <div key={i} className="flex flex-wrap items-center justify-between gap-3 p-4 border border-zinc-100 rounded-xl">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="flex items-center gap-1 shrink-0">
                      <img
                        src={thumbSrc}
                        alt={t.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => { (e.target as HTMLImageElement).src = IMAGE_MAP.petronas; }}
                        className="w-16 h-12 rounded-xl object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                      />
                      {extraPhotos.slice(0, 2).map((u: string, pIdx: number) => (
                        <img
                          key={pIdx}
                          src={resolveCatalogPhoto(u, IMAGE_MAP, 'petronas')}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="hidden sm:block w-10 h-12 rounded-lg object-cover bg-zinc-100 border border-zinc-200 shrink-0"
                        />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-zinc-900 flex items-center gap-2 flex-wrap">
                        <span className="truncate">{t.name}</span>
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
                        {t.marketplaceEnabled && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-extrabold">
                            Marketplace Promoted
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-500 flex items-center gap-2 flex-wrap mt-0.5">
                        <span>RM {t.price} · {t.info}</span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md tabular-nums">
                          <Camera className="w-3 h-3" /> {1 + extraCount} {1 + extraCount === 1 ? 'photo' : 'photos'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        const updated = tickets.map((item: any, idx: number) => idx === i ? { ...item, trending: !item.trending, marketplaceEnabled: !item.trending ? true : item.marketplaceEnabled } : item);
                        onUpdateTickets(updated);
                        showToast(!t.trending ? 'Marked as Trending Activity' : 'Removed from Trending');
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                        t.trending ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-100 text-zinc-600 hover:bg-amber-100'
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5" />
                      <span>{t.trending ? 'Trending On' : 'Set Trending'}</span>
                    </button>
                    <button onClick={() => { setEditingTkIdx(i); setTkName(t.name); setTkCats(t.ticketCategories || []); setTkPrice(t.price || t.priceOptions?.[0]?.price || 0); setTkChild(t.childPolicy || ''); setTkInfo(t.info || ''); setTkAddInfo(t.addInfo || t.additionalInfo || ''); setTkImage(t.image || t.imageUrl || ''); setTkMediaUrls(toUrlArray(t.mediaUrls)); setTkImportant(t.importantInfo || t.importantNotes || ''); setTkTC(t.termsAndConditions || ''); setTkInst(t.instructions || ''); setTkTiming(t.timings || t.timing || ''); setTkTrending(Boolean(t.trending)); setTkInstantVoucher(t.instantVoucher !== false && !t.requiresAvailabilityCheck); setTkValidityDays(Number(t.validityDays) || 0); setTkAllowResale(Boolean(t.allowResale)); setTkReqCheck(Boolean(t.requiresAvailabilityCheck) || t.instantVoucher === false); setTkMarketplaceEnabled(Boolean(t.marketplaceEnabled ?? t.trending)); setTkGygUrl(t.getyourguideUrl || ''); setTkViatorUrl(t.viatorUrl || ''); setTkTripadvisorUrl(t.tripadvisorUrl || ''); setTkKlookUrl(t.klookUrl || ''); }} className="px-3 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs inline-flex items-center gap-1 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" /> Edit &amp; Photos
                    </button>
                    <button onClick={() => handleDeleteTicket(i)} className="text-red-500 hover:text-red-700 font-bold text-sm cursor-pointer">Delete</button>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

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

      {/* --- SETTINGS / HOMEPAGE & BRAND CMS TAB --- */}
      {activeTab === 'settings' && (
        <HomepageCmsPanel
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          showToast={showToast}
          onSwitchTab={setActiveTab}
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
      {/* 1. Package Form Modal */}
      {editingPkgIdx !== null && (
        <div className="fixed inset-0 bg-zinc-950/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2rem] p-6 sm:p-8 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-zinc-100">
            <h3 className="text-2xl font-black text-zinc-950 mb-6">
              {editingPkgIdx === -1 ? 'Add New Package' : 'Edit Package Details'}
            </h3>
            <form onSubmit={handleSavePackage} className="space-y-4 text-xs font-bold text-zinc-600">
              <div>
                <label className="block text-zinc-500 mb-1">Package Title</label>
                <input
                  required
                  value={pkgTitle}
                  onChange={(e) => setPkgTitle(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  placeholder="e.g. Langkawi Overwater Spa Day"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-zinc-500 mb-1">Category Category</label>
                  <select
                    value={pkgCategory}
                    onChange={(e) => setPkgCategory(e.target.value as any)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  >
                    <option value="Packages">Packages</option>
                    <option value="Transport">Transport</option>
                    <option value="Attractions">Attractions</option>
                    <option value="Food & Dining">Food & Dining</option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Destination Location</label>
                  <input
                    required
                    value={pkgDest}
                    onChange={(e) => setPkgDest(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                    placeholder="e.g. Penang, George Town"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-zinc-500 mb-1">Public Ticket Price (RM)</label>
                  <input
                    required
                    type="number"
                    value={pkgPub}
                    onChange={(e) => setPkgPub(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                    placeholder="Base public retail rate"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Agent Net Contract Price (RM)</label>
                  <input
                    required
                    type="number"
                    value={pkgNet}
                    onChange={(e) => setPkgNet(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                    placeholder="Base agent cost"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-zinc-500 mb-1">Duration Days</label>
                  <input
                    type="number"
                    value={pkgDays}
                    onChange={(e) => setPkgDays(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Tags (Comma Separated)</label>
                  <input
                    value={pkgTags}
                    onChange={(e) => setPkgTags(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                    placeholder="e.g. Adventure, Beach"
                  />
                </div>
              </div>

              <CatalogPhotoManager
                coverImage={pkgImg}
                onChangeCover={setPkgImg}
                galleryImages={pkgMediaUrls}
                onChangeGallery={setPkgMediaUrls}
                scope="packages"
                imageMap={IMAGE_MAP}
                fallbackKey="kl"
                coverLabel="Package Cover Photo"
                galleryLabel="Package Photo Gallery"
                onToast={showToast}
              />

              <div>
                <label className="block text-zinc-500 mb-1">Rating</label>
                <input
                  value={pkgRating}
                  onChange={(e) => setPkgRating(e.target.value)}
                  type="number" step="0.1"
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  placeholder="4.5"
                />
              </div>

              <div>
                <label className="block text-zinc-500 mb-1">Promo Video YouTube/Embed URL (Optional)</label>
                <input
                  value={pkgVideoUrl}
                  onChange={(e) => setPkgVideoUrl(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  placeholder="https://www.youtube.com/watch?v=..."
                />
              </div>

              <div>
                <label className="block text-zinc-500 mb-1">Vibe & Description</label>
                <textarea
                  required
                  rows={2}
                  value={pkgDesc}
                  onChange={(e) => setPkgDesc(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none"
                />
              </div>

              <div>
                <label className="block text-zinc-500 mb-1">Blackout dates or instructions</label>
                <textarea
                  rows={2}
                  value={pkgInst}
                  onChange={(e) => setPkgInst(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none"
                  placeholder="e.g. Surcharges apply on national day holidays"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Points to be noted / Important Info</label>
                <textarea rows={2} value={pkgImportant} onChange={(e) => setPkgImportant(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none" placeholder="Important points..." />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-zinc-700 font-bold">
                    Terms &amp; Conditions (Shown at Checkout &amp; Voucher)
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {ACTIVITY_TC_PRESETS.filter((p) =>
                      ['Package 30% Deposit', 'Availability Check First', 'Strict No-Cancellation'].includes(p.label)
                    ).map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setPkgTC(preset.text)}
                        className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10px] font-bold border border-emerald-200 cursor-pointer"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea rows={3} value={pkgTC} onChange={(e) => setPkgTC(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-semibold text-xs text-zinc-900 outline-none resize-y" placeholder="Strict No-Cancellation Policy once paid (30% package deposit accepted)..." />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Timings</label>
                <input value={pkgTiming} onChange={(e) => setPkgTiming(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none" placeholder="e.g. 09:00 AM - 05:00 PM" />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Child Policy</label>
                <textarea rows={2} value={pkgChild} onChange={(e) => setPkgChild(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none" placeholder="Child policy..." />
              </div>

              <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pkgReqCheck}
                    onChange={(e) => setPkgReqCheck(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span className="font-extrabold text-zinc-900">
                    Require Availability Verification Before Payment (RM 0 Inquiry First)
                  </span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pkgTrending}
                    onChange={(e) => setPkgTrending(e.target.checked)}
                    className="w-4 h-4 accent-amber-500 rounded"
                  />
                  <span className="font-extrabold text-zinc-900 inline-flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-amber-600" />
                    Mark as Trending Holiday Package (Direct Website Feature)
                  </span>
                </label>
              </div>

              <div className="pt-2 border-t border-zinc-100">
                <div className="flex justify-between items-center mb-2">
                  <label className="block text-zinc-500">Day-by-Day Itinerary</label>
                  <button type="button" onClick={() => setPkgItinerary([...pkgItinerary, { day: pkgItinerary.length + 1, title: '', activities: '' }])} className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-md">
                    + Add Day
                  </button>
                </div>
                <div className="space-y-3">
                  {pkgItinerary.map((day, i) => (
                    <div key={i} className="bg-zinc-50 border border-zinc-200 p-3 rounded-xl relative">
                      <button type="button" onClick={() => setPkgItinerary(pkgItinerary.filter((_, idx) => idx !== i))} className="absolute top-2 right-2 text-rose-500 font-bold text-xs p-1">X</button>
                      <div className="mb-2">
                        <span className="text-[0.65rem] font-bold text-zinc-400 uppercase">Day {day.day} Title</span>
                        <input value={day.title} onChange={e => { const newIti = [...pkgItinerary]; newIti[i].title = e.target.value; setPkgItinerary(newIti); }} className="w-full p-2 bg-white border border-zinc-200 rounded-lg text-xs font-bold outline-none mt-1" placeholder="e.g. Arrival in Kuala Lumpur" />
                      </div>
                      <div>
                        <span className="text-[0.65rem] font-bold text-zinc-400 uppercase">Activities</span>
                        <textarea value={day.activities} onChange={e => { const newIti = [...pkgItinerary]; newIti[i].activities = e.target.value; setPkgItinerary(newIti); }} className="w-full p-2 bg-white border border-zinc-200 rounded-lg text-xs font-bold outline-none mt-1 resize-none" rows={2} placeholder="e.g. Check-in, evening leisure..." />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="submit"
                  className="flex-1 bg-rose-600 text-white py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-rose-700 cursor-pointer border-none"
                >
                  Save Changes
                </button>
                {editingPkgIdx >= 0 && (
                  <button
                    type="button"
                    onClick={handleDeletePackage}
                    className="flex-1 bg-red-50 text-red-600 py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-red-100 cursor-pointer border-none"
                  >
                    Delete Package
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingPkgIdx(null)}
                  className="flex-1 bg-zinc-100 text-zinc-800 py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-zinc-200 cursor-pointer border-none"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Transport Route Modal */}
      {editingTrIdx !== null && (
        <div className="fixed inset-0 bg-zinc-950/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2rem] p-6 sm:p-8 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-zinc-100">
            <h3 className="text-2xl font-black text-zinc-950 mb-6">
              {editingTrIdx === -1 ? 'Add Private Route' : 'Edit Route Rates'}
            </h3>
            <form onSubmit={handleSaveTransport} className="space-y-4 text-xs font-bold text-zinc-600">
              <div>
                <label className="block text-zinc-500 mb-1">Route Connection</label>
                <input
                  required
                  value={trName}
                  onChange={(e) => setTrName(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  placeholder="e.g. Penang Jetty - Batu Ferringhi Hotel"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-500 mb-1">Car Rate (1-3 Pax) (RM)</label>
                  <input
                    required
                    type="number"
                    value={trCar}
                    onChange={(e) => setTrCar(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">MPV Rate (4-5 Pax) (RM)</label>
                  <input
                    required
                    type="number"
                    value={trMpv}
                    onChange={(e) => setTrMpv(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Van-7 Rate (RM)</label>
                  <input
                    required
                    type="number"
                    value={trVan7}
                    onChange={(e) => setTrVan7(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Van-13 Rate (RM)</label>
                  <input
                    required
                    type="number"
                    value={trVan13}
                    onChange={(e) => setTrVan13(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  />
                </div>
              </div>

              <CatalogPhotoManager
                coverImage={trImage}
                onChangeCover={setTrImage}
                galleryImages={trMediaUrls}
                onChangeGallery={setTrMediaUrls}
                scope="tours"
                imageMap={IMAGE_MAP}
                fallbackKey="transfer"
                coverLabel="Tour / Transfer Cover Photo"
                galleryLabel="Tour / Transfer Photo Gallery"
                onToast={showToast}
              />

              <div>
                <label className="block text-zinc-500 mb-1">Ferry/Midnight Surcharges Guidelines</label>
                <textarea
                  rows={2}
                  value={trInst}
                  onChange={(e) => setTrInst(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none"
                  placeholder="e.g. midnight pick-up holds 50% surcharges"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Points to be noted / Important Info</label>
                <textarea rows={2} value={trImportant} onChange={(e) => setTrImportant(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none" placeholder="Important points..." />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-zinc-700 font-bold">
                    Terms &amp; Conditions (Shown at Checkout &amp; Voucher)
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {ACTIVITY_TC_PRESETS.filter((p) =>
                      ['Strict No-Cancellation', 'Availability Check First'].includes(p.label)
                    ).map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setTrTC(preset.text)}
                        className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10px] font-bold border border-emerald-200 cursor-pointer"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea rows={3} value={trTC} onChange={(e) => setTrTC(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-semibold text-xs text-zinc-900 outline-none resize-y" placeholder="Strict No-Cancellation Policy once paid (Full Payment or Bank Transfer only)..." />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Timings</label>
                <input value={trTiming} onChange={(e) => setTrTiming(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none" placeholder="e.g. 09:00 AM - 05:00 PM" />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Child Policy</label>
                <textarea rows={2} value={trChild} onChange={(e) => setTrChild(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none" placeholder="Child policy..." />
              </div>

              <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={trReqCheck}
                    onChange={(e) => setTrReqCheck(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span className="font-extrabold text-zinc-900">
                    Require Availability Verification First (RM 0 Before Payment)
                  </span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={trTrending}
                    onChange={(e) => setTrTrending(e.target.checked)}
                    className="w-4 h-4 accent-amber-500 rounded"
                  />
                  <span className="font-extrabold text-zinc-900 inline-flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-amber-600" />
                    Mark as Trending Private Transfer (Direct Website Feature)
                  </span>
                </label>
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="submit"
                  className="flex-1 bg-rose-600 text-white py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-rose-700 cursor-pointer border-none"
                >
                  Save Route
                </button>
                {editingTrIdx >= 0 && (
                  <button
                    type="button"
                    onClick={handleDeleteTransport}
                    className="flex-1 bg-red-50 text-red-600 py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-red-100 cursor-pointer border-none"
                  >
                    Delete Route
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingTrIdx(null)}
                  className="flex-1 bg-zinc-100 text-zinc-800 py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-zinc-200 cursor-pointer border-none"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Hotel partner Modal */}
      {editingHtIdx !== null && (
        <div className="fixed inset-0 bg-zinc-950/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2rem] p-6 sm:p-8 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-zinc-100">
            <h3 className="text-2xl font-black text-zinc-950 mb-6">
              {editingHtIdx === -1 ? 'Add Hotel Partner' : 'Modify Hotel Contract'}
            </h3>
            <form onSubmit={handleSaveHotel} className="space-y-4 text-xs font-bold text-zinc-600">
              <div>
                <label className="block text-zinc-500 mb-1">Hotel Property Name</label>
                <input
                  required
                  value={htName}
                  onChange={(e) => setHtName(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-500 mb-1">Accommodation Class</label>
                  <select
                    value={htCat}
                    onChange={(e) => setHtCat(e.target.value as any)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  >
                    <option value="3-Star">3-Star</option>
                    <option value="4-Star">4-Star</option>
                    <option value="5-Star">5-Star</option>
                    <option value="Resort">Resort</option>
                    <option value="Regional">Regional</option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Contract Price per night (RM)</label>
                  <input
                    required
                    type="number"
                    value={htPrice}
                    onChange={(e) => setHtPrice(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  />
                </div>
              </div>

              <CatalogPhotoManager
                coverImage={htImage}
                onChangeCover={setHtImage}
                galleryImages={htMediaUrls}
                onChangeGallery={setHtMediaUrls}
                scope="hotels"
                imageMap={IMAGE_MAP}
                fallbackKey="hotel"
                coverLabel="Hotel Cover Photo"
                galleryLabel="Hotel Room & Property Gallery"
                onToast={showToast}
              />

              <div>
                <label className="block text-zinc-500 mb-1">Blackout dates or Booking constraints</label>
                <textarea
                  rows={2}
                  value={htInst}
                  onChange={(e) => setHtInst(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none"
                  placeholder="e.g. Surcharges apply on Christmas and Hari Raya"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Points to be noted / Important Info</label>
                <textarea rows={2} value={htImportant} onChange={(e) => setHtImportant(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none" placeholder="Important points..." />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-zinc-700 font-bold">
                    Terms &amp; Conditions (Shown at Checkout &amp; Voucher)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setHtTC(
                        'Availability verified with hotel BEFORE payment (RM 0 inquiry first). Strict No-Cancellation Policy once payment link is settled. RM 10/night Tourism Tax applies for non-citizens.'
                      )
                    }
                    className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10px] font-bold border border-emerald-200 cursor-pointer"
                  >
                    + Hotel Availability &amp; No-Cancel
                  </button>
                </div>
                <textarea rows={3} value={htTC} onChange={(e) => setHtTC(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-semibold text-xs text-zinc-900 outline-none resize-y" placeholder="Hotel availability first, strict no-cancellation once settled..." />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Timings</label>
                <input value={htTiming} onChange={(e) => setHtTiming(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none" placeholder="e.g. 09:00 AM - 05:00 PM" />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Child Policy</label>
                <textarea rows={2} value={htChild} onChange={(e) => setHtChild(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none" placeholder="Child policy..." />
              </div>

              <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-2xl">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={htTrending}
                    onChange={(e) => setHtTrending(e.target.checked)}
                    className="w-4 h-4 accent-amber-500 rounded"
                  />
                  <span className="font-extrabold text-zinc-900 inline-flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-amber-600" />
                    Mark as Trending Stay (Direct Website Feature)
                  </span>
                </label>
              </div>

              <div className="pt-2 border-t border-zinc-100">
                <div className="flex justify-between items-center mb-2">
                  <label className="block text-zinc-500">Room Categories</label>
                  <button type="button" onClick={() => setHtRooms([...htRooms, { name: '', price: 0, pax: 2 }])} className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-md">
                    + Add Room
                  </button>
                </div>
                <div className="space-y-3 max-h-48 overflow-y-auto pr-2">
                  {htRooms.map((room, i) => (
                    <div key={i} className="bg-zinc-50 border border-zinc-200 p-3 rounded-xl relative grid grid-cols-1 gap-2">
                      <button type="button" onClick={() => setHtRooms(htRooms.filter((_, idx) => idx !== i))} className="absolute top-2 right-2 text-rose-500 font-bold text-xs p-1">X</button>
                      <div>
                        <span className="text-[0.65rem] font-bold text-zinc-400 uppercase">Room Name</span>
                        <input value={room.name} onChange={e => { const r = [...htRooms]; r[i].name = e.target.value; setHtRooms(r); }} className="w-full p-2 bg-white border border-zinc-200 rounded-lg text-xs font-bold outline-none mt-1" placeholder="e.g. Deluxe Sea View" />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="text-[0.65rem] font-bold text-zinc-400 uppercase">Price / Night (RM)</span>
                          <input type="number" value={room.price} onChange={e => { const r = [...htRooms]; r[i].price = parseInt(e.target.value)||0; setHtRooms(r); }} className="w-full p-2 bg-white border border-zinc-200 rounded-lg text-xs font-bold outline-none mt-1" />
                        </div>
                        <div>
                          <span className="text-[0.65rem] font-bold text-zinc-400 uppercase">Max Pax</span>
                          <input type="number" value={room.pax} onChange={e => { const r = [...htRooms]; r[i].pax = parseInt(e.target.value)||2; setHtRooms(r); }} className="w-full p-2 bg-white border border-zinc-200 rounded-lg text-xs font-bold outline-none mt-1" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="submit"
                  className="flex-1 bg-rose-600 text-white py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-rose-700 cursor-pointer border-none"
                >
                  Save Contract
                </button>
                {editingHtIdx >= 0 && (
                  <button
                    type="button"
                    onClick={handleDeleteHotel}
                    className="flex-1 bg-red-50 text-red-600 py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-red-100 cursor-pointer border-none"
                  >
                    Remove Hotel
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingHtIdx(null)}
                  className="flex-1 bg-zinc-100 text-zinc-800 py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-zinc-200 cursor-pointer border-none"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 4. Ticket Pass Modal */}
      {editingTkIdx !== null && (
        <div className="fixed inset-0 bg-zinc-950/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2rem] p-6 sm:p-8 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-zinc-100">
            <h3 className="text-2xl font-black text-zinc-950 mb-6">
              {editingTkIdx === -1 ? 'Add Attraction Ticket' : 'Edit Ticket Parameters'}
            </h3>
            <form onSubmit={handleSaveTicket} className="space-y-4 text-xs font-bold text-zinc-600">
              <div>
                <label className="block text-zinc-500 mb-1">Attraction Pass Label</label>
                <input
                  required
                  value={tkName}
                  onChange={(e) => setTkName(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-500 mb-1">Single Price (RM)</label>
                  <input
                    required
                    type="number"
                    value={tkPrice}
                    onChange={(e) => setTkPrice(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Voucher &amp; Cancellation Summary Badge</label>
                  <input
                    value={tkInfo}
                    onChange={(e) => setTkInfo(e.target.value)}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                    placeholder="e.g. Instant E-Voucher | 15-Day Open Validity | Non-Refundable"
                  />
                </div>
              </div>

              <div>
                <label className="block text-zinc-500 mb-1">Operational Hours / Duration (Required for Instant E-Voucher)</label>
                <input
                  value={tkAddInfo}
                  onChange={(e) => setTkAddInfo(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none"
                  placeholder="e.g. Daily 9:00 AM - 6:00 PM (Leave blank if slot verification required)"
                />
              </div>

              {/* Ticket Fulfillment, Open Validity & Transfer/Resale Rules */}
              <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-3">
                <div className="text-[11px] font-black uppercase tracking-wider text-emerald-950">
                  Fulfillment Mode, Open Validity &amp; Transfer/Resale Rules (Live Website Checkout)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setTkInstantVoucher(true);
                      setTkReqCheck(false);
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      tkInstantVoucher && !tkReqCheck
                        ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                        : 'bg-white text-zinc-800 border-zinc-200 hover:bg-zinc-50'
                    }`}
                  >
                    <span className="font-black text-xs block">Instant E-Voucher Upon Payment</span>
                    <span className={`text-[11px] block mt-0.5 ${tkInstantVoucher && !tkReqCheck ? 'text-emerald-100' : 'text-zinc-500'}`}>
                      100% Full Payment / Bank Transfer · Auto-issues QR voucher immediately
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTkInstantVoucher(false);
                      setTkReqCheck(true);
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      tkReqCheck || !tkInstantVoucher
                        ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                        : 'bg-white text-zinc-800 border-zinc-200 hover:bg-zinc-50'
                    }`}
                  >
                    <span className="font-black text-xs block">Verify Availability First (RM 0 Inquiry)</span>
                    <span className={`text-[11px] block mt-0.5 ${tkReqCheck || !tkInstantVoucher ? 'text-amber-100' : 'text-zinc-500'}`}>
                      Ops checks slot availability first, then emails direct payment link
                    </span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center pt-1">
                  <div>
                    <label className="block text-[11px] font-extrabold text-zinc-700 mb-1">
                      Open Ticket Validity After Purchase
                    </label>
                    <select
                      value={tkValidityDays}
                      onChange={(e) => setTkValidityDays(Number(e.target.value) || 0)}
                      className="w-full p-2.5 bg-white border border-emerald-200 rounded-xl font-black text-zinc-900 outline-none"
                    >
                      <option value={0}>0 — Fixed Selected Date Only</option>
                      <option value={15}>15 Days Open Validity (From Payment)</option>
                      <option value={30}>30 Days Open Validity (From Payment)</option>
                      <option value={90}>90 Days Open Validity (From Payment)</option>
                    </select>
                  </div>
                  <label className="flex items-start gap-2.5 p-2.5 bg-white border border-emerald-200 rounded-xl cursor-pointer mt-2 sm:mt-4">
                    <input
                      type="checkbox"
                      checked={tkAllowResale}
                      onChange={(e) => setTkAllowResale(e.target.checked)}
                      className="w-4 h-4 accent-emerald-700 rounded mt-0.5 shrink-0"
                    />
                    <span className="text-[11px] font-bold text-zinc-900 leading-snug">
                      Allow Customer Transfer / Resale{' '}
                      <span className="font-normal text-zinc-500 block">
                        Guest may gift or resell unused pass before QR scan
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              <CatalogPhotoManager
                coverImage={tkImage}
                onChangeCover={setTkImage}
                galleryImages={tkMediaUrls}
                onChangeGallery={setTkMediaUrls}
                scope="attractions"
                imageMap={IMAGE_MAP}
                fallbackKey="petronas"
                coverLabel="Attraction Cover Photo"
                galleryLabel="Attraction Gallery Photos"
                onToast={showToast}
              />

              <div>
                <label className="block text-zinc-500 mb-1">Important Redemption Guidelines</label>
                <textarea
                  rows={2}
                  value={tkInst}
                  onChange={(e) => setTkInst(e.target.value)}
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none"
                  placeholder="e.g. Present mobile QR voucher at gate turnstile; Strict No-Cancellation once paid"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Points to be noted / Important Info</label>
                <textarea rows={2} value={tkImportant} onChange={(e) => setTkImportant(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none" placeholder="Important points..." />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-zinc-700 font-bold">
                    Activity Terms &amp; Conditions (Shown at Checkout &amp; Voucher)
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {ACTIVITY_TC_PRESETS.filter((p) => p.label !== 'Package 30% Deposit').map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setTkTC(preset.text)}
                        className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10px] font-bold border border-emerald-200 cursor-pointer"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea rows={3} value={tkTC} onChange={(e) => setTkTC(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-semibold text-xs text-zinc-900 outline-none resize-y" placeholder="Editable per-activity policy shown when customer clicks Terms & Conditions at checkout..." />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Timings</label>
                <input value={tkTiming} onChange={(e) => setTkTiming(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none" placeholder="e.g. 09:00 AM - 05:00 PM" />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Child Policy</label>
                <textarea rows={2} value={tkChild} onChange={(e) => setTkChild(e.target.value)} className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-black text-zinc-900 outline-none resize-none" placeholder="Child policy..." />
              </div>

              <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={tkTrending}
                    onChange={(e) => setTkTrending(e.target.checked)}
                    className="w-4 h-4 accent-amber-500 rounded"
                  />
                  <span className="font-extrabold text-zinc-900 inline-flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-amber-600" />
                    Mark as Trending Activity / Pass
                  </span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={tkMarketplaceEnabled}
                    onChange={(e) => setTkMarketplaceEnabled(e.target.checked)}
                    className="w-4 h-4 accent-emerald-700 rounded"
                  />
                  <span className="font-extrabold text-emerald-950">
                    Promote on External Marketplace Hub (GetYourGuide / Viator / TripAdvisor / Klook)
                  </span>
                </label>
                <input
                  value={tkGygUrl}
                  onChange={(e) => setTkGygUrl(e.target.value)}
                  className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl font-semibold text-zinc-900 outline-none"
                  placeholder="GetYourGuide URL (Optional)"
                />
                <input
                  value={tkViatorUrl}
                  onChange={(e) => setTkViatorUrl(e.target.value)}
                  className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl font-semibold text-zinc-900 outline-none"
                  placeholder="Viator URL (Optional)"
                />
                <input
                  value={tkTripadvisorUrl}
                  onChange={(e) => setTkTripadvisorUrl(e.target.value)}
                  className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl font-semibold text-zinc-900 outline-none"
                  placeholder="TripAdvisor URL (Optional)"
                />
                <input
                  value={tkKlookUrl}
                  onChange={(e) => setTkKlookUrl(e.target.value)}
                  className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl font-semibold text-zinc-900 outline-none"
                  placeholder="Klook URL (Optional)"
                />
              </div>

              <div className="pt-2 border-t border-zinc-100">
                <div className="flex justify-between items-center mb-2">
                  <label className="block text-zinc-500">Ticket Categories</label>
                  <button type="button" onClick={() => setTkCats([...tkCats, { name: '', price: 0, description: '' }])} className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-md">
                    + Add Category
                  </button>
                </div>
                <div className="space-y-3 max-h-48 overflow-y-auto pr-2">
                  {tkCats.map((cat, i) => (
                    <div key={i} className="bg-zinc-50 border border-zinc-200 p-3 rounded-xl relative grid grid-cols-1 gap-2">
                      <button type="button" onClick={() => setTkCats(tkCats.filter((_, idx) => idx !== i))} className="absolute top-2 right-2 text-rose-500 font-bold text-xs p-1">X</button>
                      <div>
                        <span className="text-[0.65rem] font-bold text-zinc-400 uppercase">Category Name</span>
                        <input value={cat.name} onChange={e => { const r = [...tkCats]; r[i].name = e.target.value; setTkCats(r); }} className="w-full p-2 bg-white border border-zinc-200 rounded-lg text-xs font-bold outline-none mt-1" placeholder="e.g. Adult Entry (Non-Malaysian)" />
                      </div>
                      <div className="grid grid-cols-1 gap-2">
                        <div>
                          <span className="text-[0.65rem] font-bold text-zinc-400 uppercase">Price (RM)</span>
                          <input type="number" value={cat.price} onChange={e => { const r = [...tkCats]; r[i].price = parseInt(e.target.value)||0; setTkCats(r); }} className="w-full p-2 bg-white border border-zinc-200 rounded-lg text-xs font-bold outline-none mt-1" />
                        </div>
                        <div>
                          <span className="text-[0.65rem] font-bold text-zinc-400 uppercase">Description</span>
                          <input value={cat.description} onChange={e => { const r = [...tkCats]; r[i].description = e.target.value; setTkCats(r); }} className="w-full p-2 bg-white border border-zinc-200 rounded-lg text-xs font-bold outline-none mt-1" placeholder="e.g. Valid for ages 13+" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="submit"
                  className="flex-1 bg-rose-600 text-white py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-rose-700 cursor-pointer border-none"
                >
                  Save Attraction
                </button>
                {editingTkIdx >= 0 && (
                  <button
                    type="button"
                    onClick={handleDeleteTicket}
                    className="flex-1 bg-red-50 text-red-600 py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-red-100 cursor-pointer border-none"
                  >
                    Delete Entry
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingTkIdx(null)}
                  className="flex-1 bg-zinc-100 text-zinc-800 py-3.5 rounded-full font-black text-xs uppercase tracking-wider hover:bg-zinc-200 cursor-pointer border-none"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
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