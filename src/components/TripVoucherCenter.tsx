import React, { useState, useMemo, useEffect } from 'react';
import {
  Booking,
  GlobalSettings,
  PaymentPlan
} from '../types';
import {
  CURRENCY_ORDER,
  SUPPORTED_CURRENCIES,
  SupportedCurrency,
  formatCurrencyValue,
  useCurrencyRate
} from '../lib/currency';
import {
  buildVoucherHtmlDocument,
  isCompletePackageProduct
} from '../lib/pricing';
import { downloadInvoicePdf, formatMyr, resolveInvoiceModel } from '../lib/invoicePdf';
import { apiFetch } from '../lib/csrf';
import {
  clearCustomerSession,
  getCustomerAuthHeaders,
  setCustomerOtpSession,
  useCustomerSession
} from '../lib/customerSession';
import { getSiteCopy } from '../lib/siteConfig';
import GfkBrandLoader from './GfkBrandLoader';
import {
  EmbeddedCardPaymentForm,
  type EmbeddedCardPaymentSuccess
} from './EmbeddedCardPaymentForm';
import { auth } from '../lib/firebase';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import {
  CheckCircle2,
  Clock,
  Download,
  Printer,
  QrCode,
  MapPin,
  Users,
  Building2,
  Car,
  Ticket as TicketIcon,
  Phone,
  Mail,
  ShieldCheck,
  FileText,
  ArrowLeft,
  CreditCard,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  XCircle,
  Lock,
  LogOut,
  KeyRound,
  LifeBuoy,
  Star
} from 'lucide-react';

interface OfficialVoucherCardProps {
  booking: Booking;
  product: any;
  globalSettings?: Partial<GlobalSettings>;
  bookingEmail?: string;
  flightsEmail?: string;
  assignedDeskEmail?: string;
  serviceHierarchyLabel?: string;
  bankAccountName?: string;
  bankPartner?: string;
  bankAccountNumber?: string;
  accessToken?: string;
  onRefreshSupplierTicket?: (booking: Booking) => Promise<void>;
}

export function OfficialVoucherCard({
  booking,
  product,
  globalSettings,
  bookingEmail = 'booking@gfkholidays.com',
  flightsEmail = 'flights@gfkholidays.com',
  assignedDeskEmail,
  serviceHierarchyLabel,
  bankAccountName,
  bankPartner,
  bankAccountNumber,
  accessToken,
  onRefreshSupplierTicket
}: OfficialVoucherCardProps) {
  const [refreshingSupplier, setRefreshingSupplier] = useState(false);
  const settledCurrency = (booking.currency as SupportedCurrency) || 'INR';
  const productTitle = product?.title || product?.name || booking.pkgId || 'Malaysia Travel Service';
  const destination = product?.destination || product?.location || 'Malaysia';
  const itinerary: Array<{ day: number; title: string; activities: string }> = Array.isArray(product?.itinerary)
    ? product.itinerary
    : [];

  const breakdown = booking.pricingBreakdown;
  const cust = booking.customisations;
  const isPaidAndSettled =
    booking.paymentStatus === 'PAID' ||
    booking.paymentStatus === 'CREDIT_CHARGED' ||
    booking.status === 'PAID';
  const isConfirmedVoucher =
    isPaidAndSettled ||
    (booking.paymentStatus === 'PARTIAL_DEPOSIT' && booking.status === 'CONFIRMED');

  const statusBadgeText = isPaidAndSettled
    ? 'BOOKING CONFIRMED · INVOICE PAID & SETTLED'
    : booking.paymentStatus === 'PARTIAL_DEPOSIT'
    ? 'BOOKING CONFIRMED · 30% DEPOSIT PAID'
    : booking.status === 'CONFIRMED_AWAITING_PAYMENT'
    ? 'AVAILABILITY CONFIRMED · AWAITING CARD PAYMENT (UNPAID)'
    : booking.status === 'PENDING' && booking.paymentStatus === 'UNPAID'
    ? 'INQUIRY SUBMITTED · CHECKING AVAILABILITY (RM 0)'
    : booking.paymentMethod === 'bank_transfer'
    ? 'INVOICE ISSUED · PENDING BANK REMITTANCE (UNPAID)'
    : booking.status === 'INVOICE_SENT'
    ? 'INVOICE ISSUED · AWAITING CARD PAYMENT (UNPAID)'
    : booking.status === 'REJECTED' || booking.status === 'CANCELLED'
    ? booking.status
    : 'AWAITING PAYMENT · NOT YET PAID & SETTLED';

  const handleDownloadVoucher = () => {
    const html = buildVoucherHtmlDocument({
      booking,
      productTitle,
      destination,
      itinerary,
      instructions: product?.instructions || product?.termsAndConditions,
      supportBookingEmail: bookingEmail,
      supportFlightsEmail: flightsEmail
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `GFK-Holidays-Voucher-${booking.id}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrint = () => {
    window.print();
  };

  const settledDisplay =
    booking.chargedAmount !== undefined
      ? formatCurrencyValue(booking.chargedAmount, settledCurrency, true)
      : booking.chargedAmountInr !== undefined && settledCurrency === 'INR'
      ? formatCurrencyValue(booking.chargedAmountInr, 'INR', true)
      : `RM ${(booking.total || 0).toLocaleString()}`;

  return (
    <div className="space-y-5">
      {/* Main E-Voucher Document Card */}
      <div className="bg-white rounded-3xl border border-zinc-200 shadow-sm overflow-hidden text-left">
        {/* Top Dark Voucher Header */}
        <div className="bg-zinc-950 text-white p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400 block">
              GFK Holidays Sdn Bhd · Licensed Malaysia DMC
            </span>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight mt-1">
              {isPaidAndSettled
                ? 'Booking Confirmed — Official Paid E-Voucher & Receipt'
                : isConfirmedVoucher
                ? 'Official Booking E-Voucher (Deposit Confirmed)'
                : 'Travel Reservation & Invoice Summary (Awaiting Payment)'}
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              {serviceHierarchyLabel ? `${serviceHierarchyLabel} · ` : ''}
              Desk: <span className="text-zinc-200 font-semibold">{assignedDeskEmail || bookingEmail}</span>
            </p>
          </div>

          <div className="flex items-center gap-3.5 bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-3 shrink-0">
            <div className="w-11 h-11 rounded-xl bg-white text-zinc-950 flex items-center justify-center shrink-0">
              <QrCode className="w-7 h-7" />
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold block">
                Booking Ref
              </span>
              <span className="text-base font-black font-mono tracking-wide text-white tabular-nums">
                {booking.id}
              </span>
              {(booking.supplierBookingRef || booking.supplierRef) && (
                <span className="text-[10px] font-bold text-emerald-400 block mt-0.5 font-mono">
                  Supplier Ref: {booking.supplierBookingRef || booking.supplierRef}
                </span>
              )}
              {booking.supplierVoucherCode && (
                <span className="text-[10px] font-bold text-zinc-300 block font-mono">
                  Voucher: {booking.supplierVoucherCode}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Status & Actions Ribbon */}
        <div className="px-6 py-3.5 bg-zinc-50 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-3 py-1 rounded-full text-[11px] font-extrabold tracking-wide border ${
                isConfirmedVoucher
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : booking.status === 'REJECTED' || booking.status === 'CANCELLED'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : 'bg-amber-50 text-amber-900 border-amber-200'
              }`}
            >
              {statusBadgeText}
            </span>
            {booking.paymentPlan === 'deposit_30' && (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                30% Deposit Plan
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-zinc-100 border border-zinc-300 text-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadInvoicePdf(
                  booking,
                  product,
                  globalSettings || {
                    bookingEmail,
                    flightsEmail,
                    bankAccountName,
                    bankPartner,
                    bankAccountNumber
                  }
                )
              }
              className="px-3 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Download PDF Invoice</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadVoucher}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download E-Voucher</span>
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="p-6 sm:p-7 space-y-6">
          {isPaidAndSettled &&
            booking.supplierProvider &&
            (booking.supplierFulfillmentStatus === 'ISSUED' ||
              booking.supplierFulfillmentStatus === 'MANUALLY_RESOLVED' ||
              booking.supplierFulfillmentStatus === 'PROCESSING_TICKET' ||
              booking.supplierFulfillmentStatus === 'OPS_FALLBACK_REQUIRED' ||
              booking.supplierFulfillmentStatus === 'CANCELLED') && (() => {
              const st = booking.supplierFulfillmentStatus;
              const rawPdfUrl = booking.supplierTicketPdfUrl || booking.supplierVoucherUrl;
              const pdfUrl =
                rawPdfUrl &&
                rawPdfUrl.startsWith('/api/suppliers/ticket-pdf/') &&
                accessToken &&
                !rawPdfUrl.includes('access_token=')
                  ? `${rawPdfUrl}${rawPdfUrl.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(accessToken)}`
                  : rawPdfUrl;
              const safePdf = Boolean(
                pdfUrl &&
                  (/^https:\/\//i.test(pdfUrl) || pdfUrl.startsWith('/api/suppliers/ticket-pdf/'))
              );
              return (
                <div
                  className={`rounded-2xl border p-4 text-xs flex flex-wrap items-center justify-between gap-3 ${
                    st === 'CANCELLED'
                      ? 'bg-rose-50 border-rose-200 text-rose-950'
                      : st === 'OPS_FALLBACK_REQUIRED'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : st === 'PROCESSING_TICKET'
                      ? 'bg-indigo-50/70 border-indigo-200 text-indigo-950'
                      : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-extrabold flex items-center gap-1.5">
                      {st === 'CANCELLED' ? (
                        <XCircle className="w-4 h-4 shrink-0 text-rose-700" />
                      ) : st === 'PROCESSING_TICKET' ? (
                        <Clock className="w-4 h-4 shrink-0 text-indigo-700" />
                      ) : (
                        <QrCode className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {st === 'CANCELLED'
                          ? `Cancelled via GlobalTix · Ref ${booking.supplierReferenceNumber || booking.supplierBookingRef || booking.id}`
                          : st === 'PROCESSING_TICKET'
                          ? `Preparing Official GlobalTix PDF · Ref ${booking.supplierReferenceNumber || booking.supplierBookingRef || booking.id}`
                          : st === 'OPS_FALLBACK_REQUIRED'
                          ? 'Supplier E-Ticket Queued for Operations Desk Dispatch'
                          : `GlobalTix Gate E-Ticket Issued · Ref ${booking.supplierReferenceNumber || booking.supplierBookingRef || booking.supplierRef}`}
                      </span>
                    </div>
                    <p className="text-[11px] opacity-90">
                      {st === 'CANCELLED'
                        ? booking.supplierCancellationReason || 'This ticket has been cancelled with GlobalTix.'
                        : st === 'PROCESSING_TICKET'
                        ? 'Your attraction generates official PDF passes asynchronously. Click Refresh Ticket Status to fetch your PDF.'
                        : st === 'OPS_FALLBACK_REQUIRED'
                        ? 'Your booking is paid and confirmed. Our operations team is finalizing your attraction QR pass.'
                        : booking.supplierRedemptionInfo ||
                          'Present your QR voucher code or official GlobalTix PDF directly at the attraction entrance.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {st === 'PROCESSING_TICKET' && onRefreshSupplierTicket && (
                      <button
                        type="button"
                        disabled={refreshingSupplier}
                        onClick={async () => {
                          setRefreshingSupplier(true);
                          try {
                            await onRefreshSupplierTicket(booking);
                          } finally {
                            setRefreshingSupplier(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshingSupplier ? 'animate-spin' : ''}`} />
                        <span>{refreshingSupplier ? 'Checking...' : 'Refresh Ticket Status'}</span>
                      </button>
                    )}
                    {(st === 'ISSUED' || st === 'MANUALLY_RESOLVED') && safePdf && pdfUrl && (
                      <a
                        href={pdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white font-bold inline-flex items-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>GlobalTix Ticket PDF</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {booking.supplierVoucherCode && st !== 'CANCELLED' && (
                      <div className="font-mono font-extrabold text-xs bg-white border border-emerald-200 px-3 py-1.5 rounded-xl text-zinc-950">
                        {booking.supplierVoucherCode}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

          {/* Core Booking Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div className="bg-zinc-50 border border-zinc-200/80 rounded-2xl p-3.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Reserved Experience
              </span>
              <p className="font-extrabold text-zinc-950 text-sm mt-1 leading-snug">{productTitle}</p>
              <span className="text-[11px] text-emerald-700 font-semibold mt-1 inline-flex items-center gap-1">
                <MapPin className="w-3 h-3 shrink-0" />
                {destination}
              </span>
            </div>

            <div className="bg-zinc-50 border border-zinc-200/80 rounded-2xl p-3.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Lead Traveler &amp; Origin
              </span>
              <p className="font-extrabold text-zinc-950 text-sm mt-1">{booking.client}</p>
              <p className="text-[11px] text-zinc-600 mt-1 flex items-center gap-1">
                <Users className="w-3 h-3 text-emerald-700" />
                <span>
                  {booking.adults || 1} Adult(s)
                  {booking.children ? `, ${booking.children} Child(ren)` : ''}
                  {booking.infants ? `, ${booking.infants} Infant(s)` : ''}
                  {` · From ${booking.originCountry || cust?.originCountry || 'India'}`}
                </span>
              </p>
            </div>

            <div className="bg-zinc-50 border border-zinc-200/80 rounded-2xl p-3.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
                Travel Date &amp; Schedule
              </span>
              <p className="font-extrabold text-zinc-950 text-sm mt-1 tabular-nums">{booking.date}</p>
              <p className="text-[11px] text-zinc-600 mt-1 flex items-center gap-1">
                <Clock className="w-3 h-3 text-emerald-700" />
                <span>{booking.timeSlot || 'Standard Schedule'}</span>
              </p>
            </div>
          </div>

          {/* Ticket Validity, Resale Rights & Refund Settlement Banner */}
          <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-extrabold">Voucher Validity:</span>{' '}
              {booking.voucherValidUntil ? `Open / Valid through ${booking.voucherValidUntil}` : `Fixed to ${booking.date}`}
              <span className="mx-2 text-emerald-400">|</span>
              <span className="font-extrabold">Transfer / Resale:</span>{' '}
              {booking.allowResale
                ? 'Permitted to another guest while unused/unscanned'
                : 'Non-transferable · Strict No-Cancellation Once Paid'}
            </div>
            <span className="px-2.5 py-0.5 rounded-lg bg-white border border-emerald-200 text-[11px] font-bold text-rose-700">
              Final Sale · Non-Refundable
            </span>
          </div>

          {booking.refundStatus && booking.refundStatus !== 'NONE' && (
            <div
              className={`rounded-2xl p-4 text-xs border space-y-1 ${
                booking.refundStatus === 'CREDIT_ISSUED'
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-950'
                  : booking.refundStatus === 'REFUNDED'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              <div className="font-extrabold uppercase tracking-wider text-[11px]">
                {booking.refundStatus === 'CREDIT_ISSUED'
                  ? '100% GFK Travel Credit Issued (Instant, Valid 180 Days)'
                  : booking.refundStatus === 'REFUNDED'
                  ? 'Exception Bank Refund Disbursed'
                  : 'Approved Exception Refund · Awaiting Card Settlement Clearance'}
              </div>
              {booking.travelCreditCode && (
                <p>
                  Credit Voucher Code: <strong className="font-mono">{booking.travelCreditCode}</strong> · Value:{' '}
                  <strong>RM {(booking.travelCreditAmountMyr || booking.total || 0).toLocaleString()}</strong>
                </p>
              )}
              {booking.refundStatus === 'PENDING_STRIPE_SETTLEMENT' && (
                <p>
                  Expected Card Processor Settlement Date:{' '}
                  <strong>{booking.stripeSettlementEta || '30 calendar days from charge date'}</strong>. Bank remittance executes automatically once settlement clears (less non-recoverable card fees).
                </p>
              )}
              {booking.refundNote && <p className="text-zinc-700">Desk Note: {booking.refundNote}</p>}
            </div>
          )}

          {/* Customised Components (if present) */}
          {(cust?.hotelTierLabel || cust?.transportName || (cust?.activities && cust.activities.length > 0)) && (
            <div className="border border-zinc-200 rounded-2xl p-4 sm:p-5 bg-zinc-50/70 space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-700">
                Selected Trip Customisations
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {cust?.hotelTierLabel && (
                  <div className="flex items-start gap-2.5 bg-white border border-zinc-200 rounded-xl p-3">
                    <Building2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-zinc-950 block">
                        {cust.hotelTierLabel} ({cust.rooms || 1} Room &times; {cust.nights || 1} Nights)
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        {cust.hotelName || 'Best available contracted property confirmed with supplier'}
                      </span>
                    </div>
                  </div>
                )}
                {cust?.transportName && (
                  <div className="flex items-start gap-2.5 bg-white border border-zinc-200 rounded-xl p-3">
                    <Car className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-zinc-950 block">Transfer Arrangement</span>
                      <span className="text-[11px] text-zinc-500">{cust.transportName}</span>
                    </div>
                  </div>
                )}
              </div>
              {cust?.activities && cust.activities.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {cust.activities.map((act) => (
                    <span
                      key={act.id}
                      className="inline-flex items-center gap-1.5 bg-white border border-purple-200 text-purple-900 px-3 py-1 rounded-xl text-[11px] font-bold"
                    >
                      <TicketIcon className="w-3 h-3 text-purple-600" />
                      <span>{act.name} ({act.pax} pax)</span>
                    </span>
                  ))}
                </div>
              )}
              {cust?.specialRequests && (
                <p className="text-[11px] text-zinc-600 bg-white border border-zinc-200 rounded-xl px-3 py-2">
                  <strong>Traveler Notes:</strong> {cust.specialRequests}
                </p>
              )}
            </div>
          )}

          {/* Price, Tax & Deposit Receipt Table */}
          <div className="border border-zinc-200 rounded-2xl p-4 sm:p-5 space-y-2 text-xs">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 mb-2">
              Calculation, Tax &amp; Payment Breakdown
            </h3>
            <div className="flex justify-between text-zinc-600">
              <span>Base Package / Service Fare</span>
              <span className="font-bold text-zinc-900 tabular-nums">
                RM {(breakdown?.baseAmountMyr ?? booking.total ?? 0).toLocaleString()}
              </span>
            </div>
            {breakdown?.hotelUpgradeMyr ? (
              <div className="flex justify-between text-zinc-600">
                <span>Hotel Category Upgrade</span>
                <span className="font-bold text-zinc-900 tabular-nums">+ RM {breakdown.hotelUpgradeMyr.toLocaleString()}</span>
              </div>
            ) : null}
            {breakdown?.addonsTotalMyr ? (
              <div className="flex justify-between text-zinc-600">
                <span>Add-On Attraction Tickets</span>
                <span className="font-bold text-zinc-900 tabular-nums">+ RM {breakdown.addonsTotalMyr.toLocaleString()}</span>
              </div>
            ) : null}
            {breakdown?.transportTotalMyr ? (
              <div className="flex justify-between text-zinc-600">
                <span>Private Vehicle / Chauffeur Upgrade</span>
                <span className="font-bold text-zinc-900 tabular-nums">+ RM {breakdown.transportTotalMyr.toLocaleString()}</span>
              </div>
            ) : null}
            {breakdown?.discountAmountMyr ? (
              <div className="flex justify-between text-emerald-700 font-bold">
                <span>Promo Savings ({breakdown.promoCode})</span>
                <span className="tabular-nums">- RM {breakdown.discountAmountMyr.toLocaleString()}</span>
              </div>
            ) : null}
            {breakdown?.tourismTaxMyr ? (
              <div className="flex justify-between text-zinc-500">
                <span>Malaysia Tourism Tax</span>
                <span className="font-semibold text-zinc-800 tabular-nums">RM {breakdown.tourismTaxMyr.toLocaleString()}</span>
              </div>
            ) : null}
            {breakdown?.sstAndFeesMyr ? (
              <div className="flex justify-between text-zinc-500">
                <span>SST &amp; DMC Processing (6%)</span>
                <span className="font-semibold text-zinc-800 tabular-nums">RM {breakdown.sstAndFeesMyr.toLocaleString()}</span>
              </div>
            ) : null}
            {breakdown?.stripeFeeMyr ? (
              <div className="flex justify-between text-zinc-500">
                <span>Online Card, FX &amp; Payout ({breakdown.stripeFeePercent ?? 8}%)</span>
                <span className="font-semibold text-zinc-800 tabular-nums">+ RM {breakdown.stripeFeeMyr.toLocaleString()}</span>
              </div>
            ) : null}

            <div className="pt-3 mt-2 border-t border-zinc-200 flex flex-wrap justify-between items-baseline gap-2">
              <div>
                <span className="font-extrabold text-sm text-zinc-950 block">
                  {booking.paymentPlan === 'deposit_30'
                    ? 'Deposit Payable Today (30%)'
                    : booking.paymentPlan === 'approved_arrangement'
                    ? 'Total Approved Arrangement Amount'
                    : `Total Booking Value (${settledCurrency})`}
                </span>
                <span className="text-[11px] text-zinc-500">
                  Total Trip Value: RM {(booking.total || 0).toLocaleString()}
                  {booking.balanceDueMyr && booking.balanceDueMyr > 0
                    ? ` · Remaining Balance Due: RM ${booking.balanceDueMyr.toLocaleString()}`
                    : ''}
                </span>
              </div>
              <span className="text-xl font-black text-indigo-700 tabular-nums">
                {settledDisplay}
              </span>
            </div>
          </div>

          {/* Bank Transfer / Corporate Arrangement Instructions if chosen */}
          {booking.paymentMethod === 'bank_transfer' && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-950 space-y-1">
              <div className="font-extrabold flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-amber-700" />
                <span>Approved Deposit / Bank Transfer Arrangement</span>
              </div>
              <p className="text-amber-900">
                Account Name: <strong>{bankAccountName || 'GFK HOLIDAYS SDN BHD'}</strong> · Bank:{' '}
                <strong>{bankPartner || 'Maybank'}</strong> · Account #:{' '}
                <strong className="font-mono">{bankAccountNumber || '5141 2345 6789'}</strong>
              </p>
              {booking.arrangementNote && (
                <p className="text-amber-800">Reference / Note: {booking.arrangementNote}</p>
              )}
            </div>
          )}

          {/* Itinerary Schedule */}
          {itinerary.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-700">
                Day-by-Day Travel Itinerary
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {itinerary.map((day, idx) => (
                  <div key={idx} className="bg-zinc-50 border border-zinc-200/80 rounded-2xl p-3.5 text-xs">
                    <span className="text-[10px] font-extrabold text-emerald-700 uppercase tracking-wider block">
                      Day {day.day || idx + 1}
                    </span>
                    <h4 className="font-bold text-zinc-950 mt-0.5">{day.title}</h4>
                    <p className="text-[11px] text-zinc-600 mt-1 leading-relaxed">{day.activities}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 24/7 Kuala Lumpur Operations & Emergency Support Card */}
          <div className="bg-zinc-950 text-white rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block mb-1">
                Kuala Lumpur HQ
              </span>
              <p className="text-zinc-300 leading-relaxed">
                299a First Floor, Jalan Pudu, 55100 Kuala Lumpur, Malaysia
              </p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block mb-1">
                24/7 Duty Officer
              </span>
              <p className="text-zinc-200 font-bold flex items-center gap-1.5 tabular-nums">
                <Phone className="w-3.5 h-3.5 text-emerald-400" /> +60 18 941 3812
              </p>
              <p className="text-zinc-300 mt-0.5 tabular-nums">+91 7888971303 (India Desk)</p>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block mb-1">
                Vouchers &amp; Flight Coordination
              </span>
              <p className="text-zinc-200 font-semibold flex items-center gap-1.5 break-all">
                <Mail className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> {bookingEmail}
              </p>
              <p className="text-zinc-400 mt-0.5 break-all">{flightsEmail}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface UnlockedBookingPaymentPayload {
  paymentMethod: 'stripe' | 'bank_transfer';
  paymentPlan: PaymentPlan;
  currency: SupportedCurrency;
  xeRate: number;
  chargedAmount: number;
  chargedAmountInr: number;
  updatedTotalMyr: number;
  stripeFeeMyr: number;
  stripeFeePercent: number;
  arrangementNote?: string;
  verifiedPaymentIntentId?: string;
  paymentMode?: 'sandbox' | 'live';
}

interface TripVoucherCenterProps {
  bookings: Booking[];
  getNormalizedItem: (id: string) => any;
  globalSettings: GlobalSettings;
  userRole?: 'guest' | 'customer' | 'agent' | 'admin';
  initialBookingId?: string;
  autoOpenStripe?: boolean;
  onCustomerSignedIn?: (email: string) => void;
  onPayUnlockedBooking?: (booking: Booking, payload: UnlockedBookingPaymentPayload) => Promise<void>;
  onRefreshSupplierTicket?: (booking: Booking) => Promise<void>;
  onNavigate: (path: string, params?: any) => void;
}

export default function TripVoucherCenter({
  bookings,
  getNormalizedItem,
  globalSettings,
  userRole = 'guest',
  initialBookingId,
  autoOpenStripe = false,
  onCustomerSignedIn,
  onPayUnlockedBooking,
  onRefreshSupplierTicket,
  onNavigate
}: TripVoucherCenterProps) {
  const customerSession = useCustomerSession();
  const siteCopy = useMemo(() => getSiteCopy(globalSettings), [globalSettings]);
  const {
    currency: detectedCurrency,
    toInrExact
  } = useCurrencyRate();

  const isSignedInViewer = Boolean(customerSession || userRole === 'admin');

  // Private bookings loaded strictly from authenticated /api/customer/bookings
  const [privateBookings, setPrivateBookings] = useState<Booking[]>([]);
  const [accessTokensMap, setAccessTokensMap] = useState<Record<string, string>>({});
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [activeBookingId, setActiveBookingId] = useState<string>(initialBookingId || '');

  // Inline Sign-In Gate state (Google Sign-In or 6-Digit Email OTP)
  const [authEmail, setAuthEmail] = useState('');
  const [otpSentTo, setOtpSentTo] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authCooldown, setAuthCooldown] = useState(0);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');

  // Unlocked hotel payment controls
  const [, setPayCurrency] = useState<SupportedCurrency>(detectedCurrency || 'INR');
  const [hasCustomCurrency] = useState(false);
  const [payMethod, setPayMethod] = useState<'stripe' | 'bank_transfer'>('stripe');
  const [payPlan, setPayPlan] = useState<PaymentPlan>('full');
  const [payArrangementNote, setPayArrangementNote] = useState('');
  const [payingUnlocked, setPayingUnlocked] = useState(false);

  useEffect(() => {
    if (!hasCustomCurrency) {
      setPayCurrency(detectedCurrency);
    }
  }, [detectedCurrency, hasCustomCurrency]);

  useEffect(() => {
    if (authCooldown <= 0) return;
    const id = window.setInterval(() => {
      setAuthCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [authCooldown]);

  const fetchMyBookings = async () => {
    if (!customerSession) return;
    setLoadingBookings(true);
    setLoadError('');
    try {
      const authHeaders = await getCustomerAuthHeaders();
      const res = await apiFetch('/api/customer/bookings', {
        method: 'GET',
        headers: authHeaders
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        if (res.status === 401) {
          await clearCustomerSession();
        }
        setLoadError(data?.error || 'Could not load your bookings. Please sign in again.');
        setPrivateBookings([]);
        return;
      }
      const list = Array.isArray(data.bookings) ? (data.bookings as Booking[]) : [];
      setPrivateBookings(list);
      setAccessTokensMap(data.accessTokens || {});
      if (initialBookingId && list.some((b) => b.id === initialBookingId)) {
        setActiveBookingId(initialBookingId);
      } else if (list.length > 0) {
        setActiveBookingId((prev) => (prev && list.some((b) => b.id === prev) ? prev : list[0].id));
      } else {
        setActiveBookingId('');
      }
    } catch {
      setLoadError('Network error while fetching your bookings.');
    } finally {
      setLoadingBookings(false);
    }
  };

  useEffect(() => {
    if (customerSession) {
      fetchMyBookings();
    } else if (userRole === 'admin') {
      setPrivateBookings(bookings);
      if (initialBookingId && bookings.some((b) => b.id === initialBookingId)) {
        setActiveBookingId(initialBookingId);
      } else if (bookings.length > 0 && !activeBookingId) {
        setActiveBookingId(bookings[0].id);
      }
    } else {
      setPrivateBookings([]);
      setAccessTokensMap({});
      setActiveBookingId('');
    }
  }, [customerSession?.email, customerSession?.method, userRole]);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthBusy(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const email = cred.user?.email?.trim().toLowerCase();
      if (email) {
        onCustomerSignedIn?.(email);
      }
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        setAuthError(err?.message || 'Google sign-in failed. You can also sign in using a 6-digit email code.');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSendLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    const clean = authEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setAuthError('Enter the exact email address you used when booking.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await apiFetch('/api/auth/otp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: clean, purpose: 'login' })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setAuthError(data?.error || 'Could not send sign-in code right now.');
        return;
      }
      setOtpSentTo(clean);
      setOtpCode('');
      setAuthCooldown(45);
      setAuthNotice(data?.message || `6-digit sign-in code sent to ${clean}.`);
    } catch {
      setAuthError('Network error while sending sign-in code.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const cleanEmail = otpSentTo || authEmail.trim().toLowerCase();
    const cleanCode = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setAuthError('Enter the 6-digit verification code sent to your email.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await apiFetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          code: cleanCode,
          purpose: 'login'
        })
      });
      const data = await res.json().catch(() => ({}));
      const verifiedToken = String(data?.sessionToken || data?.token || '').trim();
      if (!res.ok || !data?.ok || !verifiedToken) {
        setAuthError(data?.error || 'Invalid or expired code. Please try again.');
        return;
      }
      setCustomerOtpSession({
        email: cleanEmail,
        token: verifiedToken,
        expiresAt: Number(data.expiresAt) || Date.now() + 24 * 60 * 60 * 1000
      });
      onCustomerSignedIn?.(cleanEmail);
    } catch {
      setAuthError('Network error while verifying code.');
    } finally {
      setAuthBusy(false);
    }
  };

  const visibleBookings = useMemo(() => {
    const source = customerSession ? privateBookings : userRole === 'admin' ? bookings : [];
    return [...source].sort((a, b) => {
      const ta = new Date(a.createdAt || a.date || 0).getTime();
      const tb = new Date(b.createdAt || b.date || 0).getTime();
      return tb - ta;
    });
  }, [customerSession, privateBookings, userRole, bookings]);

  const activeBooking = useMemo(() => {
    if (!isSignedInViewer) return null;
    return visibleBookings.find((b) => b.id === activeBookingId) || visibleBookings[0] || null;
  }, [isSignedInViewer, visibleBookings, activeBookingId]);

  const lookupAccessToken = activeBooking ? accessTokensMap[activeBooking.id] : undefined;
  const activeProduct = activeBooking ? getNormalizedItem(activeBooking.pkgId) : null;

  const invoiceModel = useMemo(
    () => (activeBooking ? resolveInvoiceModel(activeBooking, activeProduct, globalSettings) : null),
    [activeBooking, activeProduct, globalSettings]
  );

  const isPaidAndSettled = Boolean(invoiceModel?.isPaid);

  const isAwaitingHotelVerification = Boolean(
    activeBooking &&
      !isPaidAndSettled &&
      activeBooking.status === 'PENDING' &&
      activeBooking.paymentStatus === 'UNPAID' &&
      !activeBooking.unlockedAt &&
      !activeBooking.invoiceSentAt &&
      !activeBooking.invoicePdfSentAt &&
      !autoOpenStripe
  );

  const isHotelUnlockedForPayment = Boolean(
    activeBooking &&
      !isPaidAndSettled &&
      activeBooking.status !== 'REJECTED' &&
      activeBooking.status !== 'CANCELLED' &&
      !isAwaitingHotelVerification
  );
  const isRejectedInquiry = Boolean(activeBooking && activeBooking.status === 'REJECTED');

  // Exact Invoice Amount from resolveInvoiceModel — 100% identical to the PDF Invoice (no extra percentage added)
  const exactInvoiceTotalMyr = useMemo(() => {
    if (invoiceModel && invoiceModel.grandTotalMyr > 0) {
      return invoiceModel.grandTotalMyr;
    }
    return Number(activeBooking?.total) || 0;
  }, [invoiceModel, activeBooking?.total]);

  const exactInvoiceDueMyr = useMemo(() => {
    if (invoiceModel && invoiceModel.balanceDueMyr > 0) {
      return invoiceModel.balanceDueMyr;
    }
    return exactInvoiceTotalMyr;
  }, [invoiceModel, exactInvoiceTotalMyr]);

  const unlockedTotalMyr = exactInvoiceTotalMyr;

  const isCompletePackageUnlocked = isCompletePackageProduct(activeProduct);
  const unlockedPayNowMyr =
    isCompletePackageUnlocked && payMethod === 'stripe' && payPlan === 'deposit_30'
      ? Math.max(1, Math.round(exactInvoiceTotalMyr * 0.3))
      : exactInvoiceDueMyr;

  // Card details are never collected inside our DOM — Stripe Hosted Checkout handles PCI-DSS card entry.

  const handlePayNowClick = async () => {
    if (!activeBooking || !onPayUnlockedBooking) return;
    setPayingUnlocked(true);
    try {
      await onPayUnlockedBooking(activeBooking, {
        paymentMethod: payMethod,
        paymentPlan:
          payMethod === 'bank_transfer'
            ? 'approved_arrangement'
            : isCompletePackageUnlocked && payPlan === 'deposit_30'
            ? 'deposit_30'
            : 'full',
        currency: 'MYR',
        xeRate: 1,
        chargedAmount: payMethod === 'bank_transfer' ? 0 : unlockedPayNowMyr,
        chargedAmountInr: payMethod === 'bank_transfer' ? 0 : toInrExact(unlockedPayNowMyr),
        updatedTotalMyr: exactInvoiceTotalMyr,
        stripeFeeMyr: 0,
        stripeFeePercent: 0,
        arrangementNote: payArrangementNote.trim() || undefined
      });
    } finally {
      setPayingUnlocked(false);
    }
  };

  const handleUnlockedEmbeddedCardSuccess = async (result: EmbeddedCardPaymentSuccess) => {
    if (!activeBooking || !onPayUnlockedBooking) return;
    setPayingUnlocked(true);
    try {
      await onPayUnlockedBooking(activeBooking, {
        paymentMethod: 'stripe',
        paymentPlan: isCompletePackageUnlocked && payPlan === 'deposit_30' ? 'deposit_30' : 'full',
        currency: 'MYR',
        xeRate: 1,
        chargedAmount: result.amountPaid || unlockedPayNowMyr,
        chargedAmountInr: toInrExact(unlockedPayNowMyr),
        updatedTotalMyr: exactInvoiceTotalMyr,
        stripeFeeMyr: 0,
        stripeFeePercent: 0,
        verifiedPaymentIntentId: result.paymentIntentId,
        paymentMode: result.paymentMode
      });
    } finally {
      setPayingUnlocked(false);
    }
  };

  // STRICT LOGIN GATE: Unauthenticated guests never see bookings or vouchers
  if (!isSignedInViewer) {
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 pt-8 pb-20 w-full font-sans space-y-6">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-600 hover:text-zinc-950 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Home</span>
        </button>

        <div className="bg-white border border-zinc-200 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-zinc-950 tracking-tight">
              {siteCopy.myBookingsGateTitle}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">
              {siteCopy.myBookingsGateSubtitle}
            </p>
          </div>

          {/* Option 1: Continue with Google */}
          <button
            type="button"
            disabled={authBusy}
            onClick={handleGoogleSignIn}
            className="w-full py-3 px-4 rounded-xl bg-white hover:bg-zinc-50 border border-zinc-300 text-zinc-900 font-bold text-sm inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer min-h-[46px]"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            <span>Continue with Google</span>
          </button>

          <div className="relative flex items-center justify-center">
            <div className="border-t border-zinc-200 w-full" />
            <span className="bg-white px-3 text-[11px] font-bold uppercase tracking-wider text-zinc-400 shrink-0">
              or 6-digit email code
            </span>
            <div className="border-t border-zinc-200 w-full" />
          </div>

          {/* Option 2: Email 6-Digit OTP */}
          {!otpSentTo ? (
            <form onSubmit={handleSendLoginOtp} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">
                  Booking Email Address
                </label>
                <input
                  required
                  type="email"
                  value={authEmail}
                  onChange={(e) => {
                    setAuthEmail(e.target.value);
                    setAuthError('');
                  }}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600 min-h-[46px]"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-3 px-4 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:bg-zinc-400 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer min-h-[46px]"
              >
                <Mail className="w-4 h-4" />
                <span>{authBusy ? 'Sending Code...' : 'Email Me a 6-Digit Sign-In Code'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyLoginOtp} className="space-y-3">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-900 flex items-center justify-between gap-2">
                <span className="truncate font-semibold">Code sent to <strong>{otpSentTo}</strong></span>
                <button
                  type="button"
                  onClick={() => {
                    setOtpSentTo('');
                    setOtpCode('');
                    setAuthError('');
                    setAuthNotice('');
                  }}
                  className="text-xs font-bold text-emerald-800 underline shrink-0 cursor-pointer"
                >
                  Change
                </button>
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">
                  Enter 6-Digit Code
                </label>
                <input
                  required
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => {
                    setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setAuthError('');
                  }}
                  placeholder="000000"
                  className="w-full px-4 py-3 bg-[#F8FAFC] border border-slate-300 rounded-xl text-lg font-mono font-black tracking-[0.35em] text-center text-[#0D1B3E] outline-none focus:bg-white focus:border-[#0066FF] min-h-[48px]"
                />
              </div>
              <button
                type="submit"
                disabled={authBusy || otpCode.length < 6}
                className="w-full py-3 px-4 rounded-xl bg-[#0066FF] hover:bg-[#0052CC] disabled:bg-slate-300 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer min-h-[46px]"
              >
                <KeyRound className="w-4 h-4" />
                <span>{authBusy ? 'Verifying...' : 'Unlock My Bookings'}</span>
              </button>
              <button
                type="button"
                disabled={authBusy || authCooldown > 0}
                onClick={handleSendLoginOtp as any}
                className="w-full py-2 text-xs font-bold text-zinc-600 hover:text-zinc-950 disabled:text-zinc-400 cursor-pointer"
              >
                {authCooldown > 0 ? `Resend code in ${authCooldown}s` : 'Resend 6-digit code'}
              </button>
            </form>
          )}

          {authNotice && !authError && (
            <p className="text-xs font-semibold text-emerald-700 text-center">{authNotice}</p>
          )}
          {authError && (
            <p className="text-xs font-bold text-rose-600 text-center">{authError}</p>
          )}

          <div className="pt-3 border-t border-zinc-100 text-center space-y-2">
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Booked earlier as a guest? Sign in using the exact email you verified at checkout — all your past and upcoming vouchers appear automatically.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/help')}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
            >
              <LifeBuoy className="w-3.5 h-3.5" />
              <span>Need help with a booking? Visit Help Center</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-16 w-full font-sans space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-600 hover:text-zinc-950 mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-zinc-950 tracking-tight">
            My Bookings &amp; Official E-Vouchers
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Private trip vault synced live for{' '}
            <strong className="text-zinc-900">{customerSession?.email || 'Admin View'}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {customerSession && (
            <button
              type="button"
              onClick={fetchMyBookings}
              disabled={loadingBookings}
              className="px-3 py-2 rounded-xl bg-white hover:bg-zinc-100 border border-zinc-200 text-xs font-bold text-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingBookings ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('/help', activeBooking ? { bookingRef: activeBooking.id } : undefined)}
            className="px-3 py-2 rounded-xl bg-white hover:bg-zinc-100 border border-zinc-200 text-xs font-bold text-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LifeBuoy className="w-3.5 h-3.5 text-emerald-700" />
            <span>Help Center</span>
          </button>
          {customerSession && (
            <button
              type="button"
              onClick={async () => {
                await clearCustomerSession();
                setPrivateBookings([]);
              }}
              className="px-3 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs font-bold text-rose-800">
          {loadError}
        </div>
      )}

      {loadingBookings ? (
        <GfkBrandLoader
          settings={globalSettings}
          variant="section"
          label="Loading your verified bookings & vouchers..."
        />
      ) : visibleBookings.length > 0 ? (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
              Your Linked Bookings ({visibleBookings.length})
            </h2>
            {activeBooking && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('/help', { bookingRef: activeBooking.id })}
                  className="text-xs font-bold text-emerald-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <LifeBuoy className="w-3.5 h-3.5" />
                  <span>Need help with #{activeBooking.id}</span>
                </button>
                {(activeBooking.paymentStatus === 'PAID' ||
                  activeBooking.paymentStatus === 'PARTIAL_DEPOSIT' ||
                  activeBooking.status === 'CONFIRMED' ||
                  activeBooking.status === 'PAID') &&
                  activeBooking.pkgId && (
                    <button
                      type="button"
                      onClick={() => onNavigate('/package', { id: activeBooking.pkgId })}
                      className="text-xs font-bold text-amber-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Star className="w-3.5 h-3.5" />
                      <span>Write Verified Review</span>
                    </button>
                  )}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {visibleBookings.map((b) => {
              const item = getNormalizedItem(b.pkgId);
              const isSelected = activeBooking?.id === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setActiveBookingId(b.id)}
                  className={`px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#0066FF] text-white border-[#0066FF] shadow-xs'
                      : 'bg-white text-[#0D1B3E] border-slate-200 hover:border-[#0066FF]'
                  }`}
                >
                  <div className="text-xs font-extrabold font-mono flex items-center gap-2">
                    <span>{b.id}</span>
                    <span
                      className={`text-[10px] font-sans font-bold uppercase ${
                        isSelected ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      · {b.status}
                    </span>
                  </div>
                  <div className={`text-[11px] truncate max-w-[220px] ${isSelected ? 'text-blue-100' : 'text-slate-500'}`}>
                    {item?.title || item?.name || b.pkgId} · {b.date}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Availability Verification States (Hotels & Verification-First Activities) */}
      {isAwaitingHotelVerification && activeBooking && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex items-start gap-3">
          <Clock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-1 text-xs">
            <h3 className="text-sm font-extrabold text-amber-950">
              Checking Live Availability with Supplier · RM 0 Charged So Far
            </h3>
            <p className="text-amber-900 leading-relaxed">
              Our Kuala Lumpur desk is verifying live availability for{' '}
              <strong>{activeProduct?.name || activeProduct?.title || activeBooking.pkgId}</strong> ({activeBooking.date}).
              Once confirmed, your full online payment / bank transfer option will unlock right here and be emailed to you.
            </p>
          </div>
        </div>
      )}

      {isRejectedInquiry && activeBooking && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-1 text-xs">
            <h3 className="text-sm font-extrabold text-rose-950">
              Requested Dates Unavailable / Action Needed
            </h3>
            <p className="text-rose-900 leading-relaxed">
              {activeBooking.unavailableReason ||
                activeBooking.operationsNotes ||
                `The supplier could not confirm availability for ${activeBooking.date}. Contact ${globalSettings.bookingEmail || 'booking@gfkholidays.com'} or pick alternate dates.`}
            </p>
          </div>
        </div>
      )}

      {isHotelUnlockedForPayment && activeBooking && invoiceModel && (
        <div className="bg-white border-2 border-indigo-600 rounded-3xl p-5 sm:p-7 shadow-md space-y-5">
          {/* Header matching exact PDF Invoice */}
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-zinc-200">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                  <CreditCard className="w-3.5 h-3.5 text-emerald-700" />
                  Official Invoice Card Checkout
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                  Status: Awaiting Payment (Not Yet Paid &amp; Settled)
                </span>
              </div>
              <h3 className="text-lg sm:text-xl font-extrabold text-zinc-950">
                {invoiceModel.documentTitle} #{invoiceModel.invoiceNumber} &mdash; {activeProduct?.title || activeProduct?.name || activeBooking.pkgId}
              </h3>
              <p className="text-xs text-zinc-600 mt-1">
                Availability confirmed by {activeBooking.supplierName || 'GFK Operations Desk'}
                {activeBooking.supplierRef ? ` (Ref: ${activeBooking.supplierRef})` : ''}. Pay the exact invoice amount below by credit/debit card to confirm your booking and receive your <strong>PAID &amp; SETTLED</strong> invoice and E-Voucher.
              </p>
            </div>
            <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl px-4 py-3 text-left sm:text-right shrink-0 tabular-nums">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 block">
                Exact Invoice Amount Due
              </span>
              <span className="text-2xl sm:text-3xl font-black text-emerald-950 block mt-0.5">
                {formatMyr(unlockedPayNowMyr)}
              </span>
              <span className="text-[11px] font-semibold text-emerald-700 block">
                Matches Invoice #{invoiceModel.invoiceNumber}
              </span>
            </div>
          </div>

          {/* Invoice Line Items Breakdown (100% identical to attached PDF Invoice) */}
          <div className="bg-zinc-50 border border-zinc-200 rounded-2xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 pb-1.5 border-b border-zinc-200">
              <span>Invoice Item Breakdown (#{invoiceModel.invoiceNumber})</span>
              <span>Amount (MYR)</span>
            </div>
            {invoiceModel.items.map((item, idx) => (
              <div key={idx} className="flex items-start justify-between gap-3 text-zinc-800">
                <div className="min-w-0">
                  <span className="font-bold text-zinc-950">{item.desc}</span>
                  <span className="text-zinc-500 ml-1.5">
                    ({item.qty} &times; {formatMyr(item.unitPrice)})
                  </span>
                </div>
                <span className="font-bold text-zinc-950 tabular-nums shrink-0">
                  {formatMyr(item.amount)}
                </span>
              </div>
            ))}
            {invoiceModel.discountMyr > 0 && (
              <div className="flex items-center justify-between text-emerald-700 font-bold pt-1 border-t border-zinc-200/70">
                <span>Discount</span>
                <span className="tabular-nums">- {formatMyr(invoiceModel.discountMyr)}</span>
              </div>
            )}
            {(invoiceModel.sstMyr > 0 || invoiceModel.tourismTaxMyr > 0) && (
              <div className="flex items-center justify-between text-zinc-600 pt-1 border-t border-zinc-200/70">
                <span>Tax / SST</span>
                <span className="font-semibold tabular-nums">
                  {formatMyr(invoiceModel.sstMyr + invoiceModel.tourismTaxMyr)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between text-sm font-black text-zinc-950 pt-2 border-t border-zinc-300">
              <span>Invoice Total (Same as PDF Invoice)</span>
              <span className="text-emerald-700 tabular-nums">{formatMyr(exactInvoiceTotalMyr)}</span>
            </div>
          </div>

          {/* Payment Method Selection */}
          <div className={`grid grid-cols-1 ${isCompletePackageUnlocked ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-2.5`}>
            <button
              type="button"
              onClick={() => {
                setPayMethod('stripe');
                setPayPlan('full');
              }}
              className={`p-3.5 rounded-2xl border text-left cursor-pointer transition-all ${
                payMethod === 'stripe' && payPlan === 'full'
                  ? 'bg-emerald-50/60 border-emerald-600 ring-2 ring-emerald-600/20'
                  : 'bg-white border-zinc-200 hover:border-zinc-300'
              }`}
            >
              <div className="text-xs font-extrabold text-zinc-950 flex items-center justify-between gap-2">
                <span>Pay Exact Invoice by Card</span>
                <CreditCard className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              </div>
              <div className="text-base font-black text-emerald-700 mt-1 tabular-nums">
                {formatMyr(exactInvoiceDueMyr)}
              </div>
              <div className="text-[11px] text-zinc-500 mt-0.5">
                Instant Booking Confirmed + Paid &amp; Settled Invoice
              </div>
            </button>

            {isCompletePackageUnlocked && (
              <button
                type="button"
                onClick={() => {
                  setPayMethod('stripe');
                  setPayPlan('deposit_30');
                }}
                className={`p-3.5 rounded-2xl border text-left cursor-pointer transition-all ${
                  payMethod === 'stripe' && payPlan === 'deposit_30'
                    ? 'bg-emerald-50/60 border-emerald-600 ring-2 ring-emerald-600/20'
                    : 'bg-white border-zinc-200 hover:border-zinc-300'
                }`}
              >
                <div className="text-xs font-extrabold text-zinc-950 flex items-center justify-between gap-2">
                  <span>Pay 30% Deposit by Card</span>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                </div>
                <div className="text-base font-black text-emerald-700 mt-1 tabular-nums">
                  {formatMyr(Math.max(1, Math.round(exactInvoiceTotalMyr * 0.3)))}
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  Balance {formatMyr(Math.max(0, exactInvoiceTotalMyr - Math.max(1, Math.round(exactInvoiceTotalMyr * 0.3))))} later
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setPayMethod('bank_transfer');
                setPayPlan('approved_arrangement');
              }}
              className={`p-3.5 rounded-2xl border text-left cursor-pointer transition-all ${
                payMethod === 'bank_transfer'
                  ? 'bg-amber-50/60 border-amber-600 ring-2 ring-amber-600/20'
                  : 'bg-white border-zinc-200 hover:border-zinc-300'
              }`}
            >
              <div className="text-xs font-extrabold text-zinc-950 flex items-center justify-between gap-2">
                <span>Bank Transfer / Remittance</span>
                <FileText className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              </div>
              <div className="text-base font-black text-amber-800 mt-1 tabular-nums">
                {formatMyr(exactInvoiceDueMyr)}
              </div>
              <div className="text-[11px] text-zinc-500 mt-0.5">
                Settled upon bank receipt verification
              </div>
            </button>
          </div>

          {payMethod === 'stripe' ? (
            <EmbeddedCardPaymentForm
              intentRequest={{
                bookingId: activeBooking.id,
                invoiceNumber: invoiceModel.invoiceNumber,
                title: `${invoiceModel.documentTitle} #${invoiceModel.invoiceNumber} — ${
                  activeProduct?.title || activeProduct?.name || activeBooking.pkgId
                }`,
                currency: 'MYR',
                amountPayable: unlockedPayNowMyr,
                amountMyr: unlockedPayNowMyr,
                totalTripMyr: exactInvoiceTotalMyr,
                balanceDueMyr:
                  isCompletePackageUnlocked && payPlan === 'deposit_30'
                    ? Math.max(0, exactInvoiceTotalMyr - unlockedPayNowMyr)
                    : 0,
                paymentPlan:
                  isCompletePackageUnlocked && payPlan === 'deposit_30' ? 'deposit_30' : 'full',
                customerEmail: activeBooking.email || '',
                customerName: activeBooking.client || 'Traveler',
                customerPhone: activeBooking.phone,
                pax: activeBooking.pax || activeBooking.adults || 1,
                date: activeBooking.date,
                itemId: activeBooking.pkgId
              }}
              disabled={payingUnlocked || !onPayUnlockedBooking}
              submitLabel={
                isCompletePackageUnlocked && payPlan === 'deposit_30'
                  ? `Pay 30% Deposit (${formatMyr(unlockedPayNowMyr)}) & Confirm Booking`
                  : `Pay ${formatMyr(unlockedPayNowMyr)} & Confirm Booking (Paid & Settled)`
              }
              onPaymentSucceeded={handleUnlockedEmbeddedCardSuccess}
              onFallbackToBankTransfer={() => {
                setPayMethod('bank_transfer');
                setPayPlan('approved_arrangement');
              }}
            />
          ) : (
            <>
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 space-y-2 text-xs">
                <p className="text-amber-950">
                  Beneficiary: <strong>{globalSettings.bankAccountName || 'GFK HOLIDAYS SDN BHD'}</strong> ·{' '}
                  Bank: <strong>{globalSettings.bankPartner || 'Maybank'}</strong> · Account:{' '}
                  <strong className="font-mono break-all">{globalSettings.bankAccountNumber || '5141 2345 6789'}</strong>
                </p>
                <input
                  type="text"
                  value={payArrangementNote}
                  onChange={(e) => setPayArrangementNote(e.target.value)}
                  placeholder="Optional remittance reference or scheduled transfer note..."
                  className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs font-medium text-zinc-900 outline-none"
                />
              </div>

              <button
                type="button"
                disabled={payingUnlocked || !onPayUnlockedBooking}
                onClick={handlePayNowClick}
                className="w-full bg-zinc-950 hover:bg-zinc-800 disabled:bg-zinc-400 text-white py-4 px-6 rounded-2xl text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-md transition-all"
              >
                <FileText className="w-5 h-5 shrink-0" />
                <span>
                  {payingUnlocked
                    ? 'Recording Bank Transfer Request...'
                    : `Submit Bank Transfer Notification · ${formatMyr(exactInvoiceDueMyr)}`}
                </span>
              </button>
            </>
          )}

          {activeBooking.paymentLinkUrl && !activeBooking.paymentLinkUrl.includes('/my-bookings') && (
            <a
              href={activeBooking.paymentLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full bg-zinc-100 hover:bg-zinc-200 text-zinc-900 py-2.5 px-5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 border border-zinc-200"
            >
              <CreditCard className="w-3.5 h-3.5 shrink-0" />
              <span>Open Alternate Invoice Payment Link ({formatMyr(unlockedPayNowMyr)})</span>
            </a>
          )}
        </div>
      )}

      {/* Active Official E-Voucher */}
      {!loadingBookings && (activeBooking ? (
        <OfficialVoucherCard
          booking={activeBooking}
          product={activeProduct}
          globalSettings={globalSettings}
          bookingEmail={globalSettings.bookingEmail || 'booking@gfkholidays.com'}
          flightsEmail={globalSettings.flightsEmail || 'flights@gfkholidays.com'}
          bankAccountName={globalSettings.bankAccountName}
          bankPartner={globalSettings.bankPartner}
          bankAccountNumber={globalSettings.bankAccountNumber}
          accessToken={lookupAccessToken}
          onRefreshSupplierTicket={onRefreshSupplierTicket}
        />
      ) : (
        <div className="bg-white border border-zinc-200 rounded-3xl p-10 text-center space-y-4">
          <CheckCircle2 className="w-10 h-10 text-zinc-300 mx-auto" />
          <div className="space-y-1">
            <h3 className="text-base font-extrabold text-zinc-900">
              No bookings linked to {customerSession?.email || 'this account'} yet
            </h3>
            <p className="text-xs text-zinc-500 max-w-md mx-auto leading-relaxed">
              When you book an experience using this email address, your official voucher, invoice, and live status appear automatically in this private vault.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('/search')}
              className="px-5 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold cursor-pointer"
            >
              Explore Experiences
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/help')}
              className="px-5 py-2.5 rounded-xl bg-white hover:bg-zinc-50 border border-zinc-300 text-zinc-900 text-xs font-bold cursor-pointer"
            >
              Contact Support
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
