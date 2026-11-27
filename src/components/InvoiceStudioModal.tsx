import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  Eye,
  FileText,
  Mail,
  Plus,
  Send,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { Booking, GlobalSettings, InvoiceTemplateConfig } from '../types';
import {
  DEFAULT_INVOICE_CONFIG,
  ResolvedInvoiceModel,
  downloadInvoicePdf,
  generateInvoicePdfBase64,
  getMergedInvoiceConfig,
  resolveInvoiceModel
} from '../lib/invoicePdf';
import {
  dispatchTransactionalEmail,
  renderTransactionalEmail,
  resolveActiveBrandLogo,
  resolveBookingMailDispatch
} from '../lib/mailRouting';

function compressLogoFileToPngDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 360;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round((img.width || 120) * scale));
        const height = Math.max(1, Math.round((img.height || 120) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Invalid image format'));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function formatMyr(amount: number): string {
  const num = Number(amount) || 0;
  return `RM ${num.toLocaleString('en-MY', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  })}`;
}

export function A4InvoicePaper({ model }: { model: ResolvedInvoiceModel }) {
  const accent = model.company.accentHex || '#0F172A';

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden text-slate-900 text-[12px] leading-relaxed">
      <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />

      <div className="p-6 sm:p-8 space-y-6">
        {/* Top Letterhead */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3.5 min-w-0">
            {model.company.showLogo && model.company.logoUrl && (
              <img
                src={model.company.logoUrl}
                alt={model.company.companyLegalName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 object-contain border border-slate-200 rounded-md p-1 bg-white shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-slate-950">
                {model.company.companyLegalName}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {model.company.companyRegNo} · {model.company.companyTaxId}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 max-w-sm">
                {model.company.companyAddress}
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                {model.company.companyPhone} · {model.company.companyEmail}
              </div>
            </div>
          </div>

          <div className="sm:text-right shrink-0">
            <div
              className="text-base font-bold tracking-tight uppercase"
              style={{ color: accent }}
            >
              {model.documentTitle}
            </div>
            <div className="mt-1.5 inline-block px-2.5 py-0.5 rounded border text-[10px] font-bold tracking-wider uppercase tabular-nums border-slate-300 bg-slate-50 text-slate-700">
              {model.statusStamp}
            </div>
          </div>
        </div>

        {/* Bill To + Metadata Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Billed To
            </div>
            <div className="text-sm font-bold text-slate-950">{model.clientName}</div>
            {model.clientEmail && (
              <div className="text-xs text-slate-600 mt-0.5 break-all">{model.clientEmail}</div>
            )}
            {model.clientPhone && (
              <div className="text-xs text-slate-600 mt-0.5 tabular-nums">{model.clientPhone}</div>
            )}
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Invoice Number</span>
              <span className="font-mono font-bold text-slate-950 tabular-nums">
                {model.invoiceNumber}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Booking Reference</span>
              <span className="font-mono font-bold text-slate-950 tabular-nums">
                #{model.bookingId}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Issue Date</span>
              <span className="font-medium text-slate-800 tabular-nums">{model.issueDate}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Service / Travel Date</span>
              <span className="font-medium text-slate-800 tabular-nums">{model.travelDate}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-slate-500">Due Date</span>
              <span className="font-medium text-slate-800 tabular-nums">{model.dueDate}</span>
            </div>
          </div>
        </div>

        {/* Itemized Table */}
        <div className="border border-slate-200 rounded-md overflow-hidden">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-3.5">Description</th>
                <th className="py-2.5 px-3 text-right w-14">Qty</th>
                <th className="py-2.5 px-3 text-right w-24">Unit (MYR)</th>
                <th className="py-2.5 px-3.5 text-right w-28">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {model.items.map((item, idx) => (
                <tr key={idx}>
                  <td className="py-2.5 px-3.5 font-medium text-slate-900">{item.desc}</td>
                  <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums">{item.qty}</td>
                  <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums">
                    {formatMyr(item.unitPrice)}
                  </td>
                  <td className="py-2.5 px-3.5 text-right font-semibold text-slate-950 tabular-nums">
                    {formatMyr(item.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals Summary */}
        <div className="flex justify-end">
          <div className="w-full sm:w-72 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-medium text-slate-900 tabular-nums">
                {formatMyr(model.subtotalMyr)}
              </span>
            </div>
            {model.discountMyr > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="font-medium tabular-nums">- {formatMyr(model.discountMyr)}</span>
              </div>
            )}
            {model.company.showTaxBreakdown && model.tourismTaxMyr > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Malaysia Tourism Tax (TTx)</span>
                <span className="font-medium text-slate-900 tabular-nums">
                  {formatMyr(model.tourismTaxMyr)}
                </span>
              </div>
            )}
            {model.company.showTaxBreakdown && model.sstMyr > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Taxes &amp; Service Fees</span>
                <span className="font-medium text-slate-900 tabular-nums">
                  {formatMyr(model.sstMyr)}
                </span>
              </div>
            )}
            <div className="pt-2 border-t border-slate-300 flex justify-between items-baseline text-sm font-bold text-slate-950">
              <span>Total Invoice</span>
              <span className="tabular-nums" style={{ color: accent }}>
                {formatMyr(model.grandTotalMyr)}
              </span>
            </div>
            {model.paidMyr > 0 && model.balanceDueMyr > 0 && (
              <>
                <div className="flex justify-between text-emerald-700">
                  <span>Amount Paid</span>
                  <span className="font-semibold tabular-nums">- {formatMyr(model.paidMyr)}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Balance Due</span>
                  <span className="tabular-nums">{formatMyr(model.balanceDueMyr)}</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Corporate Bank Remittance Block */}
        {model.showBankDetails && (
          <div className="bg-slate-50 border border-slate-200 rounded-md p-4 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Bank Remittance Details
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-[10px] text-slate-400 block">Account Name</span>
                <span className="font-semibold text-slate-900">{model.bankAccountName}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block">Bank Partner</span>
                <span className="font-semibold text-slate-900">{model.bankPartner}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block">Account Number</span>
                <span className="font-mono font-bold text-slate-950 tabular-nums">
                  {model.bankAccountNumber}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Payment Link Block */}
        {model.company.showPaymentLink && model.paymentLinkUrl && !model.isPaid && !model.isInquiry && (
          <div className="border border-slate-200 rounded-md p-3 text-[11px] bg-slate-50/60">
            <span className="font-bold text-slate-700 block">Payment Link:</span>
            <span className="font-mono text-slate-600 break-all">{model.paymentLinkUrl}</span>
          </div>
        )}

        {/* Notes & Terms */}
        {model.notes && (
          <div className="text-[11px] text-slate-600 border-t border-slate-100 pt-3">
            <span className="font-bold text-slate-800 uppercase tracking-wider text-[10px] block mb-0.5">
              Payment Terms &amp; Notes
            </span>
            {model.notes}
          </div>
        )}

        {/* Signatory & Legal Footer */}
        <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-2 text-[10px] text-slate-500">
          <div>
            <div className="font-bold text-slate-800">
              Authorized Signatory: {model.company.signatoryName}
            </div>
            <div>
              {model.company.signatoryTitle} · {model.company.companyWebsite}
            </div>
          </div>
          <div className="sm:text-right max-w-xs">{model.company.footerLegalText}</div>
        </div>
      </div>
    </div>
  );
}

export interface GlobalInvoiceOverrides {
  bankAccountName?: string;
  bankPartner?: string;
  bankAccountNumber?: string;
  invoiceMessage?: string;
  invoiceLogoUrl?: string;
  silentToast?: boolean;
}

interface BookingInvoiceEditorPanelProps {
  booking: Booking & { customerName?: string };
  product: any;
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
  onSaveBooking: (updated: Booking) => Promise<void>;
  onSaveGlobalInvoiceConfig?: (
    nextCfg: InvoiceTemplateConfig,
    overrides?: GlobalInvoiceOverrides
  ) => Promise<void>;
  onEmailDispatched?: () => void;
  showToast: (msg: string) => void;
}

export function BookingInvoiceEditorPanel({
  booking,
  product,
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
  onSaveBooking,
  onSaveGlobalInvoiceConfig,
  onEmailDispatched,
  showToast
}: BookingInvoiceEditorPanelProps) {
  const globalSettings: Partial<GlobalSettings> = useMemo(
    () => settings?.find((s: any) => s.id === 'global') || {},
    [settings]
  );

  // Common invoice fields (shared across every future invoice)
  const [commonCfg, setCommonCfg] = useState<Required<InvoiceTemplateConfig>>(() =>
    getMergedInvoiceConfig(globalSettings)
  );
  const [commonBankName, setCommonBankName] = useState(
    globalSettings.bankAccountName || 'GFK HOLIDAYS SDN BHD'
  );
  const [commonBankPartner, setCommonBankPartner] = useState(
    globalSettings.bankPartner || 'Maybank (Malayan Banking Berhad)'
  );
  const [commonBankNumber, setCommonBankNumber] = useState(
    globalSettings.bankAccountNumber || '5141 2345 6789'
  );
  const [commonInvoiceLogoUrl, setCommonInvoiceLogoUrl] = useState(
    globalSettings.invoiceLogoUrl || globalSettings.logoUrl || '/logo-transparent.svg'
  );
  const [commonInvoiceMessage, setCommonInvoiceMessage] = useState(
    globalSettings.invoiceMessage ??
      'Please quote your Invoice Number on any bank transfer or correspondence.'
  );
  const [commonDirty, setCommonDirty] = useState(false);
  const [showCommonSection, setShowCommonSection] = useState(false);
  const [savingCommon, setSavingCommon] = useState(false);

  useEffect(() => {
    if (!commonDirty) {
      setCommonCfg(getMergedInvoiceConfig(globalSettings));
      setCommonBankName(globalSettings.bankAccountName || 'GFK HOLIDAYS SDN BHD');
      setCommonBankPartner(globalSettings.bankPartner || 'Maybank (Malayan Banking Berhad)');
      setCommonBankNumber(globalSettings.bankAccountNumber || '5141 2345 6789');
      setCommonInvoiceLogoUrl(
        globalSettings.invoiceLogoUrl || globalSettings.logoUrl || '/logo-transparent.svg'
      );
      setCommonInvoiceMessage(
        globalSettings.invoiceMessage ??
          'Please quote your Invoice Number on any bank transfer or correspondence.'
      );
    }
  }, [globalSettings, commonDirty]);

  const effectiveGlobalSettings: Partial<GlobalSettings> = useMemo(
    () => ({
      ...globalSettings,
      invoiceLogoUrl: commonInvoiceLogoUrl,
      bankAccountName: commonBankName,
      bankPartner: commonBankPartner,
      bankAccountNumber: commonBankNumber,
      invoiceMessage: commonInvoiceMessage,
      invoiceConfig: commonCfg
    }),
    [
      globalSettings,
      commonInvoiceLogoUrl,
      commonBankName,
      commonBankPartner,
      commonBankNumber,
      commonInvoiceMessage,
      commonCfg
    ]
  );

  const initialModel = useMemo(
    () => resolveInvoiceModel(booking, product, effectiveGlobalSettings),
    [booking, product, effectiveGlobalSettings]
  );

  const [invoiceTitle, setInvoiceTitle] = useState(booking.invoiceTitle || '');
  const [invoiceNumber, setInvoiceNumber] = useState(
    booking.invoiceNumber || initialModel.invoiceNumber
  );
  const [invoiceIssueDate, setInvoiceIssueDate] = useState(
    booking.invoiceIssueDate || initialModel.issueDate
  );
  const [invoiceDueDate, setInvoiceDueDate] = useState(
    booking.invoiceDueDate || initialModel.dueDate
  );
  const [clientName, setClientName] = useState(
    booking.client || booking.customerName || ''
  );
  const [clientEmail, setClientEmail] = useState(booking.email || '');
  const [clientPhone, setClientPhone] = useState(booking.phone || '');
  const [items, setItems] = useState(initialModel.items);
  const [discountMyr, setDiscountMyr] = useState(initialModel.discountMyr);
  const [taxMyr, setTaxMyr] = useState(
    booking.invoiceTaxMyr !== undefined
      ? Number(booking.invoiceTaxMyr) || 0
      : initialModel.sstMyr + initialModel.tourismTaxMyr
  );
  const [bookingNoteOverride, setBookingNoteOverride] = useState(() => {
    const bMsg = booking.invoiceMessage?.trim() || '';
    const gMsg = (globalSettings.invoiceMessage ?? '').trim();
    return bMsg && bMsg !== gMsg ? bMsg : '';
  });
  const [bankDetailsOverride, setBankDetailsOverride] = useState<'auto' | 'show' | 'hide'>(() =>
    booking.invoiceShowBankDetails === undefined
      ? 'auto'
      : booking.invoiceShowBankDetails
      ? 'show'
      : 'hide'
  );
  const defaultPortalLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/my-bookings?booking_id=${encodeURIComponent(booking.id)}&pay_stripe=1`
      : '';
  const [paymentLinkUrl, setPaymentLinkUrl] = useState(() => {
    const raw = booking.paymentLinkUrl || booking.stripeCheckoutUrl || defaultPortalLink;
    return raw.includes('/my-bookings') && !raw.includes('pay_stripe=')
      ? `${raw}${raw.includes('?') ? '&' : '?'}pay_stripe=1`
      : raw;
  });
  const [mobileViewMode, setMobileViewMode] = useState<'edit' | 'preview'>('edit');
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Reset per-booking draft fields when switching to a different booking
  useEffect(() => {
    const resetModel = resolveInvoiceModel(booking, product, effectiveGlobalSettings);
    setInvoiceTitle(booking.invoiceTitle || '');
    setInvoiceNumber(booking.invoiceNumber || resetModel.invoiceNumber);
    setInvoiceIssueDate(booking.invoiceIssueDate || resetModel.issueDate);
    setInvoiceDueDate(booking.invoiceDueDate || resetModel.dueDate);
    setClientName(booking.client || booking.customerName || '');
    setClientEmail(booking.email || '');
    setClientPhone(booking.phone || '');
    setItems(resetModel.items);
    setDiscountMyr(resetModel.discountMyr);
    setTaxMyr(
      booking.invoiceTaxMyr !== undefined
        ? Number(booking.invoiceTaxMyr) || 0
        : resetModel.sstMyr + resetModel.tourismTaxMyr
    );
    const bMsg = booking.invoiceMessage?.trim() || '';
    const gMsg = (globalSettings.invoiceMessage ?? '').trim();
    setBookingNoteOverride(bMsg && bMsg !== gMsg ? bMsg : '');
    setBankDetailsOverride(
      booking.invoiceShowBankDetails === undefined
        ? 'auto'
        : booking.invoiceShowBankDetails
        ? 'show'
        : 'hide'
    );
    const rawLink =
      booking.paymentLinkUrl ||
      booking.stripeCheckoutUrl ||
      (typeof window !== 'undefined'
        ? `${window.location.origin}/my-bookings?booking_id=${encodeURIComponent(booking.id)}&pay_stripe=1`
        : '');
    setPaymentLinkUrl(
      rawLink.includes('/my-bookings') && !rawLink.includes('pay_stripe=')
        ? `${rawLink}${rawLink.includes('?') ? '&' : '?'}pay_stripe=1`
        : rawLink
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booking.id]);

  const draftBooking: Booking & { customerName?: string } = useMemo(() => {
    const subtotal = items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
    const computedTotal = Math.max(0, subtotal - (Number(discountMyr) || 0) + (Number(taxMyr) || 0));
    const isAlreadySettled =
      booking.paymentStatus === 'PAID' ||
      booking.paymentStatus === 'CREDIT_CHARGED' ||
      booking.status === 'PAID';
    const isPartial = booking.paymentStatus === 'PARTIAL_DEPOSIT';
    const computedBalanceDue = isAlreadySettled
      ? 0
      : isPartial
      ? Math.max(0, computedTotal - (Number(booking.depositAmountMyr) || 0))
      : computedTotal;
    const rawPayLink = paymentLinkUrl.trim() || defaultPortalLink;
    const normalizedPayLink =
      rawPayLink.includes('/my-bookings') && !rawPayLink.includes('pay_stripe=')
        ? `${rawPayLink}${rawPayLink.includes('?') ? '&' : '?'}pay_stripe=1`
        : rawPayLink;

    return {
      ...booking,
      client: clientName,
      email: clientEmail,
      phone: clientPhone,
      invoiceTitle: invoiceTitle.trim() || undefined,
      invoiceNumber: invoiceNumber.trim() || undefined,
      invoiceIssueDate: invoiceIssueDate || undefined,
      invoiceDueDate: invoiceDueDate || undefined,
      invoiceDiscountMyr: Number(discountMyr) || 0,
      invoiceTaxMyr: Number(taxMyr) || 0,
      invoiceShowBankDetails:
        bankDetailsOverride === 'auto'
          ? undefined
          : bankDetailsOverride === 'show',
      invoiceMessage: bookingNoteOverride.trim() || undefined,
      paymentLinkUrl: normalizedPayLink || undefined,
      invoiceItems: items.map((it) => ({
        desc: it.desc,
        qty: Number(it.qty) || 1,
        unitPrice: Number(it.unitPrice) || 0,
        amount: Number(it.amount) || 0
      })),
      total: computedTotal,
      balanceDueMyr: computedBalanceDue
    };
  }, [
    booking,
    clientName,
    clientEmail,
    clientPhone,
    invoiceTitle,
    invoiceNumber,
    invoiceIssueDate,
    invoiceDueDate,
    discountMyr,
    taxMyr,
    bankDetailsOverride,
    bookingNoteOverride,
    paymentLinkUrl,
    defaultPortalLink,
    items
  ]);

  const liveModel = useMemo(
    () => resolveInvoiceModel(draftBooking, product, effectiveGlobalSettings),
    [draftBooking, product, effectiveGlobalSettings]
  );

  const persistCommonDefaults = async (force = false, silentToast = true) => {
    if (!onSaveGlobalInvoiceConfig || (!force && !commonDirty)) return false;
    await onSaveGlobalInvoiceConfig(commonCfg, {
      bankAccountName: commonBankName,
      bankPartner: commonBankPartner,
      bankAccountNumber: commonBankNumber,
      invoiceMessage: commonInvoiceMessage,
      invoiceLogoUrl: commonInvoiceLogoUrl,
      silentToast
    });
    setCommonDirty(false);
    return true;
  };

  const handleSaveCommonOnly = async () => {
    if (!onSaveGlobalInvoiceConfig) return;
    setSavingCommon(true);
    try {
      await persistCommonDefaults(true, false);
    } finally {
      setSavingCommon(false);
    }
  };

  const handlePersistEdits = async (): Promise<Booking> => {
    setSaving(true);
    try {
      const savedCommon = await persistCommonDefaults(false, true);
      await onSaveBooking(draftBooking);
      showToast(
        savedCommon
          ? `Invoice #${liveModel.invoiceNumber} & Common defaults saved for all future invoices.`
          : `Invoice #${liveModel.invoiceNumber} saved.`
      );
      return draftBooking;
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      await downloadInvoicePdf(draftBooking, product, effectiveGlobalSettings);
      showToast(`Downloaded GFK-Invoice-${booking.id}.pdf`);
    } finally {
      setDownloading(false);
    }
  };

  const handleEmailWithPdf = async () => {
    if (!clientEmail.trim()) {
      showToast('Enter a customer email address before sending.');
      return;
    }
    setSending(true);
    try {
      await persistCommonDefaults(false, true);
      const nowIso = new Date().toISOString();
      // Move booking status to CONFIRMED_AWAITING_PAYMENT if unpaid so the Stripe link is unlocked and ready
      const bookingForDispatch: Booking = {
        ...draftBooking,
        invoiceSentAt: nowIso,
        invoicePdfSentAt: nowIso,
        unlockedAt: draftBooking.unlockedAt || nowIso,
        confirmedAt: draftBooking.confirmedAt || nowIso,
        status: liveModel.isPaid
          ? 'CONFIRMED'
          : draftBooking.status === 'PENDING' || draftBooking.status === 'REQUEST_RECEIVED'
          ? 'CONFIRMED_AWAITING_PAYMENT'
          : draftBooking.status
      };
      // Save latest invoice edits first so PDF & stored booking always match
      await onSaveBooking(bookingForDispatch);

      const { filename, base64 } = await generateInvoicePdfBase64(
        bookingForDispatch,
        product,
        effectiveGlobalSettings
      );

      const smtpData = emailSettings?.find((s: any) => s.id === 'smtp') || {};
      const token = globalSettings?.bookingEmailToken || globalSettings?.accountsEmailToken;
      const itemTitle = product?.title || product?.name || booking.pkgId;
      const dispatch = resolveBookingMailDispatch(product || { id: booking.pkgId }, {
        ...effectiveGlobalSettings,
        bookingEmail,
        accountsEmail,
        flightsEmail,
        emailHierarchyRouting
      });

      const rawLogo = resolveActiveBrandLogo(
        effectiveGlobalSettings.invoiceLogoUrl,
        effectiveGlobalSettings.logoUrl
      );
      const resolvedLogo =
        rawLogo.startsWith('/') && typeof window !== 'undefined'
          ? `${window.location.origin}${rawLogo}`
          : rawLogo;

      const payLink = bookingForDispatch.paymentLinkUrl || defaultPortalLink;
      const payableMyr =
        liveModel.balanceDueMyr > 0 ? liveModel.balanceDueMyr : liveModel.grandTotalMyr;

      const paymentBlockHtml = !liveModel.isPaid
        ? `<div style="border-top:1px solid #e5e7eb;padding:12px 0;margin:12px 0;font-size:13px;color:#111827;line-height:1.6;">
            <div style="margin-bottom:6px;">
              <strong>Invoice Amount Due:</strong> ${formatMyr(payableMyr)} · Official PDF Invoice attached (${filename})
            </div>
            ${
              payLink
                ? `<div><strong>Tap to Pay via Stripe (${formatMyr(payableMyr)}):</strong> <a href="${payLink}" style="color:#111827;font-weight:700;text-decoration:underline;">${payLink}</a></div>`
                : ''
            }
          </div>`
        : `<div style="border-top:1px solid #e5e7eb;padding:12px 0;margin:12px 0;font-size:13px;color:#111827;line-height:1.6;">
            <strong>BOOKING CONFIRMED &middot; INVOICE PAID &amp; SETTLED (${formatMyr(liveModel.grandTotalMyr)})</strong> · Official Paid Receipt PDF attached (${filename}).
          </div>`;

      const rendered = renderTransactionalEmail(
        'invoice_dispatch',
        {
          client: clientName || 'Traveler',
          bookingId: booking.id,
          title: itemTitle,
          serviceTier: dispatch.rule.label,
          date: booking.date || '',
          timeSlot: booking.timeSlot || 'Standard',
          total: formatMyr(payableMyr),
          assignedDeskEmail: dispatch.primaryRecipient,
          billingEmail: dispatch.billingEmail,
          policyNote: liveModel.notes,
          logo: resolvedLogo,
          companyName: commonCfg.companyLegalName,
          bankDetailsHtml: paymentBlockHtml
        },
        { ...globalSettings, emailTemplates }
      );

      const customerLower = clientEmail.trim().toLowerCase();
      const ccList = [dispatch.primaryRecipient, ...dispatch.ccRecipients].filter(
        (addr) => addr && addr.trim().toLowerCase() !== customerLower
      );

      const mailRes = await dispatchTransactionalEmail(
        {
          to: clientEmail.trim(),
          cc: ccList,
          replyTo: dispatch.primaryRecipient || accountsEmail || bookingEmail,
          fromEmail: dispatch.billingEmail || accountsEmail || smtpUser || undefined,
          fromName: smtpFromName || 'GFK Holidays Malaysia',
          categoryKey: dispatch.categoryKey,
          categoryLabel: dispatch.rule.label,
          bookingId: booking.id,
          subject: `${liveModel.documentTitle} #${liveModel.invoiceNumber} — ${itemTitle}`,
          html: rendered.html,
          attachments: [
            {
              filename,
              contentBase64: base64,
              contentType: 'application/pdf'
            }
          ],
          smtpHost: smtpHost || smtpData.smtpHost || undefined,
          smtpPort: smtpPort || smtpData.smtpPort || undefined,
          smtpUser: smtpUser || smtpData.smtpUser || undefined,
          smtpPass: smtpPass || smtpData.smtpPass || undefined
        },
        token
      );

      if (mailRes.ok) {
        showToast(`PDF Invoice (${filename}) & Stripe Payment Link (${formatMyr(payableMyr)}) emailed to ${clientEmail.trim()}`);
        onEmailDispatched?.();
      } else {
        showToast(
          `Invoice saved, but email failed: ${mailRes.error || 'Verify SMTP settings in Email Routing.'}`
        );
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-2">
          <div className="inline-flex lg:hidden bg-slate-100 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setMobileViewMode('edit')}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                mobileViewMode === 'edit' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5 inline mr-1" />
              Edit Fields
            </button>
            <button
              type="button"
              onClick={() => setMobileViewMode('preview')}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                mobileViewMode === 'preview' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Eye className="w-3.5 h-3.5 inline mr-1" />
              PDF Preview
            </button>
          </div>
          <span className="hidden lg:inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <FileText className="w-4 h-4 text-slate-900" />
            Live A4 PDF Invoice Studio · Changes reflect immediately in the preview &amp; attached PDF
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={handlePersistEdits}
            className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Edits'}</span>
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadPdf}
            className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Building PDF...' : 'Download PDF'}</span>
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={handleEmailWithPdf}
            className="px-4 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? 'Attaching & Sending...' : 'Email PDF to Customer'}</span>
          </button>
        </div>
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Structured Editable Form */}
        <div
          className={`lg:col-span-5 space-y-4 ${
            mobileViewMode === 'preview' ? 'hidden lg:block' : ''
          }`}
        >
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Document &amp; Reference
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Title Override (Optional)
                </label>
                <input
                  type="text"
                  value={invoiceTitle}
                  onChange={(e) => setInvoiceTitle(e.target.value)}
                  placeholder={liveModel.isPaid ? commonCfg.paidReceiptLabel : commonCfg.proformaLabel}
                  className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Invoice #
                </label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono font-semibold text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Issue Date
                </label>
                <input
                  type="date"
                  value={invoiceIssueDate}
                  onChange={(e) => setInvoiceIssueDate(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Due Date
                </label>
                <input
                  type="date"
                  value={invoiceDueDate}
                  onChange={(e) => setInvoiceDueDate(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:border-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Recipient Details
            </div>
            <input
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Client / Company Name"
              className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 outline-none focus:border-slate-900"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="email"
                value={clientEmail}
                onChange={(e) => setClientEmail(e.target.value)}
                placeholder="Customer Email"
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:border-slate-900"
              />
              <input
                type="text"
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                placeholder="Phone / WhatsApp"
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 outline-none focus:border-slate-900"
              />
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Line Items (MYR)
              </span>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { desc: 'Additional Travel Service', qty: 1, unitPrice: 0, amount: 0 }
                  ])
                }
                className="text-xs font-semibold text-slate-800 hover:text-slate-950 inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Line
              </button>
            </div>

            <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
              {items.map((item, idx) => (
                <div
                  key={idx}
                  className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={item.desc}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx] = { ...next[idx], desc: e.target.value };
                        setItems(next);
                      }}
                      className="flex-1 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded text-xs font-medium text-slate-900 outline-none"
                      placeholder="Item description"
                    />
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems(items.filter((_, i) => i !== idx))}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                        title="Remove line item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-400 block mb-0.5">Qty</span>
                      <input
                        type="number"
                        min={1}
                        value={item.qty}
                        onChange={(e) => {
                          const qty = Math.max(1, Number(e.target.value) || 1);
                          const next = [...items];
                          next[idx] = {
                            ...next[idx],
                            qty,
                            amount: Number((qty * (Number(next[idx].unitPrice) || 0)).toFixed(2))
                          };
                          setItems(next);
                        }}
                        className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded font-semibold tabular-nums outline-none"
                      />
                    </div>
                    <div>
                      <span className="text-slate-400 block mb-0.5">Unit (RM)</span>
                      <input
                        type="number"
                        step="0.01"
                        value={item.unitPrice}
                        onChange={(e) => {
                          const unitPrice = Number(e.target.value) || 0;
                          const next = [...items];
                          next[idx] = {
                            ...next[idx],
                            unitPrice,
                            amount: Number(((Number(next[idx].qty) || 1) * unitPrice).toFixed(2))
                          };
                          setItems(next);
                        }}
                        className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded font-semibold tabular-nums outline-none"
                      />
                    </div>
                    <div>
                      <span className="text-slate-400 block mb-0.5">Total (RM)</span>
                      <input
                        type="number"
                        step="0.01"
                        value={item.amount}
                        onChange={(e) => {
                          const amount = Number(e.target.value) || 0;
                          const next = [...items];
                          next[idx] = {
                            ...next[idx],
                            amount,
                            unitPrice: Number((amount / Math.max(1, Number(next[idx].qty) || 1)).toFixed(2))
                          };
                          setItems(next);
                        }}
                        className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded font-bold text-slate-950 tabular-nums outline-none"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Discount (RM)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={discountMyr}
                  onChange={(e) => setDiscountMyr(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold tabular-nums outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Taxes &amp; Fees (RM)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={taxMyr}
                  onChange={(e) => setTaxMyr(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold tabular-nums outline-none"
                />
              </div>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-slate-600">
                  Customer Payment Link (Editable)
                </label>
                {defaultPortalLink && paymentLinkUrl !== defaultPortalLink && (
                  <button
                    type="button"
                    onClick={() => setPaymentLinkUrl(defaultPortalLink)}
                    className="text-[10px] font-semibold text-slate-600 hover:text-slate-950 underline cursor-pointer"
                  >
                    Reset Default
                  </button>
                )}
              </div>
              <input
                type="url"
                value={paymentLinkUrl}
                onChange={(e) => setPaymentLinkUrl(e.target.value)}
                placeholder="https://buy.stripe.com/... or custom payment URL"
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-900 outline-none focus:border-slate-900"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                Bank Details on This Invoice
              </span>
              <select
                value={bankDetailsOverride}
                onChange={(e) =>
                  setBankDetailsOverride(e.target.value as 'auto' | 'show' | 'hide')
                }
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 outline-none"
              >
                <option value="auto">
                  Follow Common Default ({commonCfg.showBankDetails ? 'Show' : 'Hide'})
                </option>
                <option value="show">Always Show on This Invoice</option>
                <option value="hide">Hide on This Invoice</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Special Note for This Booking Only (Optional)
                </label>
                {bookingNoteOverride && (
                  <button
                    type="button"
                    onClick={() => setBookingNoteOverride('')}
                    className="text-[10px] font-semibold text-slate-600 hover:text-slate-950 underline cursor-pointer"
                  >
                    Use Common Terms
                  </button>
                )}
              </div>
              <textarea
                rows={2}
                value={bookingNoteOverride}
                onChange={(e) => setBookingNoteOverride(e.target.value)}
                placeholder="Leave blank to use Common Terms & Notes (set below for all future invoices)"
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none resize-y"
              />
            </div>
          </div>

          {/* Common Invoice Section — Applies to ALL Future Invoices */}
          <div className="border border-slate-300 bg-white rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowCommonSection((prev) => !prev)}
              className="w-full px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Common Invoice Details (All Future Invoices)</span>
                  {commonDirty && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-bold">
                      Unsaved
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-300 truncate mt-0.5">
                  {commonCfg.companyLegalName} · {commonBankPartner} ({commonBankNumber})
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-semibold text-slate-200">
                <span>{showCommonSection ? 'Hide' : 'Edit Common'}</span>
                {showCommonSection ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </div>
            </button>

            {showCommonSection && (
              <div className="p-4 space-y-3 bg-slate-50">
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Changes here automatically save into your master template so every future invoice comes pre-filled with them.
                </p>

                <div className="space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Company Profile &amp; Tax IDs
                  </div>
                  <input
                    type="text"
                    value={commonCfg.companyLegalName}
                    onChange={(e) => {
                      setCommonCfg({ ...commonCfg, companyLegalName: e.target.value });
                      setCommonDirty(true);
                    }}
                    placeholder="Company Legal Name"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={commonCfg.companyRegNo}
                      onChange={(e) => {
                        setCommonCfg({ ...commonCfg, companyRegNo: e.target.value });
                        setCommonDirty(true);
                      }}
                      placeholder="SSM / MOTAC No"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
                    />
                    <input
                      type="text"
                      value={commonCfg.companyTaxId}
                      onChange={(e) => {
                        setCommonCfg({ ...commonCfg, companyTaxId: e.target.value });
                        setCommonDirty(true);
                      }}
                      placeholder="SST / Tax ID"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={commonCfg.companyAddress}
                    onChange={(e) => {
                      setCommonCfg({ ...commonCfg, companyAddress: e.target.value });
                      setCommonDirty(true);
                    }}
                    placeholder="Registered Office Address"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none resize-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={commonCfg.companyPhone}
                      onChange={(e) => {
                        setCommonCfg({ ...commonCfg, companyPhone: e.target.value });
                        setCommonDirty(true);
                      }}
                      placeholder="Phone"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
                    />
                    <input
                      type="text"
                      value={commonCfg.companyEmail}
                      onChange={(e) => {
                        setCommonCfg({ ...commonCfg, companyEmail: e.target.value });
                        setCommonDirty(true);
                      }}
                      placeholder="Billing Email"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
                    />
                  </div>
                  <input
                    type="text"
                    value={commonCfg.companyWebsite}
                    onChange={(e) => {
                      setCommonCfg({ ...commonCfg, companyWebsite: e.target.value });
                      setCommonDirty(true);
                    }}
                    placeholder="Website"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
                  />
                  <div className="p-2.5 bg-white border border-slate-200 rounded-lg space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <img
                          src={commonInvoiceLogoUrl || '/android-chrome-192x192.png'}
                          alt="Invoice Logo"
                          className="w-9 h-9 rounded border border-slate-200 object-contain bg-white p-0.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-slate-800">Company Logo</div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {commonInvoiceLogoUrl?.startsWith('data:') ? 'Custom uploaded image' : commonInvoiceLogoUrl || 'Default logo'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                          <Upload className="w-3 h-3" />
                          <span>Upload Logo</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              try {
                                const dataUrl = await compressLogoFileToPngDataUrl(file);
                                setCommonInvoiceLogoUrl(dataUrl);
                                setCommonDirty(true);
                                showToast('Logo uploaded. Click Save Common Section to apply to all invoices.');
                              } catch (err: any) {
                                showToast(err?.message || 'Unable to process logo file.');
                              }
                            }}
                          />
                        </label>
                        {commonInvoiceLogoUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setCommonInvoiceLogoUrl('/android-chrome-192x192.png');
                              setCommonDirty(true);
                            }}
                            className="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-semibold cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={commonInvoiceLogoUrl}
                      onChange={(e) => {
                        setCommonInvoiceLogoUrl(e.target.value);
                        setCommonDirty(true);
                      }}
                      placeholder="Or paste Logo URL..."
                      className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-700 outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Bank Remittance Details
                  </div>
                  <input
                    type="text"
                    value={commonBankName}
                    onChange={(e) => {
                      setCommonBankName(e.target.value);
                      setCommonDirty(true);
                    }}
                    placeholder="Account Beneficiary Name"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={commonBankPartner}
                      onChange={(e) => {
                        setCommonBankPartner(e.target.value);
                        setCommonDirty(true);
                      }}
                      placeholder="Bank Name"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
                    />
                    <input
                      type="text"
                      value={commonBankNumber}
                      onChange={(e) => {
                        setCommonBankNumber(e.target.value);
                        setCommonDirty(true);
                      }}
                      placeholder="Account Number"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Standard Terms, Signatory &amp; Labels
                  </div>
                  <textarea
                    rows={2}
                    value={commonInvoiceMessage}
                    onChange={(e) => {
                      setCommonInvoiceMessage(e.target.value);
                      setCommonDirty(true);
                    }}
                    placeholder="Common payment terms & notes shown on every invoice..."
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none resize-y"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={commonCfg.proformaLabel}
                      onChange={(e) => {
                        setCommonCfg({ ...commonCfg, proformaLabel: e.target.value });
                        setCommonDirty(true);
                      }}
                      placeholder="Unpaid Header Label"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none"
                    />
                    <input
                      type="text"
                      value={commonCfg.paidReceiptLabel}
                      onChange={(e) => {
                        setCommonCfg({ ...commonCfg, paidReceiptLabel: e.target.value });
                        setCommonDirty(true);
                      }}
                      placeholder="Paid Receipt Label"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none"
                    />
                    <input
                      type="text"
                      value={commonCfg.signatoryName}
                      onChange={(e) => {
                        setCommonCfg({ ...commonCfg, signatoryName: e.target.value });
                        setCommonDirty(true);
                      }}
                      placeholder="Signatory Name"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none"
                    />
                    <input
                      type="text"
                      value={commonCfg.signatoryTitle}
                      onChange={(e) => {
                        setCommonCfg({ ...commonCfg, signatoryTitle: e.target.value });
                        setCommonDirty(true);
                      }}
                      placeholder="Signatory Title"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none"
                    />
                  </div>
                  <input
                    type="text"
                    value={commonCfg.footerLegalText}
                    onChange={(e) => {
                      setCommonCfg({ ...commonCfg, footerLegalText: e.target.value });
                      setCommonDirty(true);
                    }}
                    placeholder="Footer Legal Notice"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
                  />

                  <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                    <label className="flex items-center gap-1.5 cursor-pointer text-slate-700">
                      <input
                        type="checkbox"
                        checked={commonCfg.showLogo}
                        onChange={(e) => {
                          setCommonCfg({ ...commonCfg, showLogo: e.target.checked });
                          setCommonDirty(true);
                        }}
                        className="w-3.5 h-3.5 accent-slate-900"
                      />
                      Show Logo
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-slate-700">
                      <input
                        type="checkbox"
                        checked={commonCfg.showBankDetails}
                        onChange={(e) => {
                          setCommonCfg({ ...commonCfg, showBankDetails: e.target.checked });
                          setCommonDirty(true);
                        }}
                        className="w-3.5 h-3.5 accent-slate-900"
                      />
                      Show Bank Details
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-slate-700">
                      <input
                        type="checkbox"
                        checked={commonCfg.showTaxBreakdown}
                        onChange={(e) => {
                          setCommonCfg({ ...commonCfg, showTaxBreakdown: e.target.checked });
                          setCommonDirty(true);
                        }}
                        className="w-3.5 h-3.5 accent-slate-900"
                      />
                      Show Tax Breakdown
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-slate-700">
                      <input
                        type="checkbox"
                        checked={commonCfg.showPaymentLink}
                        onChange={(e) => {
                          setCommonCfg({ ...commonCfg, showPaymentLink: e.target.checked });
                          setCommonDirty(true);
                        }}
                        className="w-3.5 h-3.5 accent-slate-900"
                      />
                      Show Payment Link
                    </label>
                  </div>
                </div>

                {onSaveGlobalInvoiceConfig && (
                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      disabled={savingCommon}
                      onClick={handleSaveCommonOnly}
                      className="px-3.5 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>
                        {savingCommon ? 'Saving Defaults...' : 'Save Common Section for All Invoices'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live 1:1 A4 Invoice Preview */}
        <div
          className={`lg:col-span-7 bg-slate-100 border border-slate-200 rounded-xl p-3 sm:p-4 max-h-[75vh] overflow-y-auto ${
            mobileViewMode === 'edit' ? 'hidden lg:block' : ''
          }`}
        >
          <A4InvoicePaper model={liveModel} />
        </div>
      </div>
    </div>
  );
}

export function InvoiceStudioModal({
  booking,
  product,
  onClose,
  ...rest
}: BookingInvoiceEditorPanelProps & { onClose: () => void }) {
  return (
    <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-[110] flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-6xl max-h-[92vh] overflow-y-auto shadow-2xl">
        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-950">
              Official PDF Invoice Studio — #{booking.id}
            </h2>
            <p className="text-xs text-slate-500">
              Edit amounts, line items, and notes, then download PDF or email directly as a PDF attachment.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">
          <BookingInvoiceEditorPanel booking={booking} product={product} {...rest} />
        </div>
      </div>
    </div>
  );
}

interface GlobalPdfInvoiceSettingsProps {
  settings: any[];
  bankAccountName: string;
  setBankAccountName: (v: string) => void;
  bankPartner: string;
  setBankPartner: (v: string) => void;
  bankAccountNumber: string;
  setBankAccountNumber: (v: string) => void;
  invoiceMessage: string;
  setInvoiceMessage: (v: string) => void;
  logoUrl: string;
  invoiceLogoUrl: string;
  setInvoiceLogoUrl: (v: string) => void;
  onSaveGlobalInvoiceConfig: (
    cfg: InvoiceTemplateConfig,
    overrides?: GlobalInvoiceOverrides
  ) => Promise<void>;
  showToast: (msg: string) => void;
}

const ACCENT_SWATCHES = [
  { label: 'Executive Slate', hex: '#0F172A' },
  { label: 'Forest Emerald', hex: '#064E3B' },
  { label: 'Corporate Navy', hex: '#1E3A8A' },
  { label: 'Classic Charcoal', hex: '#18181B' }
];

export function GlobalPdfInvoiceSettings({
  settings,
  bankAccountName,
  setBankAccountName,
  bankPartner,
  setBankPartner,
  bankAccountNumber,
  setBankAccountNumber,
  invoiceMessage,
  setInvoiceMessage,
  logoUrl,
  invoiceLogoUrl,
  setInvoiceLogoUrl,
  onSaveGlobalInvoiceConfig,
  showToast
}: GlobalPdfInvoiceSettingsProps) {
  const globalSettings = useMemo(
    () => settings?.find((s: any) => s.id === 'global') || {},
    [settings]
  );

  const [cfg, setCfg] = useState<Required<InvoiceTemplateConfig>>(() =>
    getMergedInvoiceConfig(globalSettings)
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setCfg(getMergedInvoiceConfig(globalSettings));
  }, [globalSettings]);

  const sampleBooking: Booking = useMemo(
    () => ({
      id: 'GFK88210',
      pkgId: 'pkg-1',
      client: 'Aarav Sharma',
      email: 'aarav.sharma@example.com',
      phone: '+91 98201 44210',
      date: '2026-12-18',
      adults: 2,
      children: 1,
      originCountry: 'India',
      total: 3250,
      commission: 0,
      status: 'CONFIRMED_AWAITING_PAYMENT',
      paymentStatus: 'UNPAID',
      paymentMethod: 'stripe',
      agentId: null,
      createdAt: new Date().toISOString().slice(0, 10),
      invoiceItems: [
        { desc: '5D4N Kuala Lumpur, Genting & Langkawi Escape (2 Adults, 1 Child)', qty: 1, unitPrice: 2850, amount: 2850 },
        { desc: 'KLIA Private VIP MPV Airport Transfer', qty: 1, unitPrice: 220, amount: 220 }
      ],
      invoiceTaxMyr: 180,
      pricingBreakdown: {
        baseAmountMyr: 2850,
        hotelUpgradeMyr: 0,
        addonsTotalMyr: 0,
        transportTotalMyr: 220,
        subtotalMyr: 3070,
        discountAmountMyr: 0,
        tourismTaxMyr: 80,
        sstAndFeesMyr: 100,
        grandTotalMyr: 3250,
        payableNowMyr: 3250,
        balanceDueMyr: 0,
        depositPercent: 100
      }
    }),
    []
  );

  const mergedPreviewSettings: Partial<GlobalSettings> = useMemo(
    () => ({
      ...globalSettings,
      logoUrl,
      invoiceLogoUrl,
      bankAccountName,
      bankPartner,
      bankAccountNumber,
      invoiceMessage,
      invoiceConfig: cfg
    }),
    [globalSettings, logoUrl, invoiceLogoUrl, bankAccountName, bankPartner, bankAccountNumber, invoiceMessage, cfg]
  );

  const previewModel = useMemo(
    () => resolveInvoiceModel(sampleBooking, { title: 'Malaysia Holiday Package' }, mergedPreviewSettings),
    [sampleBooking, mergedPreviewSettings]
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveGlobalInvoiceConfig(cfg, {
        bankAccountName,
        bankPartner,
        bankAccountNumber,
        invoiceMessage,
        invoiceLogoUrl
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h3 className="text-base font-bold text-slate-950">
            Common Invoice Settings &amp; PDF Designer
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload your company logo, tax registration numbers, bank details, and default footer terms once — every future PDF invoice and customer email auto-populates from here.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await downloadInvoicePdf(
                sampleBooking,
                { title: 'Malaysia Holiday Package' },
                mergedPreviewSettings
              );
              showToast('Sample A4 PDF downloaded.');
            }}
            className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Sample PDF</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Common Settings'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Template Controls */}
        <div className="xl:col-span-5 space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Company Logo, Profile &amp; Tax Numbers
            </div>

            {/* Company Logo Upload Box */}
            <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={invoiceLogoUrl || logoUrl || '/android-chrome-192x192.png'}
                    alt="Company Logo Preview"
                    className="w-12 h-12 rounded-lg border border-slate-200 object-contain bg-white p-1 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900">Company Logo</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {invoiceLogoUrl?.startsWith('data:')
                        ? 'Custom uploaded PNG stored globally'
                        : invoiceLogoUrl || logoUrl || 'Default logo'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <label className="px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const dataUrl = await compressLogoFileToPngDataUrl(file);
                          setInvoiceLogoUrl(dataUrl);
                          showToast('Company logo uploaded. Click Save Common Settings to apply globally.');
                        } catch (err: any) {
                          showToast(err?.message || 'Could not process selected image.');
                        }
                      }}
                    />
                  </label>
                  {invoiceLogoUrl && (
                    <button
                      type="button"
                      onClick={() => setInvoiceLogoUrl('/android-chrome-192x192.png')}
                      title="Reset to default logo"
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                value={invoiceLogoUrl || ''}
                onChange={(e) => setInvoiceLogoUrl(e.target.value)}
                placeholder="Or paste image URL (PNG/WebP/HTTPS)"
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-700 outline-none"
              />
            </div>

            <input
              type="text"
              value={cfg.companyLegalName}
              onChange={(e) => setCfg({ ...cfg, companyLegalName: e.target.value })}
              placeholder="Company Legal Name"
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 outline-none"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  SSM / MOTAC License No
                </label>
                <input
                  type="text"
                  value={cfg.companyRegNo}
                  onChange={(e) => setCfg({ ...cfg, companyRegNo: e.target.value })}
                  placeholder="SSM / MOTAC No"
                  className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  SST / Default Tax Number
                </label>
                <input
                  type="text"
                  value={cfg.companyTaxId}
                  onChange={(e) => setCfg({ ...cfg, companyTaxId: e.target.value })}
                  placeholder="SST / Tax ID"
                  className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
                />
              </div>
            </div>
            <textarea
              rows={2}
              value={cfg.companyAddress}
              onChange={(e) => setCfg({ ...cfg, companyAddress: e.target.value })}
              placeholder="Registered Office Address"
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none resize-none"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={cfg.companyPhone}
                onChange={(e) => setCfg({ ...cfg, companyPhone: e.target.value })}
                placeholder="Support Phone"
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
              />
              <input
                type="text"
                value={cfg.companyEmail}
                onChange={(e) => setCfg({ ...cfg, companyEmail: e.target.value })}
                placeholder="Billing Email"
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Company Website
              </label>
              <input
                type="text"
                value={cfg.companyWebsite}
                onChange={(e) => setCfg({ ...cfg, companyWebsite: e.target.value })}
                placeholder="https://gfkholidays.com"
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
              />
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Bank Account &amp; Terms
            </div>
            <input
              type="text"
              value={bankAccountName}
              onChange={(e) => setBankAccountName(e.target.value)}
              placeholder="Beneficiary Name"
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 outline-none"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={bankPartner}
                onChange={(e) => setBankPartner(e.target.value)}
                placeholder="Bank Name"
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
              />
              <input
                type="text"
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
                placeholder="Account Number"
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 outline-none"
              />
            </div>
            <textarea
              rows={2}
              value={invoiceMessage}
              onChange={(e) => setInvoiceMessage(e.target.value)}
              placeholder="Default payment instructions..."
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none resize-y"
            />
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Corporate Accent &amp; Sections
              </span>
              <div className="flex items-center gap-1.5">
                {ACCENT_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.label}
                    onClick={() => setCfg({ ...cfg, accentHex: sw.hex })}
                    className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                      cfg.accentHex === sw.hex ? 'border-slate-950 scale-110' : 'border-white'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  Unpaid Header Label
                </label>
                <input
                  type="text"
                  value={cfg.proformaLabel}
                  onChange={(e) => setCfg({ ...cfg, proformaLabel: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  Paid Receipt Label
                </label>
                <input
                  type="text"
                  value={cfg.paidReceiptLabel}
                  onChange={(e) => setCfg({ ...cfg, paidReceiptLabel: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  Signatory Name
                </label>
                <input
                  type="text"
                  value={cfg.signatoryName}
                  onChange={(e) => setCfg({ ...cfg, signatoryName: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                  Signatory Title
                </label>
                <input
                  type="text"
                  value={cfg.signatoryTitle}
                  onChange={(e) => setCfg({ ...cfg, signatoryTitle: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                Footer Legal Notice
              </label>
              <input
                type="text"
                value={cfg.footerLegalText}
                onChange={(e) => setCfg({ ...cfg, footerLegalText: e.target.value })}
                placeholder="Footer legal disclaimer text..."
                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={cfg.showLogo}
                  onChange={(e) => setCfg({ ...cfg, showLogo: e.target.checked })}
                  className="w-3.5 h-3.5 accent-slate-900"
                />
                Show Company Logo
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={cfg.showTaxBreakdown}
                  onChange={(e) => setCfg({ ...cfg, showTaxBreakdown: e.target.checked })}
                  className="w-3.5 h-3.5 accent-slate-900"
                />
                Show Tax Breakdown
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={cfg.showBankDetails}
                  onChange={(e) => setCfg({ ...cfg, showBankDetails: e.target.checked })}
                  className="w-3.5 h-3.5 accent-slate-900"
                />
                Show Bank Details
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={cfg.showPaymentLink}
                  onChange={(e) => setCfg({ ...cfg, showPaymentLink: e.target.checked })}
                  className="w-3.5 h-3.5 accent-slate-900"
                />
                Show Payment Link
              </label>
            </div>
          </div>
        </div>

        {/* Right: Live A4 Sample Preview */}
        <div className="xl:col-span-7 bg-slate-100 border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5" />
              Live A4 PDF Attachment Preview
            </span>
            <span className="text-[11px] font-mono text-slate-500">210 × 297 mm</span>
          </div>
          <A4InvoicePaper model={previewModel} />
        </div>
      </div>
    </div>
  );
}
