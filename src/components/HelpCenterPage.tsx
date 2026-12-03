import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  ChevronDown,
  MessageCircle,
  Phone,
  Mail,
  Clock,
  CheckCircle2,
  ArrowLeft,
  LifeBuoy,
  Send,
  ShieldCheck
} from 'lucide-react';
import { GlobalSettings, HelpArticle, HelpArticleCategory } from '../types';
import {
  DEFAULT_HELP_ARTICLES,
  getMergedHelpCenterConfig,
  getSiteCopy,
  HELP_ARTICLE_CATEGORIES
} from '../lib/siteConfig';
import { useCustomerSession } from '../lib/customerSession';
import { apiFetch } from '../lib/csrf';
import GfkBrandLoader from './GfkBrandLoader';

interface HelpCenterPageProps {
  globalSettings: GlobalSettings;
  initialBookingRef?: string;
  onNavigate: (path: string, params?: any) => void;
  onBack?: () => void;
  showToast?: (msg: string) => void;
}

export default function HelpCenterPage({
  globalSettings,
  initialBookingRef = '',
  onNavigate,
  onBack,
  showToast
}: HelpCenterPageProps) {
  const customerSession = useCustomerSession();
  const siteCopy = useMemo(() => getSiteCopy(globalSettings), [globalSettings]);
  const helpCfg = useMemo(() => getMergedHelpCenterConfig(globalSettings), [globalSettings]);

  const [articles, setArticles] = useState<HelpArticle[]>(DEFAULT_HELP_ARTICLES);
  const [loadingArticles, setLoadingArticles] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | HelpArticleCategory>('ALL');
  const [openArticleId, setOpenArticleId] = useState<string | null>(DEFAULT_HELP_ARTICLES[0]?.id || null);

  // Support Ticket Form State
  const [customerName, setCustomerName] = useState(customerSession?.displayName || '');
  const [customerEmail, setCustomerEmail] = useState(customerSession?.email || '');
  const [customerPhone, setCustomerPhone] = useState('');
  const [bookingRef, setBookingRef] = useState(initialBookingRef);
  const [category, setCategory] = useState<string>('Bookings & Vouchers');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedTicket, setSubmittedTicket] = useState<{
    ticketCode: string;
    bookingMatched: boolean;
  } | null>(null);

  useEffect(() => {
    if (initialBookingRef) {
      setBookingRef(initialBookingRef.toUpperCase());
    }
  }, [initialBookingRef]);

  useEffect(() => {
    if (customerSession?.email && !customerEmail) {
      setCustomerEmail(customerSession.email);
    }
    if (customerSession?.displayName && !customerName) {
      setCustomerName(customerSession.displayName);
    }
  }, [customerSession]);

  useEffect(() => {
    let active = true;
    setLoadingArticles(true);
    fetch('/api/help/articles', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data?.ok && Array.isArray(data.articles) && data.articles.length > 0) {
          setArticles(data.articles);
          setOpenArticleId(data.articles[0]?.id || null);
        } else {
          setArticles(DEFAULT_HELP_ARTICLES);
        }
      })
      .catch(() => {
        if (active) setArticles(DEFAULT_HELP_ARTICLES);
      })
      .finally(() => {
        if (active) setLoadingArticles(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((art) => {
      if (selectedCategory !== 'ALL' && art.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        art.question.toLowerCase().includes(q) ||
        art.answer.toLowerCase().includes(q) ||
        art.category.toLowerCase().includes(q)
      );
    });
  }, [articles, searchQuery, selectedCategory]);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          customerEmail,
          customerPhone,
          bookingRef,
          category,
          subject,
          message
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setSubmitError(data?.error || 'Could not submit support request. Please check your inputs.');
        return;
      }
      setSubmittedTicket({
        ticketCode: data.ticket?.ticketCode || 'SUP-RECEIVED',
        bookingMatched: Boolean(data.ticket?.bookingMatched)
      });
      setSubject('');
      setMessage('');
      showToast?.(`Support ticket ${data.ticket?.ticketCode || ''} submitted!`);
    } catch {
      setSubmitError('Network error submitting request. Please try again or email us directly.');
    } finally {
      setSubmitting(false);
    }
  };

  const cleanWhatsappDigits = helpCfg.whatsappNumber.replace(/[^\d]/g, '');

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-20 w-full font-sans space-y-8">
      {/* Header */}
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => (onBack ? onBack() : onNavigate('/'))}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-950 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>

        <div className="rounded-3xl bg-[#0D1B3E] text-white p-6 sm:p-8 space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#60A5FA]">
            <LifeBuoy className="w-4 h-4" />
            <span>{siteCopy.helpCenterTitle}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
            {helpCfg.headline}
          </h1>
          <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">{helpCfg.subtitle}</p>

          {/* Instant Search Bar */}
          <div className="relative max-w-xl pt-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 mt-0.5" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search vouchers, refunds, KLIA pickup, tickets..."
              className="w-full pl-11 pr-4 py-3.5 min-h-[48px] rounded-2xl bg-white text-[#0D1B3E] text-sm font-medium placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-[#0066FF]"
            />
          </div>
        </div>
      </div>

      {/* Support Channels Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <a
          href={`https://wa.me/${cleanWhatsappDigits}?text=${encodeURIComponent(
            bookingRef
              ? `Hi GFK Holidays Support, I need assistance with Booking Ref ${bookingRef}.`
              : 'Hi GFK Holidays Support, I have a question about my Malaysia trip.'
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-2xl border border-slate-200 bg-white p-4 hover:border-emerald-500 transition-colors flex items-start gap-3"
        >
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <MessageCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900">WhatsApp Priority Desk</div>
            <div className="text-xs font-bold text-emerald-700 mt-0.5 tabular-nums">
              {helpCfg.whatsappNumber}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Fastest for active travelers</div>
          </div>
        </a>

        <a
          href={`mailto:${helpCfg.supportEmail}`}
          className="rounded-2xl border border-slate-200 bg-white p-4 hover:border-blue-500 transition-colors flex items-start gap-3"
        >
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900">Operations Email</div>
            <div className="text-xs font-bold text-blue-700 mt-0.5 break-all">
              {helpCfg.supportEmail}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Vouchers, invoices &amp; changes</div>
          </div>
        </a>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900">Desk Hours &amp; Hotline</div>
            <div className="text-[11px] font-semibold text-slate-700 mt-0.5 tabular-nums">
              {helpCfg.supportPhone}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{helpCfg.workingHours}</div>
          </div>
        </div>
      </div>

      {/* Main Grid: FAQs + Contact Support Ticket Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Categorized Searchable FAQs */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-slate-950 tracking-tight">
              Frequently Asked Questions
            </h2>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              {filteredArticles.length} answers
            </span>
          </div>

          {/* Category Filter Bar */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                selectedCategory === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
              }`}
            >
              All Topics
            </button>
            {HELP_ARTICLE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {loadingArticles ? (
            <GfkBrandLoader
              settings={globalSettings}
              variant="section"
              label="Loading Help Center guides..."
            />
          ) : filteredArticles.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center space-y-2">
              <p className="text-sm font-bold text-slate-900">No matching answers found</p>
              <p className="text-xs text-slate-500">
                Try another keyword or send a direct support request using the form on this page.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
              {filteredArticles.map((art) => {
                const isOpen = openArticleId === art.id;
                return (
                  <div key={art.id}>
                    <button
                      type="button"
                      onClick={() => setOpenArticleId(isOpen ? null : art.id)}
                      className="w-full px-5 py-4 min-h-[52px] text-left flex items-start justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold text-emerald-700 block">
                          {art.category}
                        </span>
                        <span className="text-sm font-bold text-slate-900 leading-snug block">
                          {art.question}
                        </span>
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-500 shrink-0 mt-1 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-5 text-sm text-slate-600 leading-relaxed whitespace-pre-line border-t border-slate-100 pt-3 bg-slate-50/40">
                        {art.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Contact Support Ticket Form (Booking Ref supported) */}
        <div className="lg:col-span-5">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold text-slate-950 tracking-tight">
                Contact Support Desk
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Need help with a reservation, change, or voucher? Attach your Booking Reference for priority handling.
              </p>
            </div>

            {helpCfg.emergencyNote && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-[11px] font-semibold text-amber-900">
                {helpCfg.emergencyNote}
              </div>
            )}

            {submittedTicket ? (
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 text-center space-y-3">
                <div className="w-11 h-11 rounded-full bg-white text-emerald-600 flex items-center justify-center mx-auto border border-emerald-200">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-slate-950">
                    Ticket {submittedTicket.ticketCode} Received
                  </div>
                  <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                    We sent a confirmation to <strong>{customerEmail}</strong>. Our Kuala Lumpur desk will reply directly to your inbox.
                  </p>
                  {submittedTicket.bookingMatched && (
                    <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Linked to Booking Ref {bookingRef}</span>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSubmittedTicket(null)}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer"
                >
                  Send another inquiry
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitTicket} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Booking Reference (optional)
                  </label>
                  <input
                    type="text"
                    value={bookingRef}
                    onChange={(e) => setBookingRef(e.target.value.toUpperCase())}
                    placeholder="e.g. GFK842910"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl font-mono uppercase focus:outline-none focus:border-emerald-600 focus:bg-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Full Name *</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Your name"
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Phone / WhatsApp
                    </label>
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+60 / +91 ..."
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Email Address *</label>
                  <input
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="traveler@example.com"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Topic</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900 focus:outline-none focus:border-emerald-600 focus:bg-white"
                  >
                    {HELP_ARTICLE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Subject *</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={160}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Change pickup time or resend voucher"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    How can we help? *
                  </label>
                  <textarea
                    rows={4}
                    required
                    minLength={10}
                    maxLength={3000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share details of your trip, travel date, or question..."
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-600 focus:bg-white"
                  />
                </div>

                {submitError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                    {submitError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[46px] rounded-xl bg-slate-950 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{submitting ? 'Sending to Desk...' : 'Submit Support Request'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
