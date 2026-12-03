import React from 'react';
import {
  ArrowRight,
  Check,
  FileText,
  ShieldCheck,
  Star,
  X
} from 'lucide-react';
import { VERIFIED_TRAVELER_REVIEWS } from '../lib/editorialCopy';

interface TrustAndPolicySectionProps {
  onOpenTerms?: () => void;
  onRequestQuote?: () => void;
  onNavigate?: (path: string, params?: any) => void;
}

const STANDARD_INCLUSIONS = [
  'Hand-picked 3-Star, 4-Star, or 5-Star Malaysian hotel stays with daily breakfast',
  'Private air-conditioned airport transfers with flight-delay tracking at KLIA, LGK, PEN & BKI',
  'Licensed English-speaking local guide and confirmed attraction e-tickets',
  'Direct Malaysian DMC pricing with instant MYR, INR, and SGD checkout',
  '24/7 Kuala Lumpur ground operations desk via WhatsApp and phone'
];

const STANDARD_EXCLUSIONS = [
  'International and domestic flight tickets (custom quotes available in Flight Finder)',
  'Malaysia Tourism Tax (MYR 10 per room per night for non-Malaysian guests, paid at check-in)',
  'Lunches, dinners, and personal beverages not listed in your day-by-day itinerary',
  'Optional water sports, spa upgrades, personal shopping, and gratuities',
  'Personal travel and medical insurance'
];

const PLAIN_LANGUAGE_TERMS = [
  {
    title: 'Clear Booking Confirmation',
    body: 'Attraction e-tickets issue instantly after payment. Complete holiday packages are verified with hotels and transfers first, then settled securely via credit/debit card or approved bank transfer.'
  },
  {
    title: '30% Deposit Option on Packages',
    body: 'Multi-day holiday packages can be reserved with a 30% booking deposit (or 100% full payment), with the remaining balance settled before arrival.'
  },
  {
    title: 'Plain-Language Cancellation & Rescheduling',
    body: 'Because hotel allotments and gate tickets are locked directly at wholesale local rates, paid bookings are non-refundable once confirmed. Need to move your travel date? Request a reschedule at least 7 days before departure and our desk will coordinate with partner suppliers.'
  },
  {
    title: 'Open-Date Ticket Flexibility',
    body: 'Eligible 15-day or 30-day open attraction vouchers remain valid throughout the printed window and may be transferred unused prior to gate scan.'
  }
];

export default function TrustAndPolicySection({
  onOpenTerms,
  onRequestQuote,
  onNavigate
}: TrustAndPolicySectionProps) {
  const handleOpenTerms = () => {
    if (onOpenTerms) onOpenTerms();
    else if (onNavigate) onNavigate('/terms');
  };

  const handleRequestQuote = () => {
    if (onRequestQuote) onRequestQuote();
    else if (onNavigate) onNavigate('/help');
  };

  return (
    <section
      id="trust-and-policies"
      className="scroll-mt-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 w-full space-y-10"
    >
      {/* Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-slate-200">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0066FF]">
            Why Book Direct
          </p>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0D1B3E] tracking-tight leading-tight">
            Traveler Reviews, Inclusions &amp; Booking Terms
          </h2>
          <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed">
            Verified reviews from guests hosted by our Kuala Lumpur team, clear trip inclusions and exclusions, and straightforward booking terms.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleRequestQuote}
            className="px-5 py-2.5 rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shadow-xs"
          >
            Request a Quote
          </button>
          <button
            type="button"
            onClick={handleOpenTerms}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-[#0D1B3E] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 text-slate-500" />
            <span>Full Policy Document</span>
          </button>
        </div>
      </div>

      {/* 1. Concise Verified Customer Reviews */}
      <div>
        <div className="flex items-baseline justify-between gap-4 mb-5">
          <h3 className="text-lg sm:text-xl font-extrabold text-[#0D1B3E] tracking-tight">
            What Recent Travelers Say
          </h3>
          <span className="text-xs font-semibold text-slate-500 tabular-nums">
            4.9 / 5.0 across 73,900+ hosted guests
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {VERIFIED_TRAVELER_REVIEWS.map((review) => (
            <figure
              key={review.id}
              className="bg-white border border-slate-200 rounded-[22px] p-6 flex flex-col justify-between gap-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                  <span className="inline-flex items-center gap-1 font-bold text-[#0D1B3E]">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    {review.rating}
                  </span>
                  <span>{review.travelDate}</span>
                </div>
                <blockquote className="text-sm text-slate-700 leading-[1.7]">
                  &ldquo;{review.quote}&rdquo;
                </blockquote>
              </div>

              <figcaption className="pt-4 border-t border-slate-100 space-y-0.5">
                <div className="text-sm font-bold text-[#0D1B3E]">{review.name}</div>
                <div className="text-xs text-slate-500">
                  {review.origin} · {review.tripTaken}
                </div>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>

      {/* 2. Clear Inclusions vs. Exclusions Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-[22px] p-6 sm:p-7 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h3 className="text-lg font-extrabold text-[#0D1B3E] tracking-tight">
              What&rsquo;s Included
            </h3>
            <span className="text-xs font-bold text-[#0066FF]">Standard on Packages</span>
          </div>
          <ul className="space-y-3 text-sm text-slate-700">
            {STANDARD_INCLUSIONS.map((item, idx) => (
              <li key={idx} className="flex items-start gap-3 leading-relaxed">
                <Check className="w-4 h-4 text-[#0066FF] mt-1 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-white border border-slate-200 rounded-[22px] p-6 sm:p-7 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h3 className="text-lg font-extrabold text-[#0D1B3E] tracking-tight">
              What&rsquo;s Not Included
            </h3>
            <span className="text-xs font-bold text-slate-500">Transparent Exclusions</span>
          </div>
          <ul className="space-y-3 text-sm text-slate-700">
            {STANDARD_EXCLUSIONS.map((item, idx) => (
              <li key={idx} className="flex items-start gap-3 leading-relaxed">
                <X className="w-4 h-4 text-rose-500 mt-1 shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* 3. Plain-Language Cancellation & Booking Terms */}
      <div className="bg-[#F8FAFC] border border-slate-200 rounded-[24px] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#0066FF] shrink-0" />
            <div>
              <h3 className="text-lg font-extrabold text-[#0D1B3E] tracking-tight">
                Booking &amp; Cancellation Terms
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Clear rules written for travelers—no buried legal jargon.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleOpenTerms}
            className="text-xs font-bold text-[#0066FF] hover:text-[#0052CC] inline-flex items-center gap-1 cursor-pointer self-start sm:self-auto shrink-0"
          >
            <span>Read Full Terms &amp; Settlement Policy</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {PLAIN_LANGUAGE_TERMS.map((term, idx) => (
            <div key={idx} className="space-y-1.5">
              <h4 className="text-sm font-bold text-[#0D1B3E]">
                0{idx + 1}. {term.title}
              </h4>
              <p className="text-sm text-slate-600 leading-[1.68]">{term.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
