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

      <header className="border-b border-zinc-200 pb-4 space-y-1.5">
        <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-zinc-950">
          Terms, Conditions &amp; Settlement Policy
        </h1>
        <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">
          Applies across all Holiday Packages, Attraction Tickets, Hotels, Private Transfers &amp; Cruises. Activity-specific rules shown at checkout supplement these core terms.
        </p>
        {globalSettings.cancellationPolicyHeadline && (
          <p className="text-xs font-semibold text-amber-800 bg-amber-50 border-l-2 border-amber-500 px-3 py-1.5 rounded-r-lg mt-2">
            {globalSettings.cancellationPolicyHeadline}
          </p>
        )}
      </header>

      {/* Quick Key Rules Strip (Clean 3-column summary, no heavy cards-within-cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3.5 space-y-1">
          <div className="font-extrabold text-zinc-950">No Free Cancellation</div>
          <p className="text-zinc-600 leading-snug">
            All paid bookings are final once settled. 30% deposit applies only to Complete Packages.
          </p>
        </div>
        <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3.5 space-y-1">
          <div className="font-extrabold text-zinc-950">Open Ticket Validity &amp; Resale</div>
          <p className="text-zinc-600 leading-snug">
            Eligible open tickets (15/30 days) may be transferred or resold unused prior to scan.
          </p>
        </div>
        <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3.5 space-y-1">
          <div className="font-extrabold text-zinc-950">{waitDays}-Day Payout Protection</div>
          <p className="text-zinc-600 leading-snug">
            Approved exceptions issue instant 100% Travel Credit or settle after Stripe clears (~{waitDays}d).
          </p>
        </div>
      </div>

      {/* Concise Numbered Sections */}
      <div className="divide-y divide-zinc-200 border border-zinc-200 rounded-2xl bg-white">
        {sections.map((sec) => (
          <section key={sec.id} id={sec.id} className="p-4 sm:p-5 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-zinc-950">
                {sec.title}
              </h2>
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                {sec.label}
              </span>
            </div>
            <ul className="space-y-1.5 text-xs sm:text-[13px] text-zinc-600 leading-relaxed">
              {sec.points.map((pt, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="w-1 h-1 rounded-full bg-emerald-600 mt-2 shrink-0" />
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
