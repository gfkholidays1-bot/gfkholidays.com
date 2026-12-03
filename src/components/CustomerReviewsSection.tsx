import React, { useEffect, useMemo, useState } from 'react';
import {
  Star,
  Info,
  ShieldCheck,
  CheckCircle2,
  X,
  MessageSquarePlus,
  ChevronRight,
  Lock,
  ArrowRight
} from 'lucide-react';
import { CustomerReview, GlobalSettings, ReviewProductType } from '../types';
import {
  checkReviewEligibility,
  computeProductReviewStats,
  submitCustomerReview,
  verifyReviewPurchase
} from '../lib/reviews';
import { useCustomerSession } from '../lib/customerSession';
import { getSiteCopy } from '../lib/siteConfig';

/** Crisp GetYourGuide-style 5-star renderer supporting half-star fill */
export const StarRow: React.FC<{
  rating: number;
  size?: 'sm' | 'md' | 'xl';
}> = ({ rating, size = 'sm' }) => {
  const dim =
    size === 'xl' ? 'w-10 h-10 sm:w-11 sm:h-11' : size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  return (
    <div
      className={`inline-flex items-center ${size === 'xl' ? 'gap-2.5' : 'gap-0.5'}`}
      aria-label={`${rating.toFixed(1)} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((idx) => {
        const diff = rating - (idx - 1);
        const fillPct = diff >= 0.85 ? 100 : diff >= 0.35 ? 50 : 0;
        return (
          <span key={idx} className={`relative inline-block ${dim} shrink-0`}>
            <Star className={`${dim} text-slate-200 fill-slate-200`} />
            {fillPct > 0 && (
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fillPct}%` }}>
                <Star className={`${dim} text-[#FF5533] fill-[#FF5533]`} />
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
};

function formatReviewDate(rawDate: string): string {
  if (!rawDate) return '';
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return rawDate;
  return parsed.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });
}

function getInitial(name: string): string {
  const clean = (name || 'T').trim();
  return clean ? clean.charAt(0).toUpperCase() : 'T';
}

/** GetYourGuide-inspired "What travelers loved" highlight card */
export const WhatTravelersLovedCard: React.FC<{
  review: CustomerReview | null;
  totalReviews: number;
  onJumpToReviews: () => void;
}> = ({ review, totalReviews, onJumpToReviews }) => {
  if (!review) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-slate-900 tracking-tight">What travelers loved</h3>
        {totalReviews > 1 && (
          <button
            type="button"
            onClick={onJumpToReviews}
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
          >
            All {totalReviews} reviews
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#FF5533] text-white font-bold text-base flex items-center justify-center shrink-0">
            {getInitial(review.userName)}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate">
              {review.userName}
              {review.country ? ` – ${review.country}` : ''}
            </div>
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
              <span>{formatReviewDate(review.date)}</span>
              {review.verifiedBooking && (
                <>
                  <span>–</span>
                  <span className="font-semibold text-emerald-700">Verified buyer</span>
                </>
              )}
            </div>
          </div>
        </div>

        <StarRow rating={review.rating} size="md" />

        <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-line">
          {review.comment}
        </p>
      </div>
    </section>
  );
};

interface CustomerReviewsSectionProps {
  productId: string;
  productTitle: string;
  productType: ReviewProductType;
  allApprovedReviews: CustomerReview[];
  globalSettings?: Partial<GlobalSettings>;
  onSubmitted?: () => void;
}

export const CustomerReviewsSection: React.FC<CustomerReviewsSectionProps> = ({
  productId,
  productTitle,
  productType,
  allApprovedReviews,
  globalSettings,
  onSubmitted
}) => {
  const customerSession = useCustomerSession();
  const siteCopy = useMemo(() => getSiteCopy(globalSettings), [globalSettings]);
  const stats = useMemo(
    () => computeProductReviewStats(allApprovedReviews, productId),
    [allApprovedReviews, productId]
  );

  const [starFilter, setStarFilter] = useState<number | null>(null);
  const [showPolicyInfo, setShowPolicyInfo] = useState(false);
  const [visibleCount, setVisibleCount] = useState(5);

  // Automatic eligibility check for signed-in buyers
  const [autoEligibility, setAutoEligibility] = useState<{
    checked: boolean;
    eligible: boolean;
    alreadyReviewed?: boolean;
    bookingRef?: string;
    customerName?: string;
    country?: string;
    reviewToken?: string;
  }>({ checked: false, eligible: false });

  useEffect(() => {
    let active = true;
    if (!customerSession) {
      setAutoEligibility({ checked: true, eligible: false });
      return;
    }
    checkReviewEligibility(productId).then((res) => {
      if (!active) return;
      setAutoEligibility({
        checked: true,
        eligible: res.eligible,
        alreadyReviewed: res.alreadyReviewed,
        bookingRef: res.bookingRef,
        customerName: res.customerName,
        country: res.country,
        reviewToken: res.reviewToken
      });
    });
    return () => {
      active = false;
    };
  }, [productId, customerSession]);

  // 2-Step Verified Buyer Review Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [verifyBookingRef, setVerifyBookingRef] = useState('');
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifyingPurchase, setVerifyingPurchase] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [verifiedToken, setVerifiedToken] = useState('');
  const [verifiedBookingRef, setVerifiedBookingRef] = useState('');

  const [userName, setUserName] = useState('');
  const [country, setCountry] = useState('');
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState(false);

  const displayedReviews = useMemo(() => {
    return starFilter
      ? stats.reviews.filter((r) => Math.round(r.rating) === starFilter)
      : stats.reviews;
  }, [stats.reviews, starFilter]);

  const handleOpenModal = () => {
    setSubmitError('');
    setVerifyError('');
    setSubmitSuccess(false);
    if (autoEligibility.eligible && autoEligibility.reviewToken && autoEligibility.bookingRef) {
      setVerifiedToken(autoEligibility.reviewToken);
      setVerifiedBookingRef(autoEligibility.bookingRef);
      setUserName(autoEligibility.customerName || customerSession?.displayName || '');
      setCountry(autoEligibility.country || '');
    } else {
      setVerifiedToken('');
      setVerifiedBookingRef('');
      setVerifyEmail(customerSession?.email || '');
      setVerifyBookingRef('');
    }
    setModalOpen(true);
  };

  const handleVerifyPurchaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError('');
    setVerifyingPurchase(true);
    try {
      const res = await verifyReviewPurchase({
        productId,
        bookingRef: verifyBookingRef,
        email: verifyEmail || customerSession?.email
      });
      if (!res.eligible || !res.reviewToken || !res.bookingRef) {
        setVerifyError(
          res.error ||
            'No confirmed purchase found for this experience. Only verified buyers can review.'
        );
        return;
      }
      setVerifiedToken(res.reviewToken);
      setVerifiedBookingRef(res.bookingRef);
      if (res.customerName) setUserName(res.customerName);
      if (res.country) setCountry(res.country);
    } finally {
      setVerifyingPurchase(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    setSubmitting(true);
    try {
      const res = await submitCustomerReview({
        productId,
        productTitle,
        productType,
        userName,
        country,
        rating,
        title,
        comment,
        bookingRef: verifiedBookingRef,
        email: verifyEmail || customerSession?.email,
        reviewToken: verifiedToken,
        honeypot
      });
      if (!res.ok) {
        setSubmitError(res.error || 'Could not submit your verified review. Please try again.');
        return;
      }
      setSubmitSuccess(true);
      setAutoEligibility((prev) => ({ ...prev, eligible: false, alreadyReviewed: true }));
      setTitle('');
      setComment('');
      setRating(5);
      onSubmitted?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section id="customer-reviews" className="scroll-mt-24 pt-8 border-t border-slate-200 space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            {siteCopy.productReviewsHeading}
          </h2>
          <button
            type="button"
            onClick={() => setShowPolicyInfo((v) => !v)}
            aria-label="How GFK Holidays verifies customer reviews"
            className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <Info className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleOpenModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-full border border-slate-900 text-slate-900 text-xs font-bold hover:bg-slate-900 hover:text-white transition-colors cursor-pointer"
        >
          {autoEligibility.eligible ? (
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          ) : (
            <MessageSquarePlus className="w-4 h-4" />
          )}
          <span>{autoEligibility.eligible ? 'Write verified review' : 'Write a review'}</span>
        </button>
      </div>

      {/* Purchase-Only Policy Notice */}
      {showPolicyInfo && (
        <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600 leading-relaxed flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-slate-900 mb-1">
              100% Purchase-Verified Traveler Reviews
            </div>
            {siteCopy.reviewsVerifiedNotice} Every submission is also moderated by our Kuala Lumpur team before going live.
          </div>
        </div>
      )}

      {/* Prominent GetYourGuide Rating Summary */}
      {stats.count > 0 ? (
        <div className="space-y-6">
          <div className="flex flex-col items-center text-center py-4 space-y-3">
            <div className="flex items-baseline justify-center gap-1 tabular-nums">
              <span className="text-4xl sm:text-5xl font-extrabold text-slate-950 tracking-tight">
                {stats.average.toFixed(1)}
              </span>
              <span className="text-2xl font-bold text-slate-500">/5</span>
            </div>

            <StarRow rating={stats.average} size="xl" />

            <p className="text-sm text-slate-600 font-medium">
              Based on {stats.count.toLocaleString()}{' '}
              {stats.count === 1 ? 'verified review' : 'verified reviews'}
            </p>
          </div>

          {/* Interactive Star Filter Row */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setStarFilter(null);
                setVisibleCount(5);
              }}
              className={`px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                starFilter === null
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
              }`}
            >
              All ({stats.count})
            </button>
            {[5, 4, 3, 2, 1].map((s) => {
              const bucketCount = stats.breakdown[s as 1 | 2 | 3 | 4 | 5];
              if (bucketCount === 0) return null;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setStarFilter(starFilter === s ? null : s);
                    setVisibleCount(5);
                  }}
                  className={`inline-flex items-center gap-1 px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                    starFilter === s
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <Star className="w-3 h-3 fill-[#FF5533] text-[#FF5533]" />
                  {s} ({bucketCount})
                </button>
              );
            })}
          </div>

          {/* Individual Verified Review Cards */}
          <div className="divide-y divide-slate-200 border-t border-slate-200">
            {displayedReviews.slice(0, visibleCount).map((rev) => (
              <article key={rev.id} className="py-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#FF5533] text-white font-bold text-sm flex items-center justify-center shrink-0">
                      {getInitial(rev.userName)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {rev.userName}
                        {rev.country ? ` – ${rev.country}` : ''}
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                        <span>{formatReviewDate(rev.date)}</span>
                        {rev.verifiedBooking && (
                          <>
                            <span>–</span>
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Verified purchase
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <StarRow rating={rev.rating} size="sm" />
                </div>

                {rev.title && <h4 className="text-sm font-bold text-slate-900">{rev.title}</h4>}
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  {rev.comment}
                </p>

                {rev.adminReply && (
                  <div className="mt-2.5 pl-4 border-l-2 border-slate-300 bg-slate-50/80 rounded-r-xl p-3 text-xs text-slate-700">
                    <div className="font-bold text-slate-900 mb-1">
                      Response from GFK Holidays Malaysia
                    </div>
                    <p className="whitespace-pre-line">{rev.adminReply}</p>
                  </div>
                )}
              </article>
            ))}
          </div>

          {displayedReviews.length > visibleCount && (
            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((n) => n + 5)}
                className="px-6 py-2.5 rounded-full border border-slate-300 text-xs font-bold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Show more reviews ({displayedReviews.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-6 sm:p-8 text-center space-y-3">
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-white border border-slate-200 mx-auto">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="text-base font-bold text-slate-900">
            No published reviews for this experience yet
          </div>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {siteCopy.reviewsVerifiedNotice}
          </p>
          <button
            type="button"
            onClick={handleOpenModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-full bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <MessageSquarePlus className="w-4 h-4" />
            Verify purchase &amp; write review
          </button>
        </div>
      )}

      {/* 2-Step Verified-Purchase Review Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between z-10">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {verifiedToken ? 'Write your verified review' : 'Verify your purchase first'}
                </h3>
                <p className="text-xs text-slate-500 line-clamp-1">{productTitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-full text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {submitSuccess ? (
              <div className="p-6 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h4 className="text-lg font-bold text-slate-900">
                    Thank you! Verified review submitted
                  </h4>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Your booking <span className="font-mono font-bold text-slate-900">{verifiedBookingRef}</span> was verified. Our moderation team will publish your review shortly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-6 py-2.5 min-h-[44px] rounded-full bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : !verifiedToken ? (
              <form onSubmit={handleVerifyPurchaseSubmit} className="p-6 space-y-4">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex items-start gap-3">
                  <Lock className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-bold text-slate-900 block mb-0.5">
                      Verified Buyers Only
                    </span>
                    Enter the <strong>Booking Reference</strong> and <strong>Booking Email</strong> from your confirmed GFK Holidays order to unlock the review form.
                  </div>
                </div>

                {autoEligibility.alreadyReviewed && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-semibold text-emerald-800">
                    You have already submitted a review for your signed-in booking of this experience. If you have another confirmed booking reference, verify it below.
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Booking Reference ID *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={verifyBookingRef}
                    onChange={(e) => setVerifyBookingRef(e.target.value)}
                    placeholder="e.g. GFK842910"
                    className="w-full px-3.5 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Email used at booking *
                  </label>
                  <input
                    type="email"
                    required
                    maxLength={160}
                    value={verifyEmail}
                    onChange={(e) => setVerifyEmail(e.target.value)}
                    placeholder="traveler@example.com"
                    className="w-full px-3.5 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white"
                  />
                </div>

                {verifyError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                    {verifyError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2.5 min-h-[44px] rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={verifyingPurchase}
                    className="inline-flex items-center gap-1.5 px-6 py-2.5 min-h-[44px] rounded-full bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    <span>{verifyingPurchase ? 'Checking booking...' : 'Verify purchase'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSubmit} className="p-6 space-y-4">
                <div className="hidden" aria-hidden="true">
                  <input
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                  />
                </div>

                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    Verified purchase: <span className="font-mono">{verifiedBookingRef}</span>
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-2">
                    Your overall rating *
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((s) => {
                      const active = s <= (hoverRating || rating);
                      return (
                        <button
                          key={s}
                          type="button"
                          onMouseEnter={() => setHoverRating(s)}
                          onMouseLeave={() => setHoverRating(0)}
                          onClick={() => setRating(s)}
                          className="p-1 transition-transform hover:scale-110 cursor-pointer"
                        >
                          <Star
                            className={`w-8 h-8 ${
                              active
                                ? 'fill-[#FF5533] text-[#FF5533]'
                                : 'fill-slate-200 text-slate-200'
                            }`}
                          />
                        </button>
                      );
                    })}
                    <span className="ml-2 text-sm font-bold text-slate-800 tabular-nums">
                      {rating} / 5
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Your name *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={120}
                      value={userName}
                      onChange={(e) => setUserName(e.target.value)}
                      placeholder="e.g. Aarav K."
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Country
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      placeholder="e.g. India, UK, Singapore"
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Review title (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Summarize your trip in one line"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Your experience *
                  </label>
                  <textarea
                    rows={4}
                    required
                    minLength={10}
                    maxLength={2000}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="What stood out about the guide, pickup, tickets, or itinerary?"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white"
                  />
                </div>

                {submitError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                    {submitError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2.5 min-h-[44px] rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 min-h-[44px] rounded-full bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? 'Submitting...' : 'Submit verified review'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
