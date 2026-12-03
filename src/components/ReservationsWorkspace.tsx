import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Mail,
  Search,
  Send,
  Trash2,
  X
} from 'lucide-react';
import {
  Booking,
  InvoiceTemplateConfig,
  OperationsStatus,
  TransactionalEmailTemplateId
} from '../types';
import {
  classifyServiceHierarchy,
  dispatchTransactionalEmail,
  renderTransactionalEmail,
  resolveActiveBrandLogo,
  resolveBookingMailDispatch
} from '../lib/mailRouting';
import { apiFetch } from '../lib/csrf';
import {
  computeStripeSettlementEta,
  computeVoucherValidUntil,
  isCompletePackageProduct,
  isHotelProduct,
  requiresAvailabilityCheckFirst
} from '../lib/pricing';
import { downloadInvoicePdf, generateInvoicePdfBase64 } from '../lib/invoicePdf';
import { BookingInvoiceEditorPanel } from './InvoiceStudioModal';

type PipelineQueueKey =
  | 'all'
  | 'avail_check'
  | 'awaiting_pay'
  | 'waiting_ops'
  | 'vouchered'
  | 'closed';

type ServiceFilterKey = 'all' | 'packages' | 'hotels' | 'attractions' | 'transfers';

interface ReservationsWorkspaceProps {
  bookings: Booking[];
  onUpdateBookings: (next: Booking[]) => Promise<void>;
  getNormalizedItem: (id: string) => any;
  settings: any[];
  emailSettings?: any[];
  bookingEmail?: string;
  accountsEmail?: string;
  flightsEmail?: string;
  emailHierarchyRouting?: any;
  emailTemplates?: any;
  smtpHost?: string;
  smtpPort?: string;
  smtpUser?: string;
  smtpPass?: string;
  smtpFromName?: string;
  stripeFeePercent?: number;
  stripePayoutWaitDays?: number;
  onTriggerPaymentLink: (
    booking: Booking,
    overrides?: { supplierName?: string; supplierRef?: string; notes?: string; paymentLinkUrl?: string }
  ) => Promise<void>;
  onConfirmAndSendInvoice: (booking: Booking) => Promise<void>;
  onRejectBooking: (booking: Booking) => Promise<void>;
  issuingVoucher: boolean;
  triggerBookingIdInput: string;
  setTriggerBookingIdInput: (val: string) => void;
  lastTriggeredPayLink: {
    bookingId: string;
    url: string;
    stripeUrl?: string;
    email?: string;
  } | null;
  fetchMailLogs: () => void;
  onSaveGlobalInvoiceConfig?: (
    nextCfg: InvoiceTemplateConfig,
    overrides?: {
      bankAccountName?: string;
      bankPartner?: string;
      bankAccountNumber?: string;
      invoiceMessage?: string;
      invoiceLogoUrl?: string;
      silentToast?: boolean;
    }
  ) => Promise<void>;
  onOpenEmailLayouts?: (templateId?: TransactionalEmailTemplateId) => void;
  showToast: (msg: string) => void;
}

function getBookingPipelineQueue(b: Booking): Exclude<PipelineQueueKey, 'all'> {
  if (b.status === 'REJECTED' || b.status === 'CANCELLED') {
    return 'closed';
  }
  if (b.status === 'PENDING' && (!b.paymentStatus || b.paymentStatus === 'UNPAID')) {
    return 'avail_check';
  }
  if (
    b.operationsStatus === 'VOUCHER_ISSUED' ||
    b.status === 'CONFIRMED' ||
    b.status === 'COMPLETED'
  ) {
    return 'vouchered';
  }
  if (b.status === 'PAID' || b.paymentStatus === 'PAID' || b.paymentStatus === 'CREDIT_CHARGED') {
    return 'waiting_ops';
  }
  return 'awaiting_pay';
}

function getServiceCategoryLabel(item: any, pkgId: string): { key: ServiceFilterKey; label: string } {
  const tier = classifyServiceHierarchy(item || { id: pkgId });
  if (tier === 'hotels') return { key: 'hotels', label: 'Hotel' };
  if (tier === 'attractions' || tier === 'dining') return { key: 'attractions', label: 'Attraction' };
  if (tier === 'transfers') return { key: 'transfers', label: 'Transfer' };
  return { key: 'packages', label: 'Package' };
}

function getHumanStageSummary(b: Booking, queue: Exclude<PipelineQueueKey, 'all'>): {
  label: string;
  nextActionText: string;
  toneClass: string;
} {
  if (queue === 'avail_check') {
    return {
      label: 'Check Availability (RM 0)',
      nextActionText: 'Confirm room/slot availability with supplier, then send the customer payment link.',
      toneClass: 'text-amber-700'
    };
  }
  if (queue === 'awaiting_pay') {
    if (b.status === 'CONFIRMED_AWAITING_PAYMENT') {
      return {
        label: 'Waiting Payment · Link Sent',
        nextActionText: 'Waiting for customer to pay via Stripe or Bank Transfer (you can also Verify Stripe or Mark Paid).',
        toneClass: 'text-sky-700'
      };
    }
    if (b.status === 'INVOICE_SENT') {
      return {
        label: 'Waiting Payment · Invoice Sent',
        nextActionText: 'Check Maybank/Stripe receipt and click Mark Paid in Payment & Settlement.',
        toneClass: 'text-sky-700'
      };
    }
    return {
      label: 'New Order · Needs Invoice',
      nextActionText: 'Review details and email the official PDF invoice.',
      toneClass: 'text-amber-700'
    };
  }
  if (queue === 'waiting_ops') {
    return {
      label:
        b.operationsStatus === 'SUPPLIER_REQUESTED'
          ? 'Paid · Booking With Supplier'
          : 'Paid · Ready for E-Voucher',
      nextActionText: 'Book with the hotel/park supplier, enter their confirmation ref, and send E-Voucher.',
      toneClass: 'text-emerald-700'
    };
  }
  if (queue === 'vouchered') {
    return {
      label: 'Vouchered & Confirmed',
      nextActionText: 'Completed — customer E-Voucher & PDF receipt issued.',
      toneClass: 'text-emerald-700'
    };
  }
  return {
    label: b.status === 'CANCELLED' ? 'Cancelled' : 'Unavailable / Closed',
    nextActionText: 'Closed — review refund or travel credit if payment was collected.',
    toneClass: 'text-rose-700'
  };
}

export default function ReservationsWorkspace({
  bookings,
  onUpdateBookings,
  getNormalizedItem,
  settings,
  emailSettings,
  bookingEmail,
  accountsEmail,
  flightsEmail,
  emailHierarchyRouting,
  emailTemplates,
  smtpHost,
  smtpPort,
  smtpUser,
  smtpPass,
  smtpFromName,
  stripeFeePercent = 8,
  stripePayoutWaitDays = 30,
  onTriggerPaymentLink,
  onConfirmAndSendInvoice,
  onRejectBooking,
  issuingVoucher,
  triggerBookingIdInput,
  setTriggerBookingIdInput,
  lastTriggeredPayLink,
  fetchMailLogs,
  onSaveGlobalInvoiceConfig,
  onOpenEmailLayouts,
  showToast
}: ReservationsWorkspaceProps) {
  const [queueFilter, setQueueFilter] = useState<PipelineQueueKey>('all');
  const [serviceFilter, setServiceFilter] = useState<ServiceFilterKey>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  // Unified Inspector State
  const [inspectedBooking, setInspectedBooking] = useState<
    (Booking & { customerName?: string }) | null
  >(null);
  const [inspectorTab, setInspectorTab] = useState<'ops' | 'invoice' | 'payment'>('ops');
  const [opsStatusEdit, setOpsStatusEdit] = useState<OperationsStatus>('AWAITING_OPS');
  const [opsSupplierName, setOpsSupplierName] = useState('');
  const [opsSupplierRef, setOpsSupplierRef] = useState('');
  const [opsNotesEdit, setOpsNotesEdit] = useState('');
  const [paymentLinkDraft, setPaymentLinkDraft] = useState('');
  const [inlinePaymentNote, setInlinePaymentNote] = useState('');
  const [refundNoteDraft, setRefundNoteDraft] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [verifyingStripe, setVerifyingStripe] = useState(false);

  const ITEMS_PER_PAGE = 12;

  const globalSettings = useMemo(
    () => settings?.find((s: any) => s.id === 'global') || {},
    [settings]
  );

  useEffect(() => {
    setPage(1);
  }, [queueFilter, serviceFilter, searchQuery]);

  useEffect(() => {
    if (inspectedBooking) {
      setOpsStatusEdit((inspectedBooking.operationsStatus as OperationsStatus) || 'AWAITING_OPS');
      setOpsSupplierName(inspectedBooking.supplierName || '');
      setOpsSupplierRef(inspectedBooking.supplierRef || '');
      setOpsNotesEdit(inspectedBooking.operationsNotes || '');
      const fallbackUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}/my-bookings?booking_id=${encodeURIComponent(inspectedBooking.id)}`
          : '';
      setPaymentLinkDraft(
        inspectedBooking.paymentLinkUrl || inspectedBooking.stripeCheckoutUrl || fallbackUrl
      );
      setInlinePaymentNote(inspectedBooking.paymentNotes || '');
      setRefundNoteDraft(inspectedBooking.refundNote || '');
    }
  }, [inspectedBooking?.id]);

  // Keep inspectedBooking synced when bookings list mutates
  useEffect(() => {
    if (inspectedBooking) {
      const fresh = (bookings || []).find((b) => b.id === inspectedBooking.id);
      if (fresh && fresh !== inspectedBooking) {
        setInspectedBooking(fresh);
      }
    }
  }, [bookings]);

  const queueCounts = useMemo(() => {
    const counts: Record<PipelineQueueKey, number> = {
      all: (bookings || []).length,
      avail_check: 0,
      awaiting_pay: 0,
      waiting_ops: 0,
      vouchered: 0,
      closed: 0
    };
    (bookings || []).forEach((b) => {
      const q = getBookingPipelineQueue(b);
      counts[q] += 1;
    });
    return counts;
  }, [bookings]);

  const pendingInquiries = useMemo(
    () => (bookings || []).filter((b) => getBookingPipelineQueue(b) === 'avail_check'),
    [bookings]
  );

  const filteredBookings = useMemo(() => {
    const sorted = [...(bookings || [])].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );

    return sorted.filter((b) => {
      if (queueFilter !== 'all' && getBookingPipelineQueue(b) !== queueFilter) {
        return false;
      }
      const item = getNormalizedItem ? getNormalizedItem(b.pkgId) : null;
      const svc = getServiceCategoryLabel(item, b.pkgId);
      if (serviceFilter !== 'all' && svc.key !== serviceFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const itemName = String(item?.title || item?.name || b.pkgId || '').toLowerCase();
        const client = String(b.client || (b as any).customerName || '').toLowerCase();
        const email = String(b.email || '').toLowerCase();
        const phone = String(b.phone || '').toLowerCase();
        const id = String(b.id || '').toLowerCase();
        const date = String(b.date || '').toLowerCase();
        return (
          id.includes(q) ||
          client.includes(q) ||
          email.includes(q) ||
          phone.includes(q) ||
          itemName.includes(q) ||
          date.includes(q)
        );
      }
      return true;
    });
  }, [bookings, queueFilter, serviceFilter, searchQuery, getNormalizedItem]);

  const totalPages = Math.max(1, Math.ceil(filteredBookings.length / ITEMS_PER_PAGE));
  const paginatedBookings = filteredBookings.slice(
    (page - 1) * ITEMS_PER_PAGE,
    page * ITEMS_PER_PAGE
  );

  const handleQuickTriggerById = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = triggerBookingIdInput.trim().toUpperCase();
    if (!cleanId) {
      showToast('Enter or select a Booking ID first.');
      return;
    }
    const target = (bookings || []).find((b) => String(b.id || '').toUpperCase() === cleanId);
    if (!target) {
      showToast(`Booking ID "${cleanId}" not found.`);
      return;
    }
    if (target.paymentStatus === 'PAID') {
      showToast(`Booking #${target.id} is already paid.`);
      return;
    }
    await onTriggerPaymentLink(target);
    setTriggerBookingIdInput('');
  };

  const handleSaveSingleBooking = async (updated: Booking) => {
    const next = (bookings || []).map((b) => (b.id === updated.id ? updated : b));
    await onUpdateBookings(next);
    setInspectedBooking(updated);
  };

  const handleSaveOpsAndVoucher = async (target: Booking, issueVoucher: boolean) => {
    setBusyAction(true);
    try {
      const nowIso = new Date().toISOString();
      const item = getNormalizedItem ? getNormalizedItem(target.pkgId) : { id: target.pkgId };
      const title = item?.title || item?.name || target.pkgId;
      const supplierRefUsed = opsSupplierRef.trim() || target.supplierRef || `SUP-${target.id}`;
      const supplierNameUsed = opsSupplierName.trim() || target.supplierName || 'GFK Contracted Partner';

      const updated: Booking = {
        ...target,
        status: issueVoucher ? 'CONFIRMED' : target.status,
        operationsStatus: issueVoucher ? 'VOUCHER_ISSUED' : opsStatusEdit,
        supplierName: supplierNameUsed,
        supplierRef: supplierRefUsed,
        operationsNotes: opsNotesEdit.trim(),
        confirmedAt:
          issueVoucher || opsStatusEdit === 'SUPPLIER_CONFIRMED'
            ? target.confirmedAt || nowIso
            : target.confirmedAt,
        voucherIssuedAt: issueVoucher ? nowIso : target.voucherIssuedAt,
        voucherValidUntil:
          issueVoucher && !target.voucherValidUntil && item
            ? computeVoucherValidUntil(item, target.date, nowIso)
            : target.voucherValidUntil,
        allowResale: target.allowResale ?? Boolean(item?.allowResale)
      };

      await handleSaveSingleBooking(updated);

      if (issueVoucher && target.email) {
        const smtpData = emailSettings?.find((s: any) => s.id === 'smtp') || {};
        const token = globalSettings?.bookingEmailToken || globalSettings?.accountsEmailToken;
        const dispatch = resolveBookingMailDispatch(item || { id: target.pkgId }, {
          ...globalSettings,
          bookingEmail,
          accountsEmail,
          flightsEmail,
          emailHierarchyRouting
        });
        const rawLogo = resolveActiveBrandLogo(
          globalSettings?.invoiceLogoUrl,
          globalSettings?.logoUrl
        );
        const resolvedLogo =
          rawLogo.startsWith('/') && typeof window !== 'undefined'
            ? `${window.location.origin}${rawLogo}`
            : rawLogo;

        let pdfAttachment: { filename: string; contentBase64: string; contentType: string } | undefined;
        try {
          const pdf = await generateInvoicePdfBase64(updated, item, globalSettings);
          pdfAttachment = {
            filename: pdf.filename,
            contentBase64: pdf.base64,
            contentType: 'application/pdf'
          };
        } catch {
          // Non-fatal
        }

        const voucherMail = renderTransactionalEmail(
          'voucher_confirmation',
          {
            client: target.client || (target as any).customerName || 'Traveler',
            bookingId: target.id,
            title,
            serviceTier: dispatch.rule.label,
            date: target.date || '',
            timeSlot: target.timeSlot || 'Standard',
            total: `RM ${(updated.total || 0).toLocaleString()}`,
            assignedDeskEmail: dispatch.primaryRecipient,
            billingEmail: dispatch.billingEmail,
            policyNote: `Supplier Ref: ${supplierRefUsed}. Official receipt PDF attached.`,
            logo: resolvedLogo,
            companyName: globalSettings?.invoiceConfig?.companyLegalName,
            bankDetailsHtml: ''
          },
          { ...globalSettings, emailTemplates }
        );

        const mailRes = await dispatchTransactionalEmail(
          {
            to: target.email,
            cc: [dispatch.primaryRecipient].filter(
              (addr) => addr && addr.toLowerCase() !== target.email?.toLowerCase()
            ),
            replyTo: dispatch.primaryRecipient,
            fromEmail: dispatch.billingEmail || accountsEmail || smtpUser || undefined,
            fromName: smtpFromName || 'GFK Holidays Malaysia',
            categoryKey: dispatch.categoryKey,
            categoryLabel: dispatch.rule.label,
            bookingId: `${target.id}-VOUCHER`,
            subject: voucherMail.subject,
            html: voucherMail.html,
            ...(pdfAttachment ? { attachments: [pdfAttachment] } : {}),
            smtpHost: smtpHost || smtpData.smtpHost || undefined,
            smtpPort: smtpPort || smtpData.smtpPort || undefined,
            smtpUser: smtpUser || smtpData.smtpUser || undefined,
            smtpPass: smtpPass || smtpData.smtpPass || undefined
          },
          token
        );

        if (mailRes.ok) {
          showToast(`E-Voucher & PDF Receipt sent to ${target.email}`);
          fetchMailLogs();
        } else {
          showToast('Supplier confirmed & E-Voucher active (email delivery failed — check SMTP).');
        }
      } else {
        showToast(issueVoucher ? 'Supplier confirmed & E-Voucher issued!' : 'Booking fulfillment saved.');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleMarkBookingPaid = async (
    target: Booking,
    note: string,
    verifiedBy: Booking['paymentVerifiedBy'] = 'admin_manual'
  ) => {
    setBusyAction(true);
    try {
      const nowIso = new Date().toISOString();
      const updated: Booking = {
        ...target,
        status: 'PAID',
        paymentStatus: 'PAID',
        paymentVerifiedBy: verifiedBy,
        paidAt: target.paidAt || nowIso,
        stripeSettlementEta:
          target.paymentMethod === 'stripe'
            ? target.stripeSettlementEta || computeStripeSettlementEta(nowIso, stripePayoutWaitDays)
            : target.stripeSettlementEta,
        paymentNotes: note.trim() || 'Verified by accounts desk'
      };
      await handleSaveSingleBooking(updated);
      showToast(`Booking #${target.id} marked Paid & ready for E-Voucher.`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleVerifyStripeSessionNow = async (target: Booking) => {
    const verificationId = target.stripePaymentIntentId || target.stripeSessionId;
    if (!verificationId) {
      showToast('No Stripe PaymentIntent or Checkout Session ID recorded on this booking yet.');
      return;
    }
    setVerifyingStripe(true);
    try {
      const res = await apiFetch('/api/verify-stripe-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: target.stripeSessionId || undefined,
          paymentIntentId: target.stripePaymentIntentId || undefined,
          bookingId: target.id
        })
      });
      const data = await res.json().catch(() => ({}));
      if (data?.mode === 'no_stripe_key') {
        showToast(data.message || 'Stripe Secret Key not set; check Stripe Dashboard or mark paid manually.');
        return;
      }
      if (!data?.ok) {
        showToast(data?.error || 'Could not reach Stripe API.');
        return;
      }
      if (data.paid) {
        const refNote = data.paymentIntent
          ? `Verified via Stripe (${data.paymentIntent})`
          : `Verified via Stripe (${verificationId})`;
        await handleMarkBookingPaid(target, refNote, 'stripe_api');
      } else {
        showToast(`Stripe status is "${data.paymentStatus || 'unpaid'}" — payment not completed yet.`);
      }
    } finally {
      setVerifyingStripe(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Search/Delete Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl px-5 py-4">
        <div>
          <h2 className="text-lg font-bold text-slate-950">Reservations &amp; Fulfillment</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            1) Confirm availability &amp; send payment link → 2) Verify payment → 3) Book with hotel/park &amp; issue E-Voucher.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenEmailLayouts && (
            <button
              type="button"
              onClick={() => onOpenEmailLayouts('voucher_confirmation')}
              className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Edit Email Layouts</span>
            </button>
          )}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search ID, customer, email, service..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 text-slate-800 text-xs font-medium rounded-lg outline-none focus:border-slate-900 w-60"
            />
          </div>

          {selectedIds.length > 0 && (
            confirmBulkDelete ? (
              <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                <span className="text-xs font-semibold text-rose-800">
                  Delete {selectedIds.length}?
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const next = (bookings || []).filter((b) => !selectedIds.includes(b.id));
                    await onUpdateBookings(next);
                    setSelectedIds([]);
                    setConfirmBulkDelete(false);
                    showToast('Selected bookings deleted.');
                  }}
                  className="px-2.5 py-1 bg-rose-600 text-white text-xs font-semibold rounded hover:bg-rose-700 cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(false)}
                  className="px-2 py-1 bg-white border border-slate-200 text-slate-700 text-xs font-semibold rounded cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmBulkDelete(true)}
                className="px-3 py-2 bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete ({selectedIds.length})
              </button>
            )
          )}
        </div>
      </div>

      {/* Pipeline Stage Tabs + Service Category Filter + Quick Pay Link Trigger */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        {/* Stage Queue Segmented Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-slate-100">
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'avail_check', label: '1. Check Availability' },
              { key: 'awaiting_pay', label: '2. Waiting Payment' },
              { key: 'waiting_ops', label: '3. Paid · Issue Voucher' },
              { key: 'vouchered', label: '4. Vouchered & Confirmed' },
              { key: 'closed', label: '5. Closed' }
            ] as Array<{ key: PipelineQueueKey; label: string }>
          ).map((tab) => {
            const active = queueFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setQueueFilter(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-slate-950 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}{' '}
                <span className={`ml-1 tabular-nums ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                  ({queueCounts[tab.key]})
                </span>
              </button>
            );
          })}
        </div>

        {/* Service Filter + Quick Trigger Bar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Category:
            </span>
            {(
              [
                { key: 'all', label: 'All Services' },
                { key: 'packages', label: 'Packages' },
                { key: 'hotels', label: 'Hotels' },
                { key: 'attractions', label: 'Attractions' },
                { key: 'transfers', label: 'Transfers' }
              ] as Array<{ key: ServiceFilterKey; label: string }>
            ).map((svc) => (
              <button
                key={svc.key}
                type="button"
                onClick={() => setServiceFilter(svc.key)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer border whitespace-nowrap shrink-0 ${
                  serviceFilter === svc.key
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {svc.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleQuickTriggerById}
            className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
          >
            <span className="text-[11px] font-bold text-slate-700 whitespace-nowrap">
              Quick Unlock Payment Link:
            </span>
            {pendingInquiries.length > 0 && (
              <select
                value={triggerBookingIdInput}
                onChange={(e) => setTriggerBookingIdInput(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-800 outline-none max-w-[170px]"
              >
                <option value="">Pending ({pendingInquiries.length})...</option>
                {pendingInquiries.map((inq) => (
                  <option key={inq.id} value={inq.id}>
                    {inq.id} · {inq.client || 'Guest'}
                  </option>
                ))}
              </select>
            )}
            <input
              type="text"
              value={triggerBookingIdInput}
              onChange={(e) => setTriggerBookingIdInput(e.target.value.toUpperCase())}
              placeholder="Booking ID"
              className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-semibold text-slate-900 outline-none w-32"
            />
            <button
              type="submit"
              disabled={issuingVoucher}
              className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {issuingVoucher ? 'Sending...' : 'Trigger Link + PDF'}
            </button>
          </form>
        </div>

        {lastTriggeredPayLink && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="min-w-0 truncate">
              <span className="font-bold text-emerald-900 mr-2">
                Active Payment Link (#{lastTriggeredPayLink.bookingId}):
              </span>
              <span className="font-mono text-slate-700">{lastTriggeredPayLink.url}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(lastTriggeredPayLink.url);
                showToast(`Payment link copied for #${lastTriggeredPayLink.bookingId}`);
              }}
              className="px-2.5 py-1 bg-slate-950 text-white rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Copy className="w-3 h-3" />
              Copy Link
            </button>
          </div>
        )}
      </div>

      {/* Systematic 7-Column Operations Grid */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[980px] border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 pl-4 pr-2 w-9">
                  <input
                    type="checkbox"
                    className="rounded border-slate-300"
                    checked={
                      paginatedBookings.length > 0 &&
                      paginatedBookings.every((b) => selectedIds.includes(b.id))
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds(paginatedBookings.map((b) => b.id));
                      } else {
                        setSelectedIds([]);
                      }
                    }}
                  />
                </th>
                <th className="py-3 px-3">Booking Ref &amp; Type</th>
                <th className="py-3 px-3">Customer</th>
                <th className="py-3 px-3">Booked Service &amp; Date</th>
                <th className="py-3 px-3 text-right">Amount &amp; Plan</th>
                <th className="py-3 px-3">Current Stage</th>
                <th className="py-3 pr-4 pl-3 text-right">Next Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {paginatedBookings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    No reservations match this queue or filter.
                  </td>
                </tr>
              ) : (
                paginatedBookings.map((b) => {
                  const item = getNormalizedItem ? getNormalizedItem(b.pkgId) : null;
                  const itemTitle = item?.title || item?.name || b.pkgId;
                  const svc = getServiceCategoryLabel(item, b.pkgId);
                  const queue = getBookingPipelineQueue(b);
                  const stage = getHumanStageSummary(b, queue);
                  const paxCount = (b.adults || b.pax || 1) + (b.children || 0);

                  return (
                    <tr
                      key={b.id}
                      onClick={() => {
                        setInspectorTab('ops');
                        setInspectedBooking(b);
                      }}
                      className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                    >
                      <td className="py-3 pl-4 pr-2" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          className="rounded border-slate-300"
                          checked={selectedIds.includes(b.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedIds([...selectedIds, b.id]);
                            } else {
                              setSelectedIds(selectedIds.filter((id) => id !== b.id));
                            }
                          }}
                        />
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="font-mono font-bold text-slate-950 tabular-nums">
                          #{b.id}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {svc.label}
                          {b.originCountry ? ` · ${b.originCountry}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="font-semibold text-slate-900">
                          {b.client || (b as any).customerName || 'Guest'}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[190px]">
                          {b.email || b.phone || 'No contact'}
                          {` · ${paxCount} Pax`}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top max-w-[230px]">
                        <div className="font-medium text-slate-900 line-clamp-1" title={itemTitle}>
                          {itemTitle}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          {b.date || 'TBD'}
                          {b.timeSlot ? ` · ${b.timeSlot}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right align-top">
                        <div className="font-bold text-slate-950 tabular-nums">
                          RM {(b.total || 0).toLocaleString()}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {b.paymentPlan === 'deposit_30'
                            ? '30% Deposit'
                            : b.paymentMethod === 'bank_transfer'
                            ? 'Bank Transfer'
                            : 'Full Settlement'}
                          {' · '}
                          {b.paymentStatus === 'PAID'
                            ? 'Paid'
                            : queue === 'avail_check'
                            ? 'RM 0 Held'
                            : 'Unpaid'}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className={`font-semibold ${stage.toneClass}`}>{stage.label}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {b.supplierRef
                            ? `Sup Ref: ${b.supplierRef}`
                            : b.invoicePdfSentAt
                            ? `PDF Sent ${b.invoicePdfSentAt.slice(0, 10)}`
                            : `Created ${String(b.createdAt || '').slice(0, 10)}`}
                        </div>
                      </td>

                      <td
                        className="py-3 pr-4 pl-3 text-right align-top"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {queue === 'avail_check' && (
                            <button
                              type="button"
                              disabled={issuingVoucher}
                              onClick={() => onTriggerPaymentLink(b)}
                              className="px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              Confirm &amp; Send Link
                            </button>
                          )}
                          {queue === 'awaiting_pay' && (
                            <button
                              type="button"
                              onClick={() => {
                                setInspectorTab('invoice');
                                setInspectedBooking(b);
                              }}
                              className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Edit / Send PDF
                            </button>
                          )}
                          {queue === 'waiting_ops' && (
                            <button
                              type="button"
                              onClick={() => {
                                setInspectorTab('ops');
                                setInspectedBooking(b);
                              }}
                              className="px-2.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Issue E-Voucher
                            </button>
                          )}
                          {queue === 'vouchered' && (
                            <button
                              type="button"
                              onClick={() => {
                                setInspectorTab('invoice');
                                setInspectedBooking(b);
                              }}
                              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              PDF Receipt
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setInspectorTab('ops');
                              setInspectedBooking(b);
                            }}
                            className="px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Manage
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

        {/* Pagination */}
        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
          <span className="text-slate-500 font-medium tabular-nums">
            Showing {filteredBookings.length === 0 ? 0 : (page - 1) * ITEMS_PER_PAGE + 1}–
            {Math.min(page * ITEMS_PER_PAGE, filteredBookings.length)} of {filteredBookings.length}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 bg-white border border-slate-200 rounded-md font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <span className="font-semibold text-slate-800 tabular-nums">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 bg-white border border-slate-200 rounded-md font-semibold text-slate-700 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Unified 3-Tab Reservation Inspector Modal */}
      {inspectedBooking && (() => {
        const b = inspectedBooking;
        const item = getNormalizedItem ? getNormalizedItem(b.pkgId) : null;
        const itemTitle = item?.title || item?.name || b.pkgId;
        const svc = getServiceCategoryLabel(item, b.pkgId);
        const queue = getBookingPipelineQueue(b);
        const stage = getHumanStageSummary(b, queue);
        const isAvailInquiry = requiresAvailabilityCheckFirst(item || { id: b.pkgId });
        const isPaid = b.paymentStatus === 'PAID' || b.status === 'PAID' || b.status === 'CONFIRMED';
        const isVouchered = queue === 'vouchered';
        const cust = b.customisations;
        const breakdown = b.pricingBreakdown;

        const steps = [
          { label: '1. Inquiry / Order', done: true },
          {
            label: '2. Availability & Link',
            done: queue !== 'avail_check' && queue !== 'closed'
          },
          { label: '3. Payment Verified', done: isPaid || queue === 'waiting_ops' || isVouchered },
          { label: '4. E-Voucher Sent', done: isVouchered }
        ];

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-xs">
            <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-5xl max-h-[92vh] overflow-y-auto shadow-2xl flex flex-col">
              {/* Modal Top Bar */}
              <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-bold text-slate-950">#{b.id}</span>
                      <span>·</span>
                      <span>{svc.label}</span>
                      <span>·</span>
                      <span className="tabular-nums">{b.date}</span>
                      <span>·</span>
                      <span className={`font-semibold ${stage.toneClass}`}>{stage.label}</span>
                    </div>
                    <h3 className="text-lg font-bold text-slate-950 mt-0.5">{itemTitle}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedBooking(null)}
                    className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* 4-Step Progress Tracker */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {steps.map((st, idx) => (
                    <div
                      key={idx}
                      className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-between ${
                        st.done
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      <span>{st.label}</span>
                      {st.done && <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
                    </div>
                  ))}
                </div>

                {/* Next Step Action Bar + Inspector Tabs */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="inline-flex bg-slate-100 p-1 rounded-lg self-start">
                    <button
                      type="button"
                      onClick={() => setInspectorTab('ops')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                        inspectorTab === 'ops'
                          ? 'bg-white text-slate-950 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      1. Summary &amp; Voucher
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectorTab('invoice')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                        inspectorTab === 'invoice'
                          ? 'bg-white text-slate-950 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      2. Edit &amp; Send PDF Invoice
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectorTab('payment')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                        inspectorTab === 'payment'
                          ? 'bg-white text-slate-950 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      3. Payment &amp; Settlement
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await downloadInvoicePdf(b, item, globalSettings);
                        showToast(`Downloaded GFK-Invoice-${b.id}.pdf`);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PDF
                    </button>

                    {queue === 'avail_check' && (
                      <button
                        type="button"
                        disabled={issuingVoucher}
                        onClick={() =>
                          onTriggerPaymentLink(b, {
                            supplierName: opsSupplierName,
                            supplierRef: opsSupplierRef,
                            notes: opsNotesEdit,
                            paymentLinkUrl: paymentLinkDraft.trim() || undefined
                          })
                        }
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Confirm Availability &amp; Send Pay Link
                      </button>
                    )}

                    {queue === 'awaiting_pay' && (
                      <button
                        type="button"
                        onClick={() => setInspectorTab('invoice')}
                        className="px-3.5 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        Email PDF Invoice
                      </button>
                    )}

                    {queue === 'waiting_ops' && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleSaveOpsAndVoucher(b, true)}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Send E-Voucher to Customer
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Inspector Tab Body */}
              <div className="p-6 space-y-5">
                {/* Tab 1: Summary & Ops */}
                {inspectorTab === 'ops' && (
                  <div className="space-y-5">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-bold text-slate-900">Recommended Next Step: </span>
                        <span className="text-slate-700">{stage.nextActionText}</span>
                      </div>
                      {queue === 'avail_check' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await onRejectBooking(b);
                            setInspectedBooking(null);
                          }}
                          className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-md font-semibold cursor-pointer"
                        >
                          Mark Unavailable
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                      <div className="border border-slate-200 rounded-xl p-4 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Traveler
                        </span>
                        <div className="text-sm font-bold text-slate-950">
                          {b.client || (b as any).customerName}
                        </div>
                        <div className="text-slate-600 break-all">{b.email || 'No email'}</div>
                        {b.phone && <div className="text-slate-600 tabular-nums">{b.phone}</div>}
                        <div className="text-slate-500 pt-1 tabular-nums">
                          {b.adults || b.pax || 1} Adults
                          {b.children ? ` · ${b.children} Children` : ''}
                          {b.infants ? ` · ${b.infants} Infants` : ''}
                          {` · ${b.originCountry || 'Malaysia / Intl'}`}
                        </div>
                      </div>

                      <div className="border border-slate-200 rounded-xl p-4 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Service &amp; Schedule
                        </span>
                        <div className="text-sm font-bold text-slate-950">{itemTitle}</div>
                        <div className="text-slate-600 tabular-nums">
                          Date: {b.date} · {b.timeSlot || 'Standard Schedule'}
                        </div>
                        {b.optionName && (
                          <div className="text-slate-600">Option: {b.optionName}</div>
                        )}
                        <div className="text-slate-500">Category: {svc.label}</div>
                      </div>

                      <div className="border border-slate-200 rounded-xl p-4 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Financial Summary
                        </span>
                        <div className="text-lg font-bold text-slate-950 tabular-nums">
                          RM {(b.total || 0).toLocaleString()}
                        </div>
                        <div className="text-slate-600">
                          Plan:{' '}
                          {b.paymentPlan === 'deposit_30'
                            ? `30% Deposit (RM ${(b.depositAmountMyr || 0).toLocaleString()} / Bal RM ${(b.balanceDueMyr || 0).toLocaleString()})`
                            : b.paymentMethod === 'bank_transfer'
                            ? 'Bank Transfer Arrangement'
                            : '100% Full Settlement'}
                        </div>
                        <div className="text-slate-500">
                          Payment Status: <strong className="text-slate-800">{b.paymentStatus || 'UNPAID'}</strong>
                        </div>
                      </div>
                    </div>

                    {(cust || breakdown) && (
                      <div className="border border-slate-200 rounded-xl p-4 text-xs space-y-1.5 bg-slate-50/70">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Trip Customisations &amp; Tax Breakdown
                        </div>
                        {(cust?.hotelTierLabel || cust?.hotelName) && (
                          <div className="text-slate-800">
                            <strong>Hotel:</strong> {cust.hotelTierLabel || ''}
                            {cust.hotelName ? ` (${cust.hotelName})` : ''}
                          </div>
                        )}
                        {cust?.transportName && (
                          <div className="text-slate-800">
                            <strong>Transport:</strong> {cust.transportName}
                          </div>
                        )}
                        {cust?.activities && cust.activities.length > 0 && (
                          <div className="text-slate-800">
                            <strong>Add-ons:</strong>{' '}
                            {cust.activities.map((a) => `${a.name} (${a.pax} pax)`).join(', ')}
                          </div>
                        )}
                        {cust?.specialRequests && (
                          <div className="text-slate-600 italic">
                            Special Requests: {cust.specialRequests}
                          </div>
                        )}
                        {breakdown && (
                          <div className="text-slate-600 pt-1 border-t border-slate-200 tabular-nums">
                            Base RM {breakdown.baseAmountMyr} · TTx RM {breakdown.tourismTaxMyr} · SST RM{' '}
                            {breakdown.sstAndFeesMyr}
                            {breakdown.stripeFeeMyr ? ` · Gateway RM ${breakdown.stripeFeeMyr}` : ''}
                            {breakdown.discountAmountMyr ? ` · Discount -RM ${breakdown.discountAmountMyr}` : ''}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Editable Customer Payment Link */}
                    <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/80 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          Customer Payment Link (Editable)
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Included in Payment Link emails &amp; Proforma PDF
                        </span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="url"
                          value={paymentLinkDraft}
                          onChange={(e) => setPaymentLinkDraft(e.target.value)}
                          placeholder="https://buy.stripe.com/... or custom payment URL"
                          className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono text-slate-900 outline-none focus:border-slate-900"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await handleSaveSingleBooking({
                              ...b,
                              paymentLinkUrl: paymentLinkDraft.trim() || undefined
                            });
                            showToast('Payment link updated.');
                          }}
                          className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer shrink-0"
                        >
                          Save Link
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (paymentLinkDraft.trim()) {
                              navigator.clipboard?.writeText(paymentLinkDraft.trim());
                              showToast('Payment link copied.');
                            }
                          }}
                          className="px-3 py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </button>
                      </div>
                    </div>

                    {/* Supplier Fulfillment & E-Voucher Form */}
                    <div className="border border-slate-200 rounded-xl p-4 space-y-3">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
                          Fulfillment &amp; E-Voucher Issue
                        </span>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Once the customer pays, book with your hotel/attraction supplier, enter their confirmation code below, and send the E-Voucher.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Fulfillment Step
                          </label>
                          <select
                            value={opsStatusEdit}
                            onChange={(e) => setOpsStatusEdit(e.target.value as OperationsStatus)}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-900 outline-none"
                          >
                            <option value="AWAITING_OPS">1. Waiting Team Review</option>
                            <option value="SUPPLIER_REQUESTED">2. Requested from Hotel / Park</option>
                            <option value="SUPPLIER_CONFIRMED">3. Confirmed by Hotel / Park</option>
                            <option value="VOUCHER_ISSUED">4. E-Voucher Sent to Customer</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Hotel / Operator Name
                          </label>
                          <input
                            type="text"
                            value={opsSupplierName}
                            onChange={(e) => setOpsSupplierName(e.target.value)}
                            placeholder="e.g. Sunway Pyramid Hotel / Genting"
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Supplier Confirmation Code
                          </label>
                          <input
                            type="text"
                            value={opsSupplierRef}
                            onChange={(e) => setOpsSupplierRef(e.target.value)}
                            placeholder="e.g. RWG-994821"
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Pickup / Check-in / Voucher Note
                          </label>
                          <input
                            type="text"
                            value={opsNotesEdit}
                            onChange={(e) => setOpsNotesEdit(e.target.value)}
                            placeholder="e.g. Lobby pickup 09:00 AM"
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 outline-none"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleSaveOpsAndVoucher(b, false)}
                          className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Save Details
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleSaveOpsAndVoucher(b, true)}
                          className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {busyAction ? 'Sending...' : 'Confirm Supplier & Send E-Voucher'}
                        </button>
                        {isAvailInquiry && !isPaid && (
                          <button
                            type="button"
                            disabled={issuingVoucher}
                            onClick={() =>
                              onTriggerPaymentLink(b, {
                                supplierName: opsSupplierName,
                                supplierRef: opsSupplierRef,
                                notes: opsNotesEdit,
                                paymentLinkUrl: paymentLinkDraft.trim() || undefined
                              })
                            }
                            className="px-4 py-2 bg-slate-950 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Confirm Availability &amp; Send Pay Link + PDF
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Tab 2: Embedded Live PDF Invoice Studio */}
                {inspectorTab === 'invoice' && (
                  <BookingInvoiceEditorPanel
                    booking={b}
                    product={item}
                    settings={settings}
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
                    onSaveBooking={handleSaveSingleBooking}
                    onSaveGlobalInvoiceConfig={onSaveGlobalInvoiceConfig}
                    onEmailDispatched={fetchMailLogs}
                    showToast={showToast}
                  />
                )}

                {/* Tab 3: Payment Verification, Settlement & Refunds */}
                {inspectorTab === 'payment' && (
                  <div className="space-y-4 text-xs">
                    {/* Payment Verification & How System Detects Settlement */}
                    <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-950 text-sm">
                            Payment &amp; Bank Settlement Status
                          </div>
                          <div className="text-slate-600 mt-0.5">
                            Customer Status:{' '}
                            <strong className="text-slate-950">{b.paymentStatus || 'UNPAID'}</strong>
                            {b.paymentVerifiedBy && (
                              <span className="text-slate-500">
                                {' '}
                                · Source:{' '}
                                {b.paymentVerifiedBy === 'stripe_api'
                                  ? 'Verified by Stripe API'
                                  : b.paymentVerifiedBy === 'stripe_redirect'
                                  ? 'Stripe Redirect Return'
                                  : b.paymentVerifiedBy === 'agent_credit'
                                  ? 'B2B Agent Credit'
                                  : 'Manually Marked Paid'}
                              </span>
                            )}
                            {b.paymentMode === 'sandbox' && (
                              <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold uppercase">
                                Sandbox Test
                              </span>
                            )}
                            {b.stripePaymentIntentId && (
                              <span className="text-slate-500 font-mono text-[11px]">
                                {' '}
                                · PI: {b.stripePaymentIntentId}
                              </span>
                            )}
                            {b.paidAt && (
                              <span className="text-slate-500 tabular-nums">
                                {' '}
                                · Paid {String(b.paidAt).slice(0, 10)}
                              </span>
                            )}
                          </div>
                        </div>

                        {(b.stripePaymentIntentId || b.stripeSessionId) && b.paymentStatus !== 'PAID' && (
                          <button
                            type="button"
                            disabled={verifyingStripe}
                            onClick={() => handleVerifyStripeSessionNow(b)}
                            className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {verifyingStripe ? 'Checking Stripe...' : 'Verify with Stripe Now'}
                          </button>
                        )}
                      </div>

                      <div className="bg-white border border-slate-200 rounded-lg p-3 text-[11px] text-slate-600 space-y-1">
                        <div>
                          <strong>How payment is marked Paid:</strong> Embedded card payments auto-verify via Stripe PaymentIntent API &amp; webhook (or click <em>Verify with Stripe Now</em>). For Maybank transfers or external payment links, check your bank/Stripe receipt and click <em>Mark Paid</em> below.
                        </div>
                        {b.paymentMethod === 'stripe' && (
                          <div>
                            <strong>Malaysian Bank Settlement:</strong>{' '}
                            {b.stripeSettledAt
                              ? `Settled into GFK Malaysian bank on ${b.stripeSettledAt.slice(0, 10)}.`
                              : `Customer paid card — awaiting Stripe ${stripePayoutWaitDays}-day bank payout clearance (ETA ${
                                  b.stripeSettlementEta ||
                                  computeStripeSettlementEta(b.paidAt || b.createdAt, stripePayoutWaitDays)
                                }).`}
                          </div>
                        )}
                      </div>

                      {b.paymentStatus !== 'PAID' && (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={inlinePaymentNote}
                            onChange={(e) => setInlinePaymentNote(e.target.value)}
                            placeholder="Maybank transfer ref / Stripe charge ID / UTR..."
                            className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleMarkBookingPaid(b, inlinePaymentNote, 'admin_manual')}
                            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Mark Paid &amp; Ready for Voucher
                          </button>
                        </div>
                      )}

                      {b.paymentStatus === 'PAID' && b.paymentMethod === 'stripe' && !b.stripeSettledAt && (
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-slate-600">
                            Confirm once Stripe deposits the net payout into your Malaysian bank account:
                          </span>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={async () => {
                              await handleSaveSingleBooking({
                                ...b,
                                stripeSettledAt: new Date().toISOString()
                              });
                              showToast(`Booking #${b.id} marked Settled in Malaysian Bank.`);
                            }}
                            className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer shrink-0"
                          >
                            Mark Funds Settled in Bank
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Editable Payment Link inside Payment Tab as well */}
                    <div className="border border-slate-200 rounded-xl p-4 space-y-2">
                      <div className="font-bold text-slate-900">Customer Payment Link</div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="url"
                          value={paymentLinkDraft}
                          onChange={(e) => setPaymentLinkDraft(e.target.value)}
                          placeholder="https://buy.stripe.com/... or custom payment URL"
                          className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900 outline-none"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await handleSaveSingleBooking({
                              ...b,
                              paymentLinkUrl: paymentLinkDraft.trim() || undefined
                            });
                            showToast('Payment link saved.');
                          }}
                          className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer shrink-0"
                        >
                          Save Link
                        </button>
                      </div>
                    </div>

                    <div className="border border-slate-200 rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            Exception Cancellation &amp; {stripePayoutWaitDays}-Day Stripe Payout Safeguard
                          </div>
                          <div className="text-slate-600 mt-0.5">
                            Current Refund Status:{' '}
                            <strong className="text-slate-950">
                              {b.refundStatus || 'NONE (Strict No-Cancellation)'}
                            </strong>
                            {b.paymentMethod === 'stripe' && (
                              <>
                                {' '}
                                · Payout ETA:{' '}
                                <strong className="tabular-nums">
                                  {b.stripeSettlementEta ||
                                    computeStripeSettlementEta(
                                      b.paidAt || b.createdAt,
                                      stripePayoutWaitDays
                                    )}
                                </strong>
                              </>
                            )}
                          </div>
                        </div>
                        {b.travelCreditCode && (
                          <span className="font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded">
                            {b.travelCreditCode} · RM {(b.travelCreditAmountMyr || 0).toLocaleString()}
                          </span>
                        )}
                      </div>

                      <input
                        type="text"
                        value={refundNoteDraft}
                        onChange={(e) => setRefundNoteDraft(e.target.value)}
                        placeholder="Exception note / bank refund reference..."
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 outline-none"
                      />

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const nowIso = new Date().toISOString();
                            const creditCode =
                              b.travelCreditCode ||
                              `GFK-CR-${String(b.id).slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
                            const creditAmt =
                              Number(b.depositAmountMyr) > 0
                                ? Number(b.depositAmountMyr)
                                : Number(b.total) || 0;
                            await handleSaveSingleBooking({
                              ...b,
                              refundStatus: 'CREDIT_ISSUED',
                              refundRequestedAt: b.refundRequestedAt || nowIso,
                              travelCreditCode: creditCode,
                              travelCreditAmountMyr: creditAmt,
                              refundNote:
                                refundNoteDraft.trim() ||
                                '100% GFK Travel Credit Voucher issued immediately (180 days validity).'
                            });
                            showToast(`Travel Credit ${creditCode} issued.`);
                          }}
                          className="px-3.5 py-2 bg-slate-950 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer"
                        >
                          Issue 100% Travel Credit (0 Wait)
                        </button>

                        {b.refundStatus !== 'PENDING_STRIPE_SETTLEMENT' ? (
                          <button
                            type="button"
                            onClick={async () => {
                              const nowIso = new Date().toISOString();
                              const eta =
                                b.stripeSettlementEta ||
                                computeStripeSettlementEta(b.paidAt || b.createdAt, stripePayoutWaitDays);
                              await handleSaveSingleBooking({
                                ...b,
                                refundStatus: 'PENDING_STRIPE_SETTLEMENT',
                                refundRequestedAt: b.refundRequestedAt || nowIso,
                                stripeSettlementEta: eta,
                                refundNote:
                                  refundNoteDraft.trim() ||
                                  `Queued post-Stripe settlement refund (${stripePayoutWaitDays}-day clearance, net of ~${stripeFeePercent}% fees). ETA: ${eta}.`
                              });
                              showToast(`Queued Post-Stripe Refund (ETA ${eta})`);
                            }}
                            className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-semibold cursor-pointer"
                          >
                            Queue Post-Stripe Refund (+{stripePayoutWaitDays}d)
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              await handleSaveSingleBooking({
                                ...b,
                                refundStatus: 'REFUNDED',
                                refundNote:
                                  refundNoteDraft.trim() ||
                                  'Stripe Malaysia settlement cleared; net bank refund disbursed.'
                              });
                              showToast('Marked as Refund Disbursed.');
                            }}
                            className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg font-semibold cursor-pointer"
                          >
                            Mark Net Refund Disbursed
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
