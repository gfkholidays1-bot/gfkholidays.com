import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Edit,
  FileCheck2,
  Globe,
  Plus,
  Search,
  Stamp,
  Trash2,
  X
} from 'lucide-react';
import { VisaApplication, VisaApplicationStatus, VisaPackage } from '../types';
import { useCurrencyRate } from '../lib/currency';

interface AdminVisaDeskPanelProps {
  visas: VisaPackage[];
  setVisas: (next: VisaPackage[]) => void;
  visaApplications: VisaApplication[];
  setVisaApplications: (next: VisaApplication[]) => void;
  showToast: (msg: string) => void;
  onOpenServiceSwitches?: () => void;
}

const VISA_STATUS_OPTIONS: VisaApplicationStatus[] = [
  'NEW',
  'DOCS_REVIEW',
  'SUBMITTED',
  'APPROVED',
  'CLOSED'
];

const EMPTY_VISA_DRAFT: Omit<VisaPackage, 'id'> = {
  title: '',
  country: 'Malaysia',
  visaType: 'evisa',
  processingDays: '2–4 Working Days',
  validityLabel: '30 Days Single Entry',
  feeMyr: 180,
  originalFeeMyr: 220,
  subtitle: '',
  description: '',
  requiredDocuments: [
    'Valid passport bio page scan (6+ months validity)',
    'Recent white-background digital photo',
    'Confirmed return flight & hotel itinerary'
  ],
  inclusions: [
    'Pre-submission document audit',
    'Application filing & tracking',
    'Digital PDF delivery on WhatsApp & Email'
  ],
  instantAssist: false,
  featured: true,
  publishStatus: 'published'
};

export default function AdminVisaDeskPanel({
  visas,
  setVisas,
  visaApplications,
  setVisaApplications,
  showToast,
  onOpenServiceSwitches
}: AdminVisaDeskPanelProps) {
  const { formatPrice } = useCurrencyRate();
  const [viewMode, setViewMode] = useState<'applications' | 'catalog'>('applications');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Modal for Create / Edit Visa Package
  const [editingVisaId, setEditingVisaId] = useState<string | null>(null);
  const [isVisaModalOpen, setIsVisaModalOpen] = useState(false);
  const [visaDraft, setVisaDraft] = useState<Omit<VisaPackage, 'id'>>(EMPTY_VISA_DRAFT);
  const [docsText, setDocsText] = useState('');
  const [inclusionsText, setInclusionsText] = useState('');

  const filteredApplications = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...(visaApplications || [])]
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .filter((app) => {
        if (statusFilter !== 'ALL' && app.status !== statusFilter) return false;
        if (!q) return true;
        return (
          app.id.toLowerCase().includes(q) ||
          app.applicantName.toLowerCase().includes(q) ||
          app.applicantEmail.toLowerCase().includes(q) ||
          app.visaTitle.toLowerCase().includes(q) ||
          app.country.toLowerCase().includes(q)
        );
      });
  }, [visaApplications, statusFilter, searchTerm]);

  const openNewVisaModal = () => {
    setEditingVisaId(null);
    setVisaDraft({ ...EMPTY_VISA_DRAFT });
    setDocsText(EMPTY_VISA_DRAFT.requiredDocuments.join('\n'));
    setInclusionsText(EMPTY_VISA_DRAFT.inclusions.join('\n'));
    setIsVisaModalOpen(true);
  };

  const openEditVisaModal = (v: VisaPackage) => {
    setEditingVisaId(v.id);
    setVisaDraft({
      title: v.title,
      country: v.country,
      visaType: v.visaType,
      processingDays: v.processingDays,
      validityLabel: v.validityLabel,
      feeMyr: v.feeMyr,
      originalFeeMyr: v.originalFeeMyr,
      subtitle: v.subtitle || '',
      description: v.description || '',
      requiredDocuments: v.requiredDocuments || [],
      inclusions: v.inclusions || [],
      instantAssist: Boolean(v.instantAssist),
      featured: Boolean(v.featured),
      publishStatus: v.publishStatus || 'published'
    });
    setDocsText((v.requiredDocuments || []).join('\n'));
    setInclusionsText((v.inclusions || []).join('\n'));
    setIsVisaModalOpen(true);
  };

  const handleSaveVisaPackage = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedDocs = docsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanedInclusions = inclusionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    if (editingVisaId) {
      setVisas(
        visas.map((item) =>
          item.id === editingVisaId
            ? {
                ...item,
                ...visaDraft,
                requiredDocuments: cleanedDocs,
                inclusions: cleanedInclusions
              }
            : item
        )
      );
      showToast(`Updated Visa package "${visaDraft.title}".`);
    } else {
      const nextItem: VisaPackage = {
        ...visaDraft,
        id: `visa-${Date.now()}`,
        requiredDocuments: cleanedDocs,
        inclusions: cleanedInclusions
      };
      setVisas([nextItem, ...visas]);
      showToast(`Added Visa service "${visaDraft.title}".`);
    }
    setIsVisaModalOpen(false);
  };

  const handleToggleVisaPublish = (v: VisaPackage) => {
    const nextStatus = v.publishStatus === 'draft' ? 'published' : 'draft';
    setVisas(visas.map((item) => (item.id === v.id ? { ...item, publishStatus: nextStatus } : item)));
    showToast(`${v.title} marked ${nextStatus}.`);
  };

  const handleDeleteVisa = (id: string) => {
    setVisas(visas.filter((item) => item.id !== id));
    showToast('Visa package deleted.');
  };

  const handleUpdateApplicationStatus = (id: string, status: VisaApplicationStatus) => {
    setVisaApplications(
      visaApplications.map((app) => (app.id === id ? { ...app, status } : app))
    );
    showToast(`Application ${id} updated to ${status}.`);
  };

  const handleUpdateApplicationNote = (id: string, adminNotes: string) => {
    setVisaApplications(
      visaApplications.map((app) => (app.id === id ? { ...app, adminNotes } : app))
    );
  };

  const newAppsCount = (visaApplications || []).filter((a) => a.status === 'NEW').length;

  return (
    <div className="space-y-6 font-sans text-zinc-900">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-zinc-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center shrink-0">
            <Stamp className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-zinc-950 tracking-tight">
              Visa Services Desk &amp; Applications
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Manage MDAC arrival cards, eVisa packages, document checklists, and incoming guest applications/inquiries.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenServiceSwitches && (
            <button
              type="button"
              onClick={onOpenServiceSwitches}
              className="px-4 py-2 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-bold text-zinc-800 cursor-pointer"
            >
              Toggle Direct Apply / Inquiry Mode
            </button>
          )}
          <button
            type="button"
            onClick={openNewVisaModal}
            className="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Visa Service</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setViewMode('applications')}
          className={`px-4 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer ${
            viewMode === 'applications'
              ? 'bg-zinc-950 text-white'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          <span>Applications &amp; Inquiries ({visaApplications.length})</span>
          {newAppsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-zinc-950 text-[10px]">
              {newAppsCount} NEW
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setViewMode('catalog')}
          className={`px-4 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer ${
            viewMode === 'catalog'
              ? 'bg-zinc-950 text-white'
              : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          <span>Visa Packages Catalog ({visas.length})</span>
        </button>
      </div>

      {/* VIEW 1: GUEST APPLICATIONS & INQUIRIES */}
      {viewMode === 'applications' && (
        <div className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search applicant name, email, visa title or ID..."
                className="w-full pl-10 pr-4 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-xs font-medium outline-none focus:bg-white focus:border-teal-600"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {['ALL', ...VISA_STATUS_OPTIONS].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                    statusFilter === st
                      ? 'bg-teal-700 text-white'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {filteredApplications.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-2xl">
              No visa applications or inquiries found yet. Guest submissions from `/visa` or the homepage Visa section appear here live.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredApplications.map((app) => (
                <div
                  key={app.id}
                  className="rounded-2xl border border-zinc-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-teal-500/50 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-zinc-950">
                        {app.id}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                          app.mode === 'direct_apply'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {app.mode === 'direct_apply' ? 'Direct Apply' : 'Inquiry'}
                      </span>
                      <span className="text-[11px] text-zinc-500">{app.createdAt}</span>
                    </div>
                    <h4 className="text-sm font-extrabold text-zinc-950">{app.visaTitle}</h4>
                    <div className="text-xs text-zinc-600 flex flex-wrap gap-x-4 gap-y-1">
                      <span>
                        <strong>Applicant:</strong> {app.applicantName} ({app.nationality})
                      </span>
                      <span>
                        <strong>Contact:</strong> {app.applicantEmail} · {app.applicantPhone}
                      </span>
                      <span>
                        <strong>Destination:</strong> {app.country} ·{' '}
                        <strong>Date:</strong> {app.travelDate} ({app.applicantsCount} pax)
                      </span>
                    </div>
                    {app.notes && (
                      <p className="text-xs text-zinc-500 bg-zinc-50 px-3 py-1.5 rounded-lg">
                        Guest Note: {app.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                    <input
                      type="text"
                      value={app.adminNotes || ''}
                      onChange={(e) => handleUpdateApplicationNote(app.id, e.target.value)}
                      placeholder="Internal coordinator note..."
                      className="px-3 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs outline-none focus:bg-white focus:border-teal-600 min-w-[190px]"
                    />
                    <select
                      value={app.status}
                      onChange={(e) =>
                        handleUpdateApplicationStatus(
                          app.id,
                          e.target.value as VisaApplicationStatus
                        )
                      }
                      className="px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs font-extrabold text-zinc-900 cursor-pointer outline-none focus:border-teal-600"
                    >
                      {VISA_STATUS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: VISA PACKAGES CATALOG */}
      {viewMode === 'catalog' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visas.map((v) => {
            const isDraft = v.publishStatus === 'draft';
            return (
              <div
                key={v.id}
                className={`bg-white rounded-2xl border p-5 flex flex-col justify-between gap-4 ${
                  isDraft ? 'border-amber-200 opacity-75' : 'border-zinc-200'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-teal-800">
                      <Globe className="w-3.5 h-3.5" />
                      <span>{v.country}</span>
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                        isDraft
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {isDraft ? 'Draft (Hidden)' : 'Published'}
                    </span>
                  </div>

                  <h3 className="text-base font-extrabold text-zinc-950">{v.title}</h3>
                  <p className="text-xs text-zinc-600 line-clamp-2">{v.subtitle || v.description}</p>

                  <div className="flex flex-wrap gap-3 text-xs text-zinc-600 pt-1">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-teal-700" />
                      {v.processingDays}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FileCheck2 className="w-3.5 h-3.5 text-blue-600" />
                      {(v.requiredDocuments || []).length} docs listed
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-zinc-100 flex items-center justify-between gap-2">
                  <div className="font-extrabold text-base text-zinc-950 tabular-nums">
                    RM {v.feeMyr}{' '}
                    <span className="text-xs font-normal text-zinc-500">
                      ({formatPrice(v.feeMyr)})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleVisaPublish(v)}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-bold hover:bg-zinc-50 cursor-pointer"
                    >
                      {isDraft ? 'Publish' : 'Set Draft'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditVisaModal(v)}
                      className="p-2 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-zinc-700 cursor-pointer"
                      title="Edit Visa Service"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteVisa(v.id)}
                      className="p-2 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                      title="Delete Visa Service"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT VISA PACKAGE MODAL */}
      {isVisaModalOpen && (
        <div
          className="fixed inset-0 z-[110] bg-zinc-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsVisaModalOpen(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-zinc-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-zinc-950">
                {editingVisaId ? 'Edit Visa Service' : 'Create Visa Service Package'}
              </h3>
              <button
                type="button"
                onClick={() => setIsVisaModalOpen(false)}
                className="p-2 rounded-full bg-zinc-100 hover:bg-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveVisaPackage} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Service Title</label>
                  <input
                    required
                    value={visaDraft.title}
                    onChange={(e) => setVisaDraft((p) => ({ ...p, title: e.target.value }))}
                    placeholder="e.g. Malaysia 30-Day Tourist eVisa"
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Country / Scope</label>
                  <input
                    required
                    value={visaDraft.country}
                    onChange={(e) => setVisaDraft((p) => ({ ...p, country: e.target.value }))}
                    placeholder="Malaysia, Singapore, International"
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Visa Type</label>
                  <select
                    value={visaDraft.visaType}
                    onChange={(e) =>
                      setVisaDraft((p) => ({ ...p, visaType: e.target.value as VisaPackage['visaType'] }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm bg-white"
                  >
                    <option value="mdac">Arrival Card (MDAC)</option>
                    <option value="evisa">Official eVisa</option>
                    <option value="sticker">Sticker / Embassy Visa</option>
                    <option value="transit">Transit Visa</option>
                    <option value="outbound">Outbound Consultation</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Processing Time</label>
                  <input
                    required
                    value={visaDraft.processingDays}
                    onChange={(e) => setVisaDraft((p) => ({ ...p, processingDays: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Validity</label>
                  <input
                    required
                    value={visaDraft.validityLabel}
                    onChange={(e) => setVisaDraft((p) => ({ ...p, validityLabel: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Fee (MYR)</label>
                  <input
                    required
                    type="number"
                    min={0}
                    value={visaDraft.feeMyr}
                    onChange={(e) =>
                      setVisaDraft((p) => ({ ...p, feeMyr: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Strikethrough MYR</label>
                  <input
                    type="number"
                    min={0}
                    value={visaDraft.originalFeeMyr || 0}
                    onChange={(e) =>
                      setVisaDraft((p) => ({
                        ...p,
                        originalFeeMyr: Math.max(0, Number(e.target.value) || 0)
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Status</label>
                  <select
                    value={visaDraft.publishStatus || 'published'}
                    onChange={(e) =>
                      setVisaDraft((p) => ({
                        ...p,
                        publishStatus: e.target.value as 'published' | 'draft'
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm bg-white"
                  >
                    <option value="published">Published (Live)</option>
                    <option value="draft">Draft (Hidden)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">Short Subtitle</label>
                <input
                  value={visaDraft.subtitle || ''}
                  onChange={(e) => setVisaDraft((p) => ({ ...p, subtitle: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">Full Description</label>
                <textarea
                  rows={2}
                  value={visaDraft.description}
                  onChange={(e) => setVisaDraft((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">
                    Required Documents (1 per line)
                  </label>
                  <textarea
                    rows={4}
                    value={docsText}
                    onChange={(e) => setDocsText(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">
                    Inclusions (1 per line)
                  </label>
                  <textarea
                    rows={4}
                    value={inclusionsText}
                    onChange={(e) => setInclusionsText(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsVisaModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-zinc-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save Visa Service</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
