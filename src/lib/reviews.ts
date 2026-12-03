import { useEffect, useState, useCallback } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  setDoc,
  where
} from 'firebase/firestore';
import { getFirebaseFirestore } from './firebase';
import { handleFirestoreError, OperationType } from '../hooks/useFirestore';
import { CustomerReview, ReviewProductType, ReviewSource, ReviewStatus } from '../types';

const REVIEWS_EVENT = 'gfk_reviews_updated';

let cachedApprovedReviews: CustomerReview[] | null = null;
let lastApprovedFetchAt = 0;
let inFlightApprovedPromise: Promise<CustomerReview[]> | null = null;

function sanitizeText(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function normalizeReviewDoc(raw: Record<string, any>, fallbackId?: string): CustomerReview {
  const id = String(raw.id || fallbackId || `rev_${Date.now()}`).trim();
  const status: ReviewStatus =
    raw.status === 'approved' || raw.status === 'rejected' || raw.status === 'pending'
      ? raw.status
      : 'approved'; // Legacy docs without status treated cleanly if returned by approved query
  const productType: ReviewProductType =
    raw.productType === 'package' ||
    raw.productType === 'ticket' ||
    raw.productType === 'hotel' ||
    raw.productType === 'transport' ||
    raw.productType === 'general'
      ? raw.productType
      : 'general';
  const source: ReviewSource =
    raw.source === 'customer_web' ||
    raw.source === 'verified_booking' ||
    raw.source === 'admin_import'
      ? raw.source
      : 'customer_web';

  const numericRating = Number(raw.rating);
  const clampedRating = Number.isFinite(numericRating)
    ? Math.min(5, Math.max(1, Math.round(numericRating * 10) / 10))
    : 5;

  return {
    id,
    productId: String(raw.productId || 'general').trim(),
    ...(raw.productTitle ? { productTitle: String(raw.productTitle).trim() } : {}),
    productType,
    userName: String(raw.userName || 'Verified Traveler').trim(),
    ...(raw.country ? { country: String(raw.country).trim() } : {}),
    rating: clampedRating,
    ...(raw.title ? { title: String(raw.title).trim() } : {}),
    comment: String(raw.comment || '').trim(),
    date: String(raw.date || new Date().toISOString().slice(0, 10)).trim(),
    createdAt: String(raw.createdAt || new Date().toISOString()).trim(),
    status,
    verifiedBooking: Boolean(raw.verifiedBooking ?? raw.verified ?? false),
    ...(raw.bookingRef ? { bookingRef: String(raw.bookingRef).trim() } : {}),
    source,
    featured: Boolean(raw.featured),
    ...(raw.avatar ? { avatar: String(raw.avatar).trim() } : {}),
    ...(raw.adminReply ? { adminReply: String(raw.adminReply).trim() } : {}),
    ...(raw.adminRepliedAt ? { adminRepliedAt: String(raw.adminRepliedAt).trim() } : {}),
    ...(raw.moderatedBy ? { moderatedBy: String(raw.moderatedBy).trim() } : {}),
    ...(raw.moderatedAt ? { moderatedAt: String(raw.moderatedAt).trim() } : {})
  };
}

function sortReviewsNewestFirst(list: CustomerReview[]): CustomerReview[] {
  return [...list].sort((a, b) => {
    const aKey = String(a.createdAt || a.date || '');
    const bKey = String(b.createdAt || b.date || '');
    return bKey.localeCompare(aKey);
  });
}

export function broadcastReviewsChanged(): void {
  cachedApprovedReviews = null;
  lastApprovedFetchAt = 0;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(REVIEWS_EVENT));
  }
}

export async function fetchApprovedReviews(force = false): Promise<CustomerReview[]> {
  const now = Date.now();
  if (!force && cachedApprovedReviews && now - lastApprovedFetchAt < 60_000) {
    return cachedApprovedReviews;
  }
  if (!force && inFlightApprovedPromise) {
    return inFlightApprovedPromise;
  }

  inFlightApprovedPromise = (async () => {
    try {
      const db = getFirebaseFirestore();
      if (!db) throw new Error('Firestore not initialized');
      const q = query(collection(db, 'reviews'), where('status', '==', 'approved'));
      const snap = await getDocs(q);
      const list = sortReviewsNewestFirst(
        snap.docs.map((d) => normalizeReviewDoc(d.data(), d.id))
      );
      cachedApprovedReviews = list;
      lastApprovedFetchAt = Date.now();
      return list;
    } catch (_fsErr) {
      // Fallback to Express API (useful if Firestore client is briefly offline)
      try {
        const res = await fetch('/api/reviews', { headers: { Accept: 'application/json' } });
        if (res.ok) {
          const data = await res.json();
          const list = sortReviewsNewestFirst(
            Array.isArray(data?.reviews)
              ? data.reviews.map((r: any) => normalizeReviewDoc(r))
              : []
          );
          cachedApprovedReviews = list;
          lastApprovedFetchAt = Date.now();
          return list;
        }
      } catch (_apiErr) {}
      return cachedApprovedReviews || [];
    } finally {
      inFlightApprovedPromise = null;
    }
  })();

  return inFlightApprovedPromise;
}

export async function fetchAllReviewsForAdmin(): Promise<CustomerReview[]> {
  try {
    const db = getFirebaseFirestore();
    if (!db) throw new Error('Firestore not initialized');
    const snap = await getDocs(collection(db, 'reviews'));
    return sortReviewsNewestFirst(
      snap.docs.map((d) => normalizeReviewDoc(d.data(), d.id))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'reviews');
    throw err;
  }
}

export interface ReviewPurchaseEligibility {
  eligible: boolean;
  bookingRef?: string;
  customerName?: string;
  country?: string;
  reviewToken?: string;
  alreadyReviewed?: boolean;
  error?: string;
}

export async function checkReviewEligibility(
  productId: string
): Promise<ReviewPurchaseEligibility> {
  const cleanId = sanitizeText(productId, 128);
  if (!cleanId) return { eligible: false };
  try {
    const { getCustomerAuthHeaders } = await import('./customerSession');
    const headers = await getCustomerAuthHeaders({ Accept: 'application/json' });
    if (!headers.Authorization) return { eligible: false };
    const res = await fetch(`/api/reviews/eligible?productId=${encodeURIComponent(cleanId)}`, {
      headers,
      cache: 'no-store'
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) {
      return {
        eligible: Boolean(data.eligible),
        bookingRef: data.bookingRef,
        customerName: data.customerName,
        country: data.country,
        reviewToken: data.reviewToken,
        alreadyReviewed: Boolean(data.alreadyReviewed)
      };
    }
  } catch {
    // Ignore transient eligibility check error
  }
  return { eligible: false };
}

export async function verifyReviewPurchase(params: {
  productId: string;
  bookingRef?: string;
  email?: string;
}): Promise<ReviewPurchaseEligibility> {
  try {
    const [{ apiFetch }, { getCustomerAuthHeaders }] = await Promise.all([
      import('./csrf'),
      import('./customerSession')
    ]);
    const headers = await getCustomerAuthHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json'
    });
    const res = await apiFetch('/api/reviews/verify-purchase', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        productId: sanitizeText(params.productId, 128),
        bookingRef: sanitizeText(params.bookingRef, 80).toUpperCase(),
        email: sanitizeText(params.email, 160).toLowerCase()
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok && data?.eligible && data?.reviewToken) {
      return {
        eligible: true,
        bookingRef: data.bookingRef,
        customerName: data.customerName,
        country: data.country,
        reviewToken: data.reviewToken
      };
    }
    return {
      eligible: false,
      error:
        data?.error ||
        'We could not verify a confirmed purchase for this experience. Please check your Booking Reference and email.'
    };
  } catch {
    return {
      eligible: false,
      error: 'Unable to verify your booking right now. Please try again shortly.'
    };
  }
}

export interface SubmitCustomerReviewInput {
  productId: string;
  productTitle?: string;
  productType?: ReviewProductType;
  userName: string;
  country?: string;
  rating: number;
  title?: string;
  comment: string;
  bookingRef?: string;
  email?: string;
  reviewToken?: string;
  honeypot?: string;
}

export interface SubmitCustomerReviewResult {
  ok: boolean;
  id?: string;
  bookingRefMatched?: boolean;
  error?: string;
}

export async function submitCustomerReview(
  input: SubmitCustomerReviewInput
): Promise<SubmitCustomerReviewResult> {
  const productId = sanitizeText(input.productId, 128);
  const productTitle = sanitizeText(input.productTitle, 200);
  const productType: ReviewProductType = input.productType || 'general';
  const userName = sanitizeText(input.userName, 120);
  const country = sanitizeText(input.country, 80);
  const title = sanitizeText(input.title, 140);
  const comment = sanitizeText(input.comment, 2000);
  const bookingRef = sanitizeText(input.bookingRef, 80).toUpperCase();
  const email = sanitizeText(input.email, 160).toLowerCase();
  const rating = Math.min(5, Math.max(1, Math.round(Number(input.rating) || 5)));

  if (!productId || userName.length < 2) {
    return { ok: false, error: 'Please enter your name (at least 2 characters).' };
  }
  if (comment.length < 10) {
    return { ok: false, error: 'Please share at least 10 characters about your experience.' };
  }

  try {
    const [{ apiFetch }, { getCustomerAuthHeaders }] = await Promise.all([
      import('./csrf'),
      import('./customerSession')
    ]);
    const headers = await getCustomerAuthHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json'
    });
    const res = await apiFetch('/api/reviews/submit', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        productId,
        productTitle,
        productType,
        userName,
        country,
        rating,
        title,
        comment,
        bookingRef,
        email,
        reviewToken: input.reviewToken || '',
        website: input.honeypot || ''
      })
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.ok) {
      return {
        ok: true,
        id: json.id,
        bookingRefMatched: Boolean(json.bookingRefMatched)
      };
    }
    return {
      ok: false,
      error:
        json?.error ||
        'Only travelers with a verified purchase for this experience can submit a review.'
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to submit your verified review right now. Please try again shortly.'
    };
  }
}

function buildAdminReviewPayload(review: CustomerReview): Record<string, any> {
  const nowIso = new Date().toISOString();
  const payload: Record<string, any> = {
    id: sanitizeText(review.id, 128),
    productId: sanitizeText(review.productId || 'general', 128),
    userName: sanitizeText(review.userName, 120),
    rating: Math.min(5, Math.max(1, Math.round((Number(review.rating) || 5) * 10) / 10)),
    comment: sanitizeText(review.comment, 2000),
    date: sanitizeText(review.date || nowIso.slice(0, 10), 40),
    createdAt: sanitizeText(review.createdAt || nowIso, 64),
    status:
      review.status === 'approved' || review.status === 'rejected' || review.status === 'pending'
        ? review.status
        : 'pending',
    verifiedBooking: Boolean(review.verifiedBooking),
    featured: Boolean(review.featured)
  };

  const productTitle = sanitizeText(review.productTitle, 200);
  if (productTitle) payload.productTitle = productTitle;
  if (
    review.productType === 'package' ||
    review.productType === 'ticket' ||
    review.productType === 'hotel' ||
    review.productType === 'transport' ||
    review.productType === 'general'
  ) {
    payload.productType = review.productType;
  }
  const country = sanitizeText(review.country, 80);
  if (country) payload.country = country;
  const title = sanitizeText(review.title, 140);
  if (title) payload.title = title;
  const bookingRef = sanitizeText(review.bookingRef, 80).toUpperCase();
  if (bookingRef) payload.bookingRef = bookingRef;
  if (
    review.source === 'customer_web' ||
    review.source === 'verified_booking' ||
    review.source === 'admin_import'
  ) {
    payload.source = review.source;
  }
  const avatar = sanitizeText(review.avatar, 500);
  if (avatar) payload.avatar = avatar;
  const adminReply = sanitizeText(review.adminReply, 1000);
  if (adminReply) {
    payload.adminReply = adminReply;
    payload.adminRepliedAt = sanitizeText(review.adminRepliedAt || nowIso, 64);
  }
  const moderatedBy = sanitizeText(review.moderatedBy, 160);
  if (moderatedBy) payload.moderatedBy = moderatedBy;
  const moderatedAt = sanitizeText(review.moderatedAt || nowIso, 64);
  if (moderatedAt) payload.moderatedAt = moderatedAt;

  return payload;
}

export async function adminSaveReview(review: CustomerReview): Promise<CustomerReview> {
  const payload = buildAdminReviewPayload(review);
  try {
    const db = getFirebaseFirestore();
    if (!db) throw new Error('Firestore not initialized');
    await setDoc(doc(db, 'reviews', payload.id), payload);
    broadcastReviewsChanged();
    return normalizeReviewDoc(payload, payload.id);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `reviews/${payload.id}`);
    throw err;
  }
}

export async function adminDeleteReview(reviewId: string): Promise<void> {
  const cleanId = sanitizeText(reviewId, 128);
  if (!cleanId) return;
  try {
    const db = getFirebaseFirestore();
    if (!db) throw new Error('Firestore not initialized');
    await deleteDoc(doc(db, 'reviews', cleanId));
    broadcastReviewsChanged();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `reviews/${cleanId}`);
    throw err;
  }
}

export interface ProductReviewStats {
  count: number;
  average: number;
  verifiedCount: number;
  fiveStarPercent: number;
  breakdown: Record<1 | 2 | 3 | 4 | 5, number>;
  featuredReview: CustomerReview | null;
  reviews: CustomerReview[];
}

export function computeProductReviewStats(
  allApprovedReviews: CustomerReview[],
  productId?: string | number | null
): ProductReviewStats {
  const targetId = String(productId ?? '').trim();
  const matching = targetId
    ? allApprovedReviews.filter((r) => r.status === 'approved' && r.productId === targetId)
    : allApprovedReviews.filter((r) => r.status === 'approved');

  const breakdown: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  let verifiedCount = 0;

  for (const r of matching) {
    const rounded = Math.min(5, Math.max(1, Math.round(r.rating))) as 1 | 2 | 3 | 4 | 5;
    breakdown[rounded] += 1;
    sum += r.rating;
    if (r.verifiedBooking) verifiedCount += 1;
  }

  const count = matching.length;
  const average = count > 0 ? Math.round((sum / count) * 10) / 10 : 0;
  const fiveStarPercent = count > 0 ? Math.round((breakdown[5] / count) * 100) : 0;

  const featuredReview =
    matching.find((r) => r.featured) ||
    matching.find((r) => r.verifiedBooking && r.rating >= 4.5 && r.comment.length >= 25) ||
    matching[0] ||
    null;

  return {
    count,
    average,
    verifiedCount,
    fiveStarPercent,
    breakdown,
    featuredReview,
    reviews: matching
  };
}

export function useApprovedReviews() {
  const [reviews, setReviews] = useState<CustomerReview[]>(() => cachedApprovedReviews || []);
  const [loading, setLoading] = useState<boolean>(() => !cachedApprovedReviews);

  const reload = useCallback(async (force = false) => {
    setLoading(true);
    try {
      const list = await fetchApprovedReviews(force);
      setReviews(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload(false);
    const onUpdated = () => {
      reload(true);
    };
    window.addEventListener(REVIEWS_EVENT, onUpdated);
    return () => window.removeEventListener(REVIEWS_EVENT, onUpdated);
  }, [reload]);

  return { reviews, loading, reload };
}
