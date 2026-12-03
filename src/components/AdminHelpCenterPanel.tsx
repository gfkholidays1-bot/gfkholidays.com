import React, { useEffect, useMemo, useState } from 'react';
import {
  LifeBuoy,
  Inbox,
  BookOpen,
  Search,
  RefreshCw,
  Send,
  Trash2,
  Plus,
  Pencil,
  Save,
  X,
  CheckCircle2,
  Clock,
  PhoneCall
} from 'lucide-react';
import {
  GlobalSettings,
  HelpArticle,
  HelpArticleCategory,
  HelpCenterConfig,
  SupportTicket,
  SupportTicketStatus
} from '../types';
import {
  DEFAULT_HELP_ARTICLES,
  HELP_ARTICLE_CATEGORIES,
  getMergedHelpCenterConfig
} from '../lib/siteConfig';
import { apiFetch } from '../lib/csrf';
import { db } from '../lib/firebase';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';

interface AdminHelpCenterPanelProps {
  settings: GlobalSettings;
  onUpdateSettings: (next: GlobalSettings) => void;
  showToast: (msg: string) => void;
}

export const AdminHelpCenterPanel: React.FC<AdminHelpCenterPanelProps> = ({
  settings,
  onUpdateSettings,
  showToast
}) => {
  const [subTab, setSubTab] = useState<'tickets' | 'faqs' | 'channels'>('tickets');

  // --- Support Ticket Inbox ---
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [ticketSearch, setTicketSearch] = useState('');
  const [ticketStatusFilter, setTicketStatusFilter] = useState<'ALL' | SupportTicketStatus>('ALL');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyStatus, setReplyStatus] = useState<SupportTicketStatus>('RESOLVED');
  const [sendEmailReply, setSendEmailReply] = useState(true);
  const [replyBusy, setReplyBusy] = useState(false);

  // --- Help Center FAQs ---
  const [articles, setArticles] = useState<HelpArticle[]>([]);
  const [loadingArticles, setLoadingArticles] = useState(true);
  const [editingArticle, setEditingArticle] = useState<HelpArticle | null>(null);
  const [savingArticle, setSavingArticle] = useState(false);

  // --- Support Channels Config ---
  const [channelDraft, setChannelDraft] = useState<HelpCenterConfig>(() =>
    getMergedHelpCenterConfig(settings)
  );

  const loadTickets = async () => {
    setLoadingTickets(true);
    try {
      const res = await apiFetch('/api/admin/support/tickets');
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && Array.isArray(data.tickets)) {
        setTickets(data.tickets);
      }
    } catch {
      // Keep current list on transient error
    } finally {
      setLoadingTickets(false);
    }
  };

  const loadArticles = async () => {
    setLoadingArticles(true);
    try {
      const res = await apiFetch('/api/cms/help_articles');
      const data = await res.json().catch(() => []);
      if (res.ok && Array.isArray(data) && data.length > 0) {
        setArticles(data as HelpArticle[]);
      } else {
        setArticles(DEFAULT_HELP_ARTICLES);
      }
    } catch {
      setArticles(DEFAULT_HELP_ARTICLES);
    } finally {
      setLoadingArticles(false);
    }
  };

  useEffect(() => {
    loadTickets();
    loadArticles();
  }, []);

  const filteredTickets = useMemo(() => {
    const q = ticketSearch.trim().toLowerCase();
    return tickets.filter((t) => {
      if (ticketStatusFilter !== 'ALL' && t.status !== ticketStatusFilter) return false;
      if (!q) return true;
      return (
        (t.ticketCode || '').toLowerCase().includes(q) ||
        (t.customerName || '').toLowerCase().includes(q) ||
        (t.customerEmail || '').toLowerCase().includes(q) ||
        (t.bookingRef || '').toLowerCase().includes(q) ||
        (t.subject || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, ticketSearch, ticketStatusFilter]);

  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  const handleOpenTicket = (t: SupportTicket) => {
    setSelectedTicketId(t.id);
    setReplyDraft(t.adminReply || '');
    setReplyStatus(t.status === 'OPEN' ? 'RESOLVED' : t.status);
    setSendEmailReply(true);
  };

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;
    setReplyBusy(true);
    try {
      const res = await apiFetch(`/api/admin/support/tickets/${encodeURIComponent(selectedTicket.id)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: replyStatus,
          adminReply: replyDraft.trim(),
          sendEmail: sendEmailReply
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Could not update support ticket.');
        return;
      }
      setTickets((prev) =>
        prev.map((item) => (item.id === selectedTicket.id ? (data.ticket as SupportTicket) : item))
      );
      showToast(
        sendEmailReply && replyDraft.trim()
          ? `Reply emailed to ${selectedTicket.customerEmail} & status updated to ${replyStatus}.`
          : `Ticket ${selectedTicket.ticketCode} updated to ${replyStatus}.`
      );
    } finally {
      setReplyBusy(false);
    }
  };

  const handleDeleteTicket = async (ticket: SupportTicket) => {
    const res = await apiFetch(`/api/admin/support/tickets/${encodeURIComponent(ticket.id)}`, {
      method: 'DELETE'
    });
    if (res.ok) {
      setTickets((prev) => prev.filter((t) => t.id !== ticket.id));
      if (selectedTicketId === ticket.id) setSelectedTicketId(null);
      showToast(`Deleted ticket ${ticket.ticketCode}.`);
    }
  };

  const persistArticlesToServerAndFirestore = async (nextList: HelpArticle[], deletedId?: string) => {
    await apiFetch('/api/cms/help_articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextList)
    }).catch(() => {});

    try {
      if (deletedId) {
        await deleteDoc(doc(db, 'help_articles', deletedId));
      } else {
        for (const art of nextList) {
          await setDoc(doc(db, 'help_articles', art.id), art, { merge: true });
        }
      }
    } catch {
      // Server store already persisted
    }
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingArticle) return;
    if (!editingArticle.question.trim() || !editingArticle.answer.trim()) {
      showToast('Both Question and Answer are required.');
      return;
    }
    setSavingArticle(true);
    try {
      const cleaned: HelpArticle = {
        ...editingArticle,
        id: editingArticle.id || `faq-${Date.now()}`,
        question: editingArticle.question.trim(),
        answer: editingArticle.answer.trim(),
        updatedAt: new Date().toISOString()
      };
      const exists = articles.some((a) => a.id === cleaned.id);
      const nextList = exists
        ? articles.map((a) => (a.id === cleaned.id ? cleaned : a))
        : [...articles, cleaned];
      setArticles(nextList);
      await persistArticlesToServerAndFirestore(nextList);
      setEditingArticle(null);
      showToast('FAQ article saved & published to Help Center!');
    } finally {
      setSavingArticle(false);
    }
  };

  const handleDeleteArticle = async (art: HelpArticle) => {
    const nextList = articles.filter((a) => a.id !== art.id);
    setArticles(nextList);
    await persistArticlesToServerAndFirestore(nextList, art.id);
    showToast('FAQ article deleted.');
  };

  const handleSaveChannels = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({
      ...settings,
      helpCenterConfig: { ...channelDraft }
    });
    showToast('Help Center channels, WhatsApp & hotline settings saved!');
  };

  const openCount = tickets.filter((t) => t.status === 'OPEN').length;

  return (
    <div className="space-y-6 font-sans text-zinc-900">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-zinc-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-zinc-950 tracking-tight flex items-center gap-2">
            <LifeBuoy className="w-5 h-5 text-emerald-700" />
            <span>Help Center &amp; Customer Support Desk</span>
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Reply to Booking-Reference support tickets via SMTP, manage Help Center FAQs, and update live support channels.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            loadTickets();
            loadArticles();
          }}
          className="px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-bold text-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Sync Desk</span>
        </button>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'tickets' as const, label: `Support Tickets (${openCount} Open)`, icon: Inbox },
          { id: 'faqs' as const, label: `FAQ Knowledge Base (${articles.length})`, icon: BookOpen },
          { id: 'channels' as const, label: 'Support Channels & Hours', icon: PhoneCall }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                active
                  ? 'bg-zinc-950 text-white'
                  : 'bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: SUPPORT TICKET INBOX */}
      {subTab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Ticket List */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-zinc-200 p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ticketSearch}
                onChange={(e) => setTicketSearch(e.target.value)}
                placeholder="Search Ticket #, Booking Ref, Email..."
                className="w-full pl-9 pr-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-medium text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['ALL', 'OPEN', 'IN_PROGRESS', 'RESOLVED'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setTicketStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    ticketStatusFilter === st
                      ? 'bg-zinc-950 text-white'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                  }`}
                >
                  {st.replace('_', ' ')}
                </button>
              ))}
            </div>

            {loadingTickets ? (
              <div className="py-10 text-center text-xs text-zinc-500">Loading support tickets...</div>
            ) : filteredTickets.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500">
                No support tickets match your current filter.
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 max-h-[540px] overflow-y-auto">
                {filteredTickets.map((t) => {
                  const active = selectedTicketId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleOpenTicket(t)}
                      className={`w-full text-left p-3 rounded-xl transition-colors cursor-pointer space-y-1 ${
                        active ? 'bg-emerald-50 border border-emerald-200' : 'hover:bg-zinc-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-extrabold text-zinc-950">
                          {t.ticketCode}
                        </span>
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                            t.status === 'RESOLVED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : t.status === 'IN_PROGRESS'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {t.status}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-zinc-900 truncate">{t.subject}</div>
                      <div className="text-[11px] text-zinc-500 truncate">
                        {t.customerName} · {t.customerEmail}
                      </div>
                      {t.bookingRef && (
                        <div className="text-[10px] font-mono font-bold text-emerald-700">
                          Ref: {t.bookingRef} {t.bookingFound ? '✓ Verified' : ''}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Ticket Detail & Reply */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-zinc-200 p-5">
            {!selectedTicket ? (
              <div className="py-16 text-center space-y-2 text-zinc-400">
                <Inbox className="w-9 h-9 mx-auto opacity-60" />
                <p className="text-xs font-bold text-zinc-500">
                  Select a support ticket from the left to read details and reply via SMTP.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-zinc-100">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                        {selectedTicket.ticketCode}
                      </span>
                      <span className="text-xs font-bold text-zinc-500">{selectedTicket.topic}</span>
                      {selectedTicket.bookingRef && (
                        <span className="font-mono text-xs font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                          Booking #{selectedTicket.bookingRef}
                          {selectedTicket.bookingFound ? ' · Matched' : ''}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-extrabold text-zinc-950 mt-1.5">
                      {selectedTicket.subject}
                    </h3>
                    <p className="text-xs text-zinc-600 mt-0.5">
                      From <strong>{selectedTicket.customerName}</strong> ({selectedTicket.customerEmail})
                      {selectedTicket.customerPhone ? ` · ${selectedTicket.customerPhone}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTicket(selectedTicket)}
                    className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    title="Delete Ticket"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="bg-zinc-50 border border-zinc-200 rounded-2xl p-4 text-xs text-zinc-800 leading-relaxed whitespace-pre-line">
                  {selectedTicket.message}
                </div>

                <form onSubmit={handleReplySubmit} className="space-y-3 pt-2 border-t border-zinc-100">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-zinc-600 mb-1">
                        Update Status
                      </label>
                      <select
                        value={replyStatus}
                        onChange={(e) => setReplyStatus(e.target.value as SupportTicketStatus)}
                        className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900 outline-none focus:bg-white focus:border-emerald-600"
                      >
                        <option value="OPEN">OPEN</option>
                        <option value="IN_PROGRESS">IN PROGRESS</option>
                        <option value="RESOLVED">RESOLVED</option>
                      </select>
                    </div>
                    <div className="flex items-end pb-2">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sendEmailReply}
                          onChange={(e) => setSendEmailReply(e.target.checked)}
                          className="w-4 h-4 accent-emerald-700 cursor-pointer"
                        />
                        <span>Email reply directly to customer via SMTP</span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-zinc-600 mb-1">
                      Official Operations Desk Reply
                    </label>
                    <textarea
                      rows={4}
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      placeholder="Write your clear, helpful response to the traveler..."
                      className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    {selectedTicket.repliedAt ? (
                      <span className="text-[11px] text-emerald-700 font-semibold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Last replied {new Date(selectedTicket.repliedAt).toLocaleString()}
                      </span>
                    ) : (
                      <span className="text-[11px] text-zinc-400 inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        Created {new Date(selectedTicket.createdAt).toLocaleString()}
                      </span>
                    )}
                    <button
                      type="submit"
                      disabled={replyBusy}
                      className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-400 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{replyBusy ? 'Sending...' : 'Save & Send Reply'}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: FAQ KNOWLEDGE BASE */}
      {subTab === 'faqs' && (
        <div className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-zinc-950">
                Help Center FAQ Articles
              </h3>
              <p className="text-xs text-zinc-500">
                Customers search and browse these live on /help.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setEditingArticle({
                  id: `faq-${Date.now()}`,
                  category: 'bookings',
                  question: '',
                  answer: '',
                  order: articles.length + 1,
                  published: true
                })
              }
              className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add FAQ Article</span>
            </button>
          </div>

          {loadingArticles ? (
            <div className="py-10 text-center text-xs text-zinc-500">Loading FAQ articles...</div>
          ) : (
            <div className="divide-y divide-zinc-100 border border-zinc-200 rounded-2xl overflow-hidden">
              {articles.map((art) => (
                <div
                  key={art.id}
                  className="p-4 flex flex-wrap items-start justify-between gap-3 bg-white hover:bg-zinc-50/70"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700">
                        {art.category}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                          art.published !== false
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {art.published !== false ? 'Published' : 'Draft'}
                      </span>
                    </div>
                    <h4 className="text-sm font-extrabold text-zinc-950">{art.question}</h4>
                    <p className="text-xs text-zinc-600 line-clamp-2">{art.answer}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingArticle({ ...art })}
                      className="p-2 rounded-xl border border-zinc-200 text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                      title="Edit FAQ"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteArticle(art)}
                      className="p-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Delete FAQ"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: SUPPORT CHANNELS & HOURS */}
      {subTab === 'channels' && (
        <form
          onSubmit={handleSaveChannels}
          className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-zinc-700 mb-1">
                Help Center Hero Headline
              </label>
              <input
                type="text"
                value={channelDraft.heroTitle}
                onChange={(e) => setChannelDraft((p) => ({ ...p, heroTitle: e.target.value }))}
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-zinc-700 mb-1">
                Help Center Subtitle
              </label>
              <textarea
                rows={2}
                value={channelDraft.heroSubtitle}
                onChange={(e) => setChannelDraft((p) => ({ ...p, heroSubtitle: e.target.value }))}
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">
                WhatsApp Number (international digits, no +)
              </label>
              <input
                type="text"
                value={channelDraft.whatsappNumber}
                onChange={(e) =>
                  setChannelDraft((p) => ({ ...p, whatsappNumber: e.target.value }))
                }
                placeholder="60189413812"
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-mono font-bold text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">
                Support Desk Email
              </label>
              <input
                type="email"
                value={channelDraft.supportEmail}
                onChange={(e) => setChannelDraft((p) => ({ ...p, supportEmail: e.target.value }))}
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">
                Malaysia Duty Hotline
              </label>
              <input
                type="text"
                value={channelDraft.phoneMalaysia}
                onChange={(e) => setChannelDraft((p) => ({ ...p, phoneMalaysia: e.target.value }))}
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">
                India Desk Hotline
              </label>
              <input
                type="text"
                value={channelDraft.phoneIndia}
                onChange={(e) => setChannelDraft((p) => ({ ...p, phoneIndia: e.target.value }))}
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">
                Support Hours Label
              </label>
              <input
                type="text"
                value={channelDraft.supportHours}
                onChange={(e) => setChannelDraft((p) => ({ ...p, supportHours: e.target.value }))}
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">
                Response SLA Promise
              </label>
              <input
                type="text"
                value={channelDraft.responseSlaText}
                onChange={(e) =>
                  setChannelDraft((p) => ({ ...p, responseSlaText: e.target.value }))
                }
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Save Support Channels</span>
            </button>
          </div>
        </form>
      )}

      {/* FAQ Add / Edit Modal */}
      {editingArticle && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingArticle(null)}
        >
          <form
            onSubmit={handleSaveArticle}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full p-5 border border-zinc-200 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-100">
              <h3 className="text-sm font-extrabold text-zinc-950">Edit Help Center FAQ</h3>
              <button
                type="button"
                onClick={() => setEditingArticle(null)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">Category</label>
                <select
                  value={editingArticle.category}
                  onChange={(e) =>
                    setEditingArticle((prev) =>
                      prev ? { ...prev, category: e.target.value as HelpArticleCategory } : prev
                    )
                  }
                  className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-bold text-zinc-900"
                >
                  {HELP_ARTICLE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingArticle.published !== false}
                    onChange={(e) =>
                      setEditingArticle((prev) =>
                        prev ? { ...prev, published: e.target.checked } : prev
                      )
                    }
                    className="w-4 h-4 accent-emerald-700"
                  />
                  <span>Published on Help Center</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">Question *</label>
              <input
                required
                type="text"
                value={editingArticle.question}
                onChange={(e) =>
                  setEditingArticle((prev) =>
                    prev ? { ...prev, question: e.target.value } : prev
                  )
                }
                placeholder="e.g. How do I download my e-voucher?"
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">Answer *</label>
              <textarea
                required
                rows={4}
                value={editingArticle.answer}
                onChange={(e) =>
                  setEditingArticle((prev) =>
                    prev ? { ...prev, answer: e.target.value } : prev
                  )
                }
                placeholder="Clear, helpful step-by-step answer..."
                className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-medium text-zinc-950 outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingArticle(null)}
                className="px-4 py-2 rounded-xl border border-zinc-200 text-xs font-bold text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingArticle}
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold cursor-pointer"
              >
                {savingArticle ? 'Saving...' : 'Save FAQ'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default AdminHelpCenterPanel;
