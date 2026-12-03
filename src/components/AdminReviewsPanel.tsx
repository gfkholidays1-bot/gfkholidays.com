import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Star,
  Search,
  Plus,
  Trash2,
  MessageSquareReply,
  Award,
  RefreshCw,
  Clock,
  Filter,
  Pencil,
  X,
  Check
} from 'lucide-react';
import { CustomerReview, ReviewProductType, ReviewStatus } from '../types';
import {
  adminDeleteReview,
  adminSaveReview,
  fetchAllReviewsForAdmin
} from '../lib/reviews';

interface AdminReviewsPanelProps {
  packages: any[];
  tickets: any[];
  hotels: any[];
  transport: any[];
  bookings: any[];
  adminEmail?: string;
  showToast: (msg: string) => void;
  onPendingCountChange?: (count: number) => void;
}

interface CatalogOption {
  id: string;
  title: string;
  type: ReviewProductType;
}

export const AdminReviewsPanel: React.FC<AdminReviewsPanelProps> = ({
  packages,
  tickets,
  hotels,
  transport,
  bookings,
  adminEmail,
  showToast,
  onPendingCountChange
}) => {
  const [reviews, setReviews] = useState<CustomerReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ReviewStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ReviewProductType>('all');
  const [ratingFilter, setRatingFilter] = useState<string>('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  // Inline reply editor
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');

  // Add / Edit Review Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReview, setEditingReview] = useState<CustomerReview | null>(null);
  const [formProductId, setFormProductId] = useState('');
  const [formProductType, setFormProductType] = useState<ReviewProductType>('package');
  const [formUserName, setFormUserName] = useState('');
  const [formCountry, setFormCountry] = useState('');
  const [formRating, setFormRating] = useState<number>(5);
  const [formDate, setFormDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [formTitle, setFormTitle] = useState('');
  const [formComment, setFormComment] = useState('');
  const [formBookingRef, setFormBookingRef] = useState('');
  const [formVerified, setFormVerified] = useState(true);
  const [formFeatured, setFormFeatured] = useState(false);
  const [formStatus, setFormStatus] = useState<ReviewStatus>('approved');
  const [formAdminReply, setFormAdminReply] = useState('');
  const [savingForm, setSavingForm] = useState(false);

  const catalogOptions = useMemo<CatalogOption[]>(() => {
    const out: CatalogOption[] = [];
    (packages || []).forEach((p) => {
      if (p?.id) out.push({ id: String(p.id), title: p.title || p.name || String(p.id), type: 'package' });
    });
    (tickets || []).forEach((t) => {
      if (t?.id) out.push({ id: String(t.id), title: t.name || t.title || String(t.id), type: 'ticket' });
    });
    (hotels || []).forEach((h) => {
      if (h?.id) out.push({ id: String(h.id), title: h.name || h.title || String(h.id), type: 'hotel' });
    });
    (transport || []).forEach((tr) => {
      if (tr?.id) {
        const label = tr.route || `${tr.from || ''} → ${tr.to || ''}`.trim() || String(tr.id);
        out.push({ id: String(tr.id), title: label, type: 'transport' });
      }
    });
    out.push({ id: 'general', title: 'General GFK Holidays Storefront Review', type: 'general' });
    return out;
  }, [packages, tickets, hotels, transport]);

  const catalogMap = useMemo(() => {
    const map = new Map<string, CatalogOption>();
    catalogOptions.forEach((opt) => map.set(opt.id, opt));
    return map;
  }, [catalogOptions]);

  const bookingIndex = useMemo(() => {
    const map = new Map<string, any>();
    (bookings || []).forEach((b) => {
      if (b?.id) map.set(String(b.id).trim().toUpperCase(), b);
    });
    return map;
  }, [bookings]);

  const loadReviews = async () => {
    setLoading(true);
    try {
      const list = await fetchAllReviewsForAdmin();
      setReviews(list);
      onPendingCountChange?.(list.filter((r) => r.status === 'pending').length);
    } catch (_err) {
      showToast('Failed to load customer reviews from database.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReviews();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    onPendingCountChange?.(reviews.filter((r) => r.status === 'pending').length);
  }, [reviews, onPendingCountChange]);

  const stats = useMemo(() => {
    const pending = reviews.filter((r) => r.status === 'pending').length;
    const approved = reviews.filter((r) => r.status === 'approved').length;
    const rejected = reviews.filter((r) => r.status === 'rejected').length;
    const verified = reviews.filter((r) => r.status === 'approved' && r.verifiedBooking).length;
    const approvedList = reviews.filter((r) => r.status === 'approved');
    const avg =
      approvedList.length > 0
        ? Math.round(
            (approvedList.reduce((acc, r) => acc + Number(r.rating || 0), 0) / approvedList.length) *
              10
          ) / 10
        : 0;
    return { total: reviews.length, pending, approved, rejected, verified, avg };
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reviews.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (typeFilter !== 'all' && (r.productType || 'general') !== typeFilter) return false;
      if (ratingFilter !== 'all' && Math.round(r.rating) !== Number(ratingFilter)) return false;
      if (verifiedOnly && !r.verifiedBooking) return false;
      if (q) {
        const linked = catalogMap.get(r.productId)?.title || r.productTitle || '';
        const haystack = `${r.userName} ${r.country || ''} ${r.comment} ${r.title || ''} ${
          r.bookingRef || ''
        } ${linked} ${r.productId}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [reviews, statusFilter, typeFilter, ratingFilter, verifiedOnly, searchQuery, catalogMap]);

  const mutateReview = async (updated: CustomerReview, successMsg: string) => {
    setBusyId(updated.id);
    try {
      const saved = await adminSaveReview({
        ...updated,
        moderatedBy: adminEmail || 'Admin',
        moderatedAt: new Date().toISOString()
      });
      setReviews((prev) => prev.map((r) => (r.id === saved.id ? saved : r)));
      showToast(successMsg);
    } catch (_err) {
      showToast('Could not save review update. Check Admin sign-in status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (rev: CustomerReview) => {
    setBusyId(rev.id);
    try {
      await adminDeleteReview(rev.id);
      setReviews((prev) => prev.filter((r) => r.id !== rev.id));
      showToast('Review permanently deleted from Firebase.');
    } catch (_err) {
      showToast('Could not delete review.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveReply = async (rev: CustomerReview) => {
    const trimmed = replyDraft.trim();
    await mutateReview(
      {
        ...rev,
        adminReply: trimmed || undefined,
        adminRepliedAt: trimmed ? new Date().toISOString() : undefined
      },
      trimmed ? 'Official GFK reply published.' : 'Official reply removed.'
    );
    setReplyingId(null);
    setReplyDraft('');
  };

  const openAddModal = () => {
    setEditingReview(null);
    const defaultOpt = catalogOptions[0];
    setFormProductId(defaultOpt?.id || 'general');
    setFormProductType(defaultOpt?.type || 'package');
    setFormUserName('');
    setFormCountry('');
    setFormRating(5);
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormTitle('');
    setFormComment('');
    setFormBookingRef('');
    setFormVerified(true);
    setFormFeatured(false);
    setFormStatus('approved');
    setFormAdminReply('');
    setModalOpen(true);
  };

  const openEditModal = (rev: CustomerReview) => {
    setEditingReview(rev);
    setFormProductId(rev.productId || 'general');
    setFormProductType(rev.productType || catalogMap.get(rev.productId)?.type || 'general');
    setFormUserName(rev.userName || '');
    setFormCountry(rev.country || '');
    setFormRating(rev.rating || 5);
    setFormDate(rev.date || new Date().toISOString().slice(0, 10));
    setFormTitle(rev.title || '');
    setFormComment(rev.comment || '');
    setFormBookingRef(rev.bookingRef || '');
    setFormVerified(Boolean(rev.verifiedBooking));
    setFormFeatured(Boolean(rev.featured));
    setFormStatus(rev.status || 'approved');
    setFormAdminReply(rev.adminReply || '');
    setModalOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formUserName.trim() || formComment.trim().length < 5) {
      showToast('Please enter traveler name and review comment.');
      return;
    }
    setSavingForm(true);
    try {
      const selectedOpt = catalogMap.get(formProductId);
      const nowIso = new Date().toISOString();
      const reviewObj: CustomerReview = {
        id: editingReview?.id || `rev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        productId: formProductId || 'general',
        productTitle: selectedOpt?.title || editingReview?.productTitle || 'GFK Holidays Experience',
        productType: selectedOpt?.type || formProductType || 'general',
        userName: formUserName.trim(),
        country: formCountry.trim() || undefined,
        rating: formRating,
        title: formTitle.trim() || undefined,
        comment: formComment.trim(),
        date: formDate || nowIso.slice(0, 10),
        createdAt: editingReview?.createdAt || nowIso,
        status: formStatus,
        verifiedBooking: formVerified,
        bookingRef: formBookingRef.trim().toUpperCase() || undefined,
        source: editingReview?.source || (formVerified ? 'verified_booking' : 'admin_import'),
        featured: formFeatured,
        adminReply: formAdminReply.trim() || undefined,
        adminRepliedAt: formAdminReply.trim() ? nowIso : undefined,
        moderatedBy: adminEmail || 'Admin',
        moderatedAt: nowIso
      };

      const saved = await adminSaveReview(reviewObj);
      setReviews((prev) => {
        const exists = prev.some((r) => r.id === saved.id);
        return exists ? prev.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...prev];
      });
      setModalOpen(false);
      showToast(editingReview ? 'Review updated in Firebase.' : 'Genuine review published.');
    } catch (_err) {
      showToast('Failed to save review. Please verify Admin permissions.');
    } finally {
      setSavingForm(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
            Verified Customer Reviews
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            All traveler submissions enter moderation first. Only approved reviews are visible on the public website.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadReviews}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Genuine Review
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('pending')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === 'pending'
              ? 'bg-amber-50 border-amber-300 ring-2 ring-amber-200/70'
              : 'bg-white border-slate-200 hover:border-amber-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-amber-700">
            <span>Pending Queue</span>
            <Clock className="w-4 h-4" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{stats.pending}</div>
          <p className="text-[11px] text-slate-500 mt-0.5">Awaiting approval</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('approved')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === 'approved'
              ? 'bg-emerald-50 border-emerald-300 ring-2 ring-emerald-200/70'
              : 'bg-white border-slate-200 hover:border-emerald-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
            <span>Approved Live</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{stats.approved}</div>
          <p className="text-[11px] text-slate-500 mt-0.5">Visible to guests</p>
        </button>

        <div className="p-4 rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between text-xs font-semibold text-blue-700">
            <span>Verified Bookings</span>
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{stats.verified}</div>
          <p className="text-[11px] text-slate-500 mt-0.5">Confirmed guests</p>
        </div>

        <div className="p-4 rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between text-xs font-semibold text-orange-600">
            <span>Live Avg Score</span>
            <Star className="w-4 h-4 fill-orange-500 text-orange-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
            {stats.avg > 0 ? `${stats.avg.toFixed(1)} / 5` : '—'}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">Across approved reviews</p>
        </div>

        <button
          type="button"
          onClick={() => setStatusFilter('rejected')}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            statusFilter === 'rejected'
              ? 'bg-rose-50 border-rose-300 ring-2 ring-rose-200/70'
              : 'bg-white border-slate-200 hover:border-rose-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-rose-700">
            <span>Rejected / Hidden</span>
            <XCircle className="w-4 h-4" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{stats.rejected}</div>
          <p className="text-[11px] text-slate-500 mt-0.5">Blocked from storefront</p>
        </button>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search reviewer name, country, service title, booking ref, or comment..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:bg-white"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-3 py-2.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
            >
              <option value="all">All Status ({stats.total})</option>
              <option value="pending">Pending ({stats.pending})</option>
              <option value="approved">Approved ({stats.approved})</option>
              <option value="rejected">Rejected ({stats.rejected})</option>
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as any)}
              className="px-3 py-2.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
            >
              <option value="all">All Services</option>
              <option value="package">Packages</option>
              <option value="ticket">Attraction Tickets</option>
              <option value="hotel">Hotels</option>
              <option value="transport">Transport</option>
              <option value="general">General Store</option>
            </select>

            <select
              value={ratingFilter}
              onChange={(e) => setRatingFilter(e.target.value)}
              className="px-3 py-2.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
            >
              <option value="all">Any Rating</option>
              <option value="5">5 Stars</option>
              <option value="4">4 Stars</option>
              <option value="3">3 Stars</option>
              <option value="2">2 Stars</option>
              <option value="1">1 Star</option>
            </select>

            <button
              type="button"
              onClick={() => setVerifiedOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                verifiedOnly
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Verified Only
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5" />
            Showing <strong className="text-slate-800">{filteredReviews.length}</strong> of {reviews.length} reviews
          </span>
          {(searchQuery || statusFilter !== 'all' || typeFilter !== 'all' || ratingFilter !== 'all' || verifiedOnly) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
                setTypeFilter('all');
                setRatingFilter('all');
                setVerifiedOnly(false);
              }}
              className="text-blue-600 hover:underline font-semibold cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Reviews List */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-sm text-slate-500">
          Loading customer reviews from Firebase...
        </div>
      ) : filteredReviews.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3">
          <Star className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="text-base font-bold text-slate-800">No matching reviews found</div>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Customer reviews submitted from product pages will arrive here in Pending status for your approval, or you can publish a genuine past guest review right away.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add First Genuine Review
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredReviews.map((rev) => {
            const linkedCatalog = catalogMap.get(rev.productId);
            const matchedBooking = rev.bookingRef
              ? bookingIndex.get(rev.bookingRef.trim().toUpperCase())
              : null;
            const isBusy = busyId === rev.id;

            return (
              <div
                key={rev.id}
                className={`bg-white border rounded-2xl p-5 transition-all ${
                  rev.status === 'pending'
                    ? 'border-amber-200 shadow-sm'
                    : rev.status === 'rejected'
                    ? 'border-rose-200/80 opacity-85'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  {/* Left Review Body */}
                  <div className="space-y-2.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Status indicator */}
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide ${
                          rev.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : rev.status === 'pending'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {rev.status === 'approved' && <CheckCircle2 className="w-3 h-3" />}
                        {rev.status === 'pending' && <Clock className="w-3 h-3" />}
                        {rev.status === 'rejected' && <XCircle className="w-3 h-3" />}
                        {rev.status}
                      </span>

                      {rev.verifiedBooking && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                          <ShieldCheck className="w-3 h-3" />
                          Verified Booking
                        </span>
                      )}

                      {rev.featured && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
                          <Award className="w-3 h-3" />
                          Featured Highlight
                        </span>
                      )}

                      {matchedBooking && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                          <Check className="w-3 h-3" />
                          Booking #{rev.bookingRef} Matched ({matchedBooking.client || 'Guest'})
                        </span>
                      )}

                      {rev.bookingRef && !matchedBooking && (
                        <span className="text-[11px] text-slate-500 font-mono">
                          Ref: {rev.bookingRef}
                        </span>
                      )}
                    </div>

                    {/* Traveler & Stars */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`w-4 h-4 ${
                              s <= Math.round(rev.rating)
                                ? 'fill-orange-500 text-orange-500'
                                : 'text-slate-200 fill-slate-200'
                            }`}
                          />
                        ))}
                        <span className="ml-1.5 text-sm font-bold text-slate-900 tabular-nums">
                          {rev.rating.toFixed(1)}
                        </span>
                      </div>
                      <span className="font-bold text-slate-900 text-sm">
                        {rev.userName}
                        {rev.country ? ` – ${rev.country}` : ''}
                      </span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="text-xs text-slate-500">{rev.date}</span>
                    </div>

                    {/* Linked Product */}
                    <div className="text-xs text-slate-500">
                      Service:{' '}
                      <span className="font-semibold text-slate-800">
                        {linkedCatalog?.title || rev.productTitle || rev.productId}
                      </span>{' '}
                      <span className="uppercase text-[10px] tracking-wider text-slate-400">
                        ({rev.productType || linkedCatalog?.type || 'general'})
                      </span>
                    </div>

                    {rev.title && (
                      <div className="text-sm font-bold text-slate-900">{rev.title}</div>
                    )}
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {rev.comment}
                    </p>

                    {/* Official Admin Reply */}
                    {rev.adminReply && replyingId !== rev.id && (
                      <div className="mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                        <div className="font-bold text-slate-900 mb-1">
                          Official Response from GFK Holidays
                        </div>
                        <p className="whitespace-pre-line">{rev.adminReply}</p>
                      </div>
                    )}

                    {/* Inline Reply Editor */}
                    {replyingId === rev.id && (
                      <div className="mt-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <label className="block text-xs font-bold text-slate-700">
                          Official GFK Holidays Reply (shown publicly under approved review)
                        </label>
                        <textarea
                          rows={3}
                          value={replyDraft}
                          onChange={(e) => setReplyDraft(e.target.value)}
                          placeholder="Thank you for traveling with GFK Holidays Malaysia..."
                          className="w-full p-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSaveReply(rev)}
                            className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                          >
                            Save Reply
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingId(null);
                              setReplyDraft('');
                            }}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right Moderation Controls */}
                  <div className="flex flex-wrap lg:flex-col items-stretch gap-2 lg:min-w-[185px] shrink-0">
                    {rev.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          mutateReview(
                            {
                              ...rev,
                              status: 'approved',
                              verifiedBooking: rev.verifiedBooking || Boolean(matchedBooking)
                            },
                            matchedBooking
                              ? 'Review approved & marked Verified Booking!'
                              : 'Review approved and published live.'
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {matchedBooking ? 'Approve & Verify' : 'Approve Live'}
                      </button>
                    )}

                    {rev.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          mutateReview(
                            { ...rev, status: 'rejected', featured: false },
                            'Review hidden from storefront.'
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100 transition-colors cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject / Hide
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        mutateReview(
                          { ...rev, verifiedBooking: !rev.verifiedBooking },
                          !rev.verifiedBooking
                            ? 'Marked as Verified Booking.'
                            : 'Removed Verified Booking badge.'
                        )
                      }
                      className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        rev.verifiedBooking
                          ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {rev.verifiedBooking ? 'Verified ✓' : 'Mark Verified'}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        mutateReview(
                          { ...rev, featured: !rev.featured },
                          !rev.featured
                            ? 'Pinned to "What travelers loved" highlight.'
                            : 'Unpinned from featured highlight.'
                        )
                      }
                      className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        rev.featured
                          ? 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Award className="w-3.5 h-3.5" />
                      {rev.featured ? 'Featured ★' : 'Feature Top'}
                    </button>

                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingId(rev.id);
                          setReplyDraft(rev.adminReply || '');
                        }}
                        title="Reply as GFK Holidays"
                        className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-xl bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                      >
                        <MessageSquareReply className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(rev)}
                        title="Edit review"
                        className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-xl bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDelete(rev)}
                        title="Delete permanently"
                        className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-xl bg-white text-rose-600 border border-rose-200 text-xs font-semibold hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Genuine Review Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[120] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-slate-100 px-6 py-4 flex items-center justify-between z-10">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {editingReview ? 'Edit Customer Review' : 'Add Genuine Traveler Review'}
                </h3>
                <p className="text-xs text-slate-500">
                  Link a real guest review (from bookings, WhatsApp, or email) directly to any service.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Service / Product *
                </label>
                <select
                  value={formProductId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setFormProductId(nextId);
                    const opt = catalogMap.get(nextId);
                    if (opt) setFormProductType(opt.type);
                  }}
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                >
                  <optgroup label="Holiday Packages">
                    {catalogOptions
                      .filter((o) => o.type === 'package')
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.title}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Attraction Tickets">
                    {catalogOptions
                      .filter((o) => o.type === 'ticket')
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.title}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Hotels">
                    {catalogOptions
                      .filter((o) => o.type === 'hotel')
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.title}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Transport & Transfers">
                    {catalogOptions
                      .filter((o) => o.type === 'transport')
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.title}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="General">
                    <option value="general">General GFK Holidays Storefront Review</option>
                  </optgroup>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Traveler Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={formUserName}
                    onChange={(e) => setFormUserName(e.target.value)}
                    placeholder="e.g. Priya Sharma"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Country / Origin
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={formCountry}
                    onChange={(e) => setFormCountry(e.target.value)}
                    placeholder="e.g. India, United Kingdom, Australia"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Star Rating *
                  </label>
                  <div className="flex items-center gap-1 py-1.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setFormRating(s)}
                        className="p-1 cursor-pointer"
                      >
                        <Star
                          className={`w-6 h-6 ${
                            s <= formRating
                              ? 'fill-orange-500 text-orange-500'
                              : 'text-slate-200 fill-slate-200'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Travel / Review Date
                  </label>
                  <input
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as ReviewStatus)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  >
                    <option value="approved">Approved (Live)</option>
                    <option value="pending">Pending</option>
                    <option value="rejected">Rejected (Hidden)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Headline (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="e.g. Seamless pickup & unforgettable views"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Booking Reference (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={formBookingRef}
                    onChange={(e) => setFormBookingRef(e.target.value)}
                    placeholder="e.g. GFK-1042"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl font-mono uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Review Comment *
                </label>
                <textarea
                  rows={4}
                  required
                  maxLength={2000}
                  value={formComment}
                  onChange={(e) => setFormComment(e.target.value)}
                  placeholder="Write the genuine traveler feedback..."
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Official GFK Holidays Reply (Optional)
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={formAdminReply}
                  onChange={(e) => setFormAdminReply(e.target.value)}
                  placeholder="Optional public response from your team..."
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formVerified}
                    onChange={(e) => setFormVerified(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Verified Booking badge
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formFeatured}
                    onChange={(e) => setFormFeatured(e.target.checked)}
                    className="rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                  />
                  Feature in "What travelers loved" highlight
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingForm
                    ? 'Saving...'
                    : editingReview
                    ? 'Update Review'
                    : 'Publish Genuine Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
