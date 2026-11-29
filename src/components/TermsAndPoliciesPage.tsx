import React from 'react';
import { ArrowLeft, Mail, Phone, ShieldCheck } from 'lucide-react';
import { GlobalSettings } from '../types';
import { getGfkUniversalTermsSections } from '../lib/legalTerms';

interface TermsAndPoliciesPageProps {
  globalSettings: GlobalSettings;
  onNavigate: (path: string, params?: any) => void;
  onBack?: () => void;
}

export default function TermsAndPoliciesPage({
  globalSettings,
  onNavigate,
  onBack
}: TermsAndPoliciesPageProps) {
  const stripeFeePct =
    globalSettings.stripeFeePercent !== undefined
      ? Number(globalSettings.stripeFeePercent)
      : 8;
  const waitDays =
    globalSettings.stripePayoutWaitDays !== undefined
      ? Math.max(1, Number(globalSettings.stripePayoutWaitDays))
      : 30;

  const sections = getGfkUniversalTermsSections({
    stripeFeePercent: stripeFeePct,
    stripePayoutWaitDays: waitDays
  });

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 pb-14 w-full font-sans space-y-5 text-zinc-900">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => (onBack ? onBack() : onNavigate('/'))}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-600 hover:text-zinc-950 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>
        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>GFK Holidays Sdn Bhd</span>
        </span>
      </div>

      <header className="border-b border-zinc-200 pb-5 space-y-2">
        <p className="font-accent text-sm text-emerald-700">
          Plain-Language Traveler Safeguards
        </p>
        <h1
          className="font-editorial font-bold tracking-tight text-zinc-950 leading-[1.15]"
          style={{ fontSize: 'clamp(1.65rem, 3vw, 2.35rem)' }}
        >
          Terms, Conditions &amp; Settlement Policy
        </h1>
        <p className="text-sm sm:text-[15px] text-zinc-600 leading-[1.7] prose-travel">
          Applies across all Holiday Packages, Attraction Tickets, Hotels, Private Transfers &amp; Cruises. Activity-specific rules shown at checkout supplement these core terms.
        </p>
        {globalSettings.cancellationPolicyHeadline && (
          <p className="text-xs sm:text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-200 px-4 py-2.5 rounded-xl mt-2 leading-relaxed">
            {globalSettings.cancellationPolicyHeadline}
          </p>
        )}
      </header>

      {/* Quick Key Rules Strip (Clean 3-column summary, no heavy cards-within-cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
        <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 space-y-1.5">
          <div className="font-bold text-zinc-950">Clear Final-Rate Pricing</div>
          <p className="text-xs sm:text-[13px] text-zinc-600 leading-[1.65]">
            Paid bookings lock in direct wholesale rates and are non-refundable once confirmed. A 30% deposit option applies to Complete Packages.
          </p>
        </div>
        <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 space-y-1.5">
          <div className="font-bold text-zinc-950">Open Ticket Validity &amp; Transfer</div>
          <p className="text-xs sm:text-[13px] text-zinc-600 leading-[1.65]">
            Eligible open tickets (15/30 days) remain valid across the printed window and may be transferred unused before gate scan.
          </p>
        </div>
        <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 space-y-1.5">
          <div className="font-bold text-zinc-950">{waitDays}-Day Payout Protection</div>
          <p className="text-xs sm:text-[13px] text-zinc-600 leading-[1.65]">
            Approved exceptions receive instant 100% Travel Credit or settle once Stripe clears (~{waitDays} days).
          </p>
        </div>
      </div>

      {/* Concise Numbered Sections */}
      <div className="divide-y divide-zinc-200 border border-zinc-200 rounded-2xl bg-white">
        {sections.map((sec) => (
          <section key={sec.id} id={sec.id} className="p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-editorial text-lg sm:text-xl font-bold text-zinc-950">
                {sec.title}
              </h2>
              <span className="text-xs font-semibold text-zinc-400">
                {sec.label}
              </span>
            </div>
            <ul className="space-y-2 text-sm text-zinc-700 leading-[1.7] prose-travel">
              {sec.points.map((pt, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 mt-2.5 shrink-0" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Compact Footer Desk & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 text-xs text-zinc-600">
        <div>
          <strong className="text-zinc-900">GFK Holidays Sdn Bhd</strong> · 299a Jalan Pudu, 55100 Kuala Lumpur (Reg. 1290384-H)
        </div>
        <div className="flex flex-wrap items-center gap-4 font-semibold text-zinc-800">
          <span className="inline-flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-emerald-700" />
            {globalSettings.bookingEmail || 'booking@gfkholidays.com'}
          </span>
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <Phone className="w-3.5 h-3.5 text-emerald-700" />
            +60 18 941 3812
          </span>
        </div>
      </div>

      <div className="flex flex-wrap gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => onNavigate('/search')}
          className="px-4 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold cursor-pointer"
        >
          Holiday Packages
        </button>
        <button
          type="button"
          onClick={() => onNavigate('/tickets')}
          className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
        >
          Instant Tickets
        </button>
        <button
          type="button"
          onClick={() => onNavigate('/my-bookings')}
          className="px-4 py-2.5 rounded-xl bg-white border border-zinc-300 hover:bg-zinc-100 text-zinc-900 text-xs font-bold cursor-pointer"
        >
          My Trips
        </button>
      </div>
    </div>
  );
}
