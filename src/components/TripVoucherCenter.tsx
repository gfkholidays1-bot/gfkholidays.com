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
  getRecentBookingIds,
  isCompletePackageProduct,
  saveRecentBookingId
} from '../lib/pricing';
import { downloadInvoicePdf, formatMyr, resolveInvoiceModel } from '../lib/invoicePdf';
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
  Search,
  FileText,
  ArrowLeft,
  CreditCard,
  Globe,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  XCircle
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
    ? 'AVAILABILITY CONFIRMED · AWAITING STRIPE PAYMENT (UNPAID)'
    : booking.status === 'PENDING' && booking.paymentStatus === 'UNPAID'
    ? 'INQUIRY SUBMITTED · CHECKING AVAILABILITY (RM 0)'
    : booking.paymentMethod === 'bank_transfer'
    ? 'INVOICE ISSUED · PENDING BANK REMITTANCE (UNPAID)'
    : booking.status === 'INVOICE_SENT'
    ? 'INVOICE ISSUED · AWAITING STRIPE PAYMENT (UNPAID)'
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
              const pdfUrl = booking.supplierTicketPdfUrl || booking.supplierVoucherUrl;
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
                  : 'Approved Exception Refund · Awaiting Stripe 30-Day Payout Clearance'}
              </div>
              {booking.travelCreditCode && (
                <p>
                  Credit Voucher Code: <strong className="font-mono">{booking.travelCreditCode}</strong> · Value:{' '}
                  <strong>RM {(booking.travelCreditAmountMyr || booking.total || 0).toLocaleString()}</strong>
                </p>
              )}
              {booking.refundStatus === 'PENDING_STRIPE_SETTLEMENT' && (
                <p>
                  Expected Stripe Malaysia Corporate Settlement Date:{' '}
                  <strong>{booking.stripeSettlementEta || '30 calendar days from charge date'}</strong>. Bank remittance executes automatically after Stripe clears (less non-recoverable gateway fees).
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
}

interface TripVoucherCenterProps {
  bookings: Booking[];
  getNormalizedItem: (id: string) => any;
  globalSettings: GlobalSettings;
  initialBookingId?: string;
  autoOpenStripe?: boolean;
  onPayUnlockedBooking?: (booking: Booking, payload: UnlockedBookingPaymentPayload) => Promise<void>;
  onRefreshSupplierTicket?: (booking: Booking) => Promise<void>;
  onNavigate: (path: string, params?: any) => void;
}

export default function TripVoucherCenter({
  bookings,
  getNormalizedItem,
  globalSettings,
  initialBookingId,
  autoOpenStripe = false,
  onPayUnlockedBooking,
  onRefreshSupplierTicket,
  onNavigate
}: TripVoucherCenterProps) {
  const {
    currency: detectedCurrency,
    convertToCurrencyExact,
    formatExact,
    getEffectiveRateFor,
    toInrExact
  } = useCurrencyRate();

  const recentIds = useMemo(() => getRecentBookingIds(), [bookings.length]);
  const recentBookings = useMemo(() => {
    const matched = recentIds
      .map((id) => bookings.find((b) => b.id === id))
      .filter(Boolean) as Booking[];
    return matched;
  }, [recentIds, bookings]);

  const [lookupRef, setLookupRef] = useState('');
  const [lookupContact, setLookupContact] = useState('');
  const [activeBookingId, setActiveBookingId] = useState<string>(
    initialBookingId || recentBookings[0]?.id || ''
  );
  const [lookupError, setLookupError] = useState('');

  // Unlocked hotel payment controls
  const [payCurrency, setPayCurrency] = useState<SupportedCurrency>(detectedCurrency || 'INR');
  const [hasCustomCurrency, setHasCustomCurrency] = useState(false);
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
    if (initialBookingId && bookings.some((b) => b.id === initialBookingId)) {
      setActiveBookingId(initialBookingId);
      saveRecentBookingId(initialBookingId);
    }
  }, [initialBookingId, bookings]);

  const activeBooking = useMemo(
    () => bookings.find((b) => b.id === activeBookingId) || null,
    [bookings, activeBookingId]
  );

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError('');
    const refClean = lookupRef.trim().toUpperCase();
    const contactClean = lookupContact.trim().toLowerCase();
    if (!refClean || !contactClean) {
      setLookupError('Enter both your Booking Reference ID and booking email or phone number.');
      return;
    }

    const found = bookings.find((b) => {
      const idMatch = b.id.toUpperCase() === refClean;
      const emailMatch = (b.email || '').toLowerCase() === contactClean;
      const phoneClean = (b.phone || '').replace(/\s+/g, '').toLowerCase();
      const inputPhoneClean = contactClean.replace(/\s+/g, '');
      const phoneMatch = phoneClean && (phoneClean === inputPhoneClean || phoneClean.endsWith(inputPhoneClean));
      return idMatch && (emailMatch || phoneMatch);
    });

    if (!found) {
      setLookupError('No matching booking found. Double-check your GFK booking reference and email/phone.');
      return;
    }

    saveRecentBookingId(found.id);
    setActiveBookingId(found.id);
  };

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

  const [stripeCardName, setStripeCardName] = useState('');
  const [stripeCardNumber, setStripeCardNumber] = useState('4242 •••• •••• 4242');
  const [stripeCardExpiry, setStripeCardExpiry] = useState('08/28');
  const [stripeCardCvc, setStripeCardCvc] = useState('888');

  useEffect(() => {
    if (activeBooking?.client) {
      setStripeCardName(activeBooking.client);
    }
  }, [activeBooking?.id, activeBooking?.client]);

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
            My Trips, Confirmations &amp; E-Vouchers
          </h1>
          <p className="text-sm text-zinc-500 mt-1">
            Check live supplier confirmation status, print your itinerary, or download official travel vouchers.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
          <ShieldCheck className="w-4 h-4 text-emerald-700" />
          <span>Synced Live with KL Operations Desk</span>
        </div>
      </div>

      {/* Retrieve Any Booking Form */}
      <form
        onSubmit={handleLookup}
        className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 shadow-xs grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <div className="md:col-span-4">
          <label className="block text-xs font-bold text-zinc-600 mb-1">Booking Reference ID</label>
          <input
            type="text"
            value={lookupRef}
            onChange={(e) => setLookupRef(e.target.value)}
            placeholder="e.g. GFK842910"
            className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-bold text-zinc-900 font-mono outline-none focus:border-emerald-600"
          />
        </div>
        <div className="md:col-span-5">
          <label className="block text-xs font-bold text-zinc-600 mb-1">Registered Email or Mobile</label>
          <input
            type="text"
            value={lookupContact}
            onChange={(e) => setLookupContact(e.target.value)}
            placeholder="traveler@example.com or +91 9876543210"
            className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-900 outline-none focus:border-emerald-600"
          />
        </div>
        <div className="md:col-span-3">
          <button
            type="submit"
            className="w-full bg-zinc-950 hover:bg-zinc-800 text-white py-2.5 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Search className="w-4 h-4" />
            <span>Retrieve Voucher</span>
          </button>
        </div>
        {lookupError && (
          <p className="md:col-span-12 text-xs font-bold text-rose-600">{lookupError}</p>
        )}
      </form>

      {/* Recent Bookings Switcher from Device */}
      {recentBookings.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
            Recent Bookings on This Device
          </h2>
          <div className="flex flex-wrap gap-2">
            {recentBookings.map((b) => {
              const item = getNormalizedItem(b.pkgId);
              const isSelected = activeBooking?.id === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setActiveBookingId(b.id)}
                  className={`px-3.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                      : 'bg-white text-zinc-800 border-zinc-200 hover:border-emerald-500'
                  }`}
                >
                  <div className="text-xs font-extrabold font-mono">{b.id}</div>
                  <div className={`text-[11px] truncate max-w-[200px] ${isSelected ? 'text-emerald-100' : 'text-zinc-500'}`}>
                    {item?.title || item?.name || b.pkgId} · {b.date}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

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
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-indigo-800 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg">
                  <CreditCard className="w-3.5 h-3.5 text-indigo-700" />
                  Stripe Official Invoice Payment Link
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
                {activeBooking.supplierRef ? ` (Ref: ${activeBooking.supplierRef})` : ''}. Pay the exact invoice amount below via Stripe to confirm your booking and receive your <strong>PAID &amp; SETTLED</strong> invoice and E-Voucher.
              </p>
            </div>
            <div className="bg-indigo-50/80 border border-indigo-200 rounded-2xl px-4 py-3 text-left sm:text-right shrink-0 tabular-nums">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-800 block">
                Exact Invoice Amount Due
              </span>
              <span className="text-2xl sm:text-3xl font-black text-indigo-950 block mt-0.5">
                {formatMyr(unlockedPayNowMyr)}
              </span>
              <span className="text-[11px] font-semibold text-indigo-700 block">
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
              <span className="text-indigo-700 tabular-nums">{formatMyr(exactInvoiceTotalMyr)}</span>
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
                  ? 'bg-indigo-50/60 border-indigo-600 ring-2 ring-indigo-600/20'
                  : 'bg-white border-zinc-200 hover:border-zinc-300'
              }`}
            >
              <div className="text-xs font-extrabold text-zinc-950 flex items-center justify-between gap-2">
                <span>Pay Exact Invoice Amount (Stripe)</span>
                <CreditCard className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
              </div>
              <div className="text-base font-black text-indigo-700 mt-1 tabular-nums">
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
                    ? 'bg-indigo-50/60 border-indigo-600 ring-2 ring-indigo-600/20'
                    : 'bg-white border-zinc-200 hover:border-zinc-300'
                }`}
              >
                <div className="text-xs font-extrabold text-zinc-950 flex items-center justify-between gap-2">
                  <span>Pay 30% Deposit (Stripe)</span>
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

          {payMethod === 'stripe' && (
            <div className="bg-zinc-50 border border-indigo-200 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-zinc-900 flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-indigo-700" />
                  Stripe Secure Card Checkout &middot; Exact Invoice Amount: {formatMyr(unlockedPayNowMyr)}
                </span>
                <span className="text-[11px] font-bold text-emerald-700">
                  256-Bit SSL Encrypted &middot; Instant Confirmation
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-bold text-zinc-600 mb-1">Cardholder Name</label>
                  <input
                    type="text"
                    value={stripeCardName}
                    onChange={(e) => setStripeCardName(e.target.value)}
                    placeholder="Name on card"
                    className="w-full px-3 py-2 bg-white border border-zinc-300 rounded-xl font-semibold text-zinc-900 outline-none focus:border-indigo-600"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] font-bold text-zinc-600 mb-1">Card Number</label>
                  <input
                    type="text"
                    value={stripeCardNumber}
                    onChange={(e) => setStripeCardNumber(e.target.value)}
                    placeholder="4242 •••• •••• 4242"
                    className="w-full px-3 py-2 bg-white border border-zinc-300 rounded-xl font-mono font-bold text-zinc-900 outline-none focus:border-indigo-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-zinc-600 mb-1">Expiry</label>
                  <input
                    type="text"
                    value={stripeCardExpiry}
                    onChange={(e) => setStripeCardExpiry(e.target.value)}
                    placeholder="MM/YY"
                    className="w-full px-3 py-2 bg-white border border-zinc-300 rounded-xl font-mono font-bold text-zinc-900 outline-none focus:border-indigo-600"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-bold text-zinc-600 mb-1">CVC</label>
                  <input
                    type="text"
                    value={stripeCardCvc}
                    onChange={(e) => setStripeCardCvc(e.target.value)}
                    placeholder="888"
                    className="w-full px-2.5 py-2 bg-white border border-zinc-300 rounded-xl font-mono font-bold text-zinc-900 outline-none focus:border-indigo-600"
                  />
                </div>
              </div>
            </div>
          )}

          {payMethod === 'bank_transfer' && (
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
          )}

          {activeBooking.paymentLinkUrl && !activeBooking.paymentLinkUrl.includes('/my-bookings') && (
            <a
              href={activeBooking.paymentLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full bg-zinc-950 hover:bg-zinc-800 text-white py-3 px-6 rounded-xl text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm"
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>Open Custom External Stripe Payment Link ({formatMyr(unlockedPayNowMyr)})</span>
            </a>
          )}

          <button
            type="button"
            disabled={payingUnlocked || !onPayUnlockedBooking}
            onClick={handlePayNowClick}
            className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-zinc-400 text-white py-4 px-6 rounded-2xl text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-md transition-all"
          >
            <CreditCard className="w-5 h-5 shrink-0" />
            <span>
              {payingUnlocked
                ? `Processing Stripe Payment (${formatMyr(unlockedPayNowMyr)})...`
                : payMethod === 'bank_transfer'
                ? `Submit Bank Transfer Notification · ${formatMyr(exactInvoiceDueMyr)}`
                : isCompletePackageUnlocked && payPlan === 'deposit_30'
                ? `Pay 30% Deposit via Stripe (${formatMyr(unlockedPayNowMyr)}) & Confirm Booking`
                : `Pay ${formatMyr(unlockedPayNowMyr)} via Stripe & Confirm Booking (Paid & Settled)`}
            </span>
          </button>
        </div>
      )}

      {/* Active Official E-Voucher */}
      {activeBooking ? (
        <OfficialVoucherCard
          booking={activeBooking}
          product={activeProduct}
          globalSettings={globalSettings}
          bookingEmail={globalSettings.bookingEmail || 'booking@gfkholidays.com'}
          flightsEmail={globalSettings.flightsEmail || 'flights@gfkholidays.com'}
          bankAccountName={globalSettings.bankAccountName}
          bankPartner={globalSettings.bankPartner}
          bankAccountNumber={globalSettings.bankAccountNumber}
          onRefreshSupplierTicket={onRefreshSupplierTicket}
        />
      ) : (
        <div className="bg-white border border-zinc-200 rounded-3xl p-10 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 text-zinc-300 mx-auto" />
          <h3 className="text-base font-extrabold text-zinc-900">
            Look up any GFK Holidays reservation above
          </h3>
          <p className="text-xs text-zinc-500 max-w-md mx-auto">
            After completing a booking, your confirmation reference and official downloadable E-Voucher are automatically saved here for instant access before and during travel.
          </p>
        </div>
      )}
    </div>
  );
}
