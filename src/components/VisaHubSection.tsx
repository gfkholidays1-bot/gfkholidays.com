import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  FileCheck2,
  Globe,
  Send,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-react';
import { GlobalSettings, VisaApplication, VisaPackage } from '../types';
import { useCurrencyRate } from '../lib/currency';
import { getServiceModuleState } from '../lib/serviceModules';
import { HOME_SECTIONS } from '../lib/homeSections';
import HeadingLivingCharacter from './HeadingLivingCharacter';

interface VisaHubSectionProps {
  visas: VisaPackage[];
  settings?: Partial<GlobalSettings> | null;
  variant?: 'section' | 'page';
  userEmail?: string;
  onNavigate: (path: string, params?: any) => void;
  onSubmitApplication: (
    payload: Omit<VisaApplication, 'id' | 'status' | 'createdAt'>
  ) => Promise<VisaApplication | null>;
}

const VISA_TYPE_LABELS: Record<VisaPackage['visaType'], string> = {
  mdac: 'Arrival Card (MDAC)',
  evisa: 'Official eVisa',
  sticker: 'Sticker Visa',
  transit: 'Transit Pass',
  outbound: 'Outbound Desk'
};

export default function VisaHubSection({
  visas,
  settings,
  variant = 'section',
  userEmail = '',
  onNavigate,
  onSubmitApplication
}: VisaHubSectionProps) {
  const { formatPrice } = useCurrencyRate();
  const visaModule = useMemo(() => getServiceModuleState(settings, 'visa'), [settings]);

  const publishedVisas = useMemo(
    () => (Array.isArray(visas) ? visas : []).filter((v) => v.publishStatus !== 'draft'),
    [visas]
  );

  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [selectedVisa, setSelectedVisa] = useState<VisaPackage | null>(null);
  const [customInquiryOpen, setCustomInquiryOpen] = useState(false);

  // Modal Form state
  const [applicantName, setApplicantName] = useState('');
  const [applicantEmail, setApplicantEmail] = useState(userEmail || '');
  const [applicantPhone, setApplicantPhone] = useState('');
  const [nationality, setNationality] = useState('India');
  const [destinationCountry, setDestinationCountry] = useState('Malaysia');
  const [travelDate, setTravelDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().split('T')[0];
  });
  const [applicantsCount, setApplicantsCount] = useState(1);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRecord, setSubmittedRecord] = useState<VisaApplication | null>(null);

  if (!visaModule.visible) {
    if (variant === 'page') {
      return (
        <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
          <h1 className="text-2xl font-extrabold text-[#0D1B3E]">
            Visa Services Temporarily Unavailable
          </h1>
          <p className="text-sm text-slate-600">
            Our visa coordination desk is updating seasonal country guidelines. Please explore holiday packages or contact our help center.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-6 py-3 rounded-full bg-[#0066FF] text-white text-sm font-bold cursor-pointer"
          >
            Return to Home
          </button>
        </div>
      );
    }
    return null;
  }

  const countries = useMemo(() => {
    const set = new Set<string>();
    publishedVisas.forEach((v) => {
      if (v.country) set.add(v.country);
    });
    return ['ALL', ...Array.from(set)];
  }, [publishedVisas]);

  const filteredVisas = useMemo(() => {
    const base =
      countryFilter === 'ALL'
        ? publishedVisas
        : publishedVisas.filter((v) => v.country === countryFilter);
    return variant === 'section' ? base.slice(0, 4) : base;
  }, [publishedVisas, countryFilter, variant]);

  const isDirectBookable = visaModule.bookable;

  const openModalForVisa = (visa: VisaPackage) => {
    setSelectedVisa(visa);
    setCustomInquiryOpen(false);
    setDestinationCountry(visa.country || 'Malaysia');
    setSubmittedRecord(null);
  };

  const openCustomInquiry = () => {
    setSelectedVisa(null);
    setCustomInquiryOpen(true);
    setDestinationCountry('Malaysia / Singapore');
    setSubmittedRecord(null);
  };

  const closeModal = () => {
    setSelectedVisa(null);
    setCustomInquiryOpen(false);
    setSubmittedRecord(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const mode: VisaApplication['mode'] =
        isDirectBookable && selectedVisa ? 'direct_apply' : 'inquiry';
      const count = Math.max(1, Number(applicantsCount) || 1);
      const totalFeeMyr = selectedVisa ? (Number(selectedVisa.feeMyr) || 0) * count : 0;
      const trimmedNotes = notes.trim();
      const result = await onSubmitApplication({
        visaId: selectedVisa?.id || 'visa-custom-inquiry',
        visaTitle:
          selectedVisa?.title ||
          `Custom Visa Assistance (${destinationCountry || 'International'})`,
        country: selectedVisa?.country || destinationCountry.trim() || 'Malaysia',
        mode,
        applicantName: applicantName.trim(),
        applicantEmail: applicantEmail.trim(),
        applicantPhone: applicantPhone.trim(),
        nationality: nationality.trim() || 'India',
        travelDate,
        applicantsCount: count,
        totalFeeMyr,
        ...(trimmedNotes ? { notes: trimmedNotes } : {})
      });
      if (result) {
        setSubmittedRecord(result);
        setNotes('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isModalOpen = Boolean(selectedVisa || customInquiryOpen);

  return (
    <section
      id={variant === 'section' ? HOME_SECTIONS.visa : 'visa-desk-page'}
      className={
        variant === 'page'
          ? 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12'
          : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16'
      }
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div className="space-y-1.5 min-w-0">
          <HeadingLivingCharacter
            sectionId="visa"
            title={
              variant === 'page'
                ? 'Visa Services & Arrival Desk'
                : 'Visa Services & Arrival Cards'
            }
            settings={settings}
            titleClassName="text-[24px] sm:text-[30px] font-extrabold text-[#0D1B3E] tracking-tight"
          />
          <p className="text-sm text-slate-600 max-w-2xl">
            {visaModule.config.subtitle ||
              'Malaysia MDAC arrival cards, 30-day eVisas, Singapore twin-country filing & outbound travel visa assistance.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={openCustomInquiry}
            className="px-4 py-2 rounded-full border border-slate-300 bg-white hover:border-[#0066FF] hover:text-[#0066FF] text-xs font-bold text-[#0D1B3E] transition-colors cursor-pointer whitespace-nowrap"
          >
            Custom Visa Inquiry
          </button>
          {variant === 'section' && (
            <button
              type="button"
              onClick={() => onNavigate('/visa')}
              className="inline-flex items-center gap-1 text-sm font-bold text-[#0066FF] hover:underline cursor-pointer whitespace-nowrap"
            >
              <span>All visa desks</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Inquiry-Only / Opening Soon Admin Notice when bookable === false */}
      {!isDirectBookable && (
        <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-950">
            <Sparkles className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              <strong>Visa Inquiry Desk Mode:</strong>{' '}
              {visaModule.config.comingSoonNote ||
                'Submit your travel dates and nationality below — our Kuala Lumpur visa coordinator will verify requirements and send an application checklist.'}
            </span>
          </div>
          <button
            type="button"
            onClick={openCustomInquiry}
            className="px-4 py-2 rounded-full bg-zinc-950 text-white text-xs font-bold hover:bg-zinc-800 cursor-pointer shrink-0 self-start sm:self-auto"
          >
            Start Inquiry
          </button>
        </div>
      )}

      {/* Country Filter Tabs on Full Page */}
      {variant === 'page' && countries.length > 2 && (
        <div className="flex flex-wrap items-center gap-2 mb-6">
          {countries.map((c) => {
            const active = countryFilter === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => setCountryFilter(c)}
                className={`px-4 py-2 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0066FF] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {c === 'ALL' ? 'All Countries' : c}
              </button>
            );
          })}
        </div>
      )}

      {/* Visa Packages Grid */}
      {filteredVisas.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center space-y-3">
          <p className="text-sm font-bold text-[#0D1B3E]">
            No published visa packages match that filter right now.
          </p>
          <button
            type="button"
            onClick={openCustomInquiry}
            className="px-5 py-2.5 rounded-full bg-[#0066FF] text-white text-xs font-bold cursor-pointer"
          >
            Request Custom Visa Assistance
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {filteredVisas.map((visa) => (
            <div
              key={visa.id}
              onClick={() => openModalForVisa(visa)}
              className="group rounded-[22px] border border-slate-200/90 bg-white hover:border-[#0066FF]/60 hover:shadow-lg transition-all p-5 flex flex-col justify-between gap-4 cursor-pointer"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#0066FF] uppercase tracking-wider">
                    <Globe className="w-3.5 h-3.5 shrink-0" />
                    <span>{visa.country}</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-bold whitespace-nowrap">
                    {VISA_TYPE_LABELS[visa.visaType] || 'Visa Service'}
                  </span>
                </div>

                <div>
                  <h3 className="text-base font-extrabold text-[#0D1B3E] leading-snug group-hover:text-[#0066FF] transition-colors">
                    {visa.title}
                  </h3>
                  {visa.subtitle && (
                    <p className="text-xs text-slate-600 mt-1.5 line-clamp-2">
                      {visa.subtitle}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 pt-1 text-[11.5px] text-slate-600">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="font-semibold text-slate-800">
                      {visa.processingDays}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#0066FF] shrink-0" />
                    <span>{visa.validityLabel}</span>
                  </div>
                </div>

                {Array.isArray(visa.requiredDocuments) && visa.requiredDocuments.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-1">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                      Key Documents
                    </div>
                    {visa.requiredDocuments.slice(0, 2).map((docItem, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-1.5 text-[11px] text-slate-600"
                      >
                        <FileCheck2 className="w-3 h-3 text-emerald-600 shrink-0 mt-0.5" />
                        <span className="line-clamp-1">{docItem}</span>
                      </div>
                    ))}
                    {visa.requiredDocuments.length > 2 && (
                      <div className="text-[11px] font-semibold text-[#0066FF]">
                        +{visa.requiredDocuments.length - 2} more in checklist
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <div className="tabular-nums">
                  <div className="text-[10.5px] text-slate-400 leading-none">
                    {isDirectBookable ? 'Service Fee' : 'Est. Fee'}
                  </div>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-base font-extrabold text-[#0D1B3E]">
                      {formatPrice(Number(visa.feeMyr) || 0)}
                    </span>
                    {visa.originalFeeMyr && visa.originalFeeMyr > visa.feeMyr && (
                      <span className="text-[11px] text-slate-400 line-through">
                        {formatPrice(visa.originalFeeMyr)}
                      </span>
                    )}
                  </div>
                </div>

                <span className="px-3.5 py-2 rounded-full bg-[#0066FF] group-hover:bg-[#0052CC] text-white text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors">
                  <span>{isDirectBookable ? 'Apply Now' : 'Inquire'}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Visa Application & Inquiry Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[105] bg-[#0D1B3E]/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeModal}
        >
          <div
            className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 sm:p-7 shadow-2xl border border-slate-200 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#0066FF]">
                  {isDirectBookable && selectedVisa
                    ? `${selectedVisa.country} · Direct Visa Filing`
                    : 'GFK Visa Coordination Desk'}
                </div>
                <h3 className="text-xl font-extrabold text-[#0D1B3E] mt-0.5">
                  {selectedVisa ? selectedVisa.title : 'Custom Visa Inquiry & Document Audit'}
                </h3>
                {selectedVisa && (
                  <p className="text-xs text-slate-500 mt-1">
                    Processing: <strong className="text-slate-700">{selectedVisa.processingDays}</strong> ·{' '}
                    Fee: <strong className="text-[#0D1B3E]">{formatPrice(selectedVisa.feeMyr)}</strong> / traveller
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedVisa && (
              <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-3">
                <p className="text-xs text-slate-700 leading-relaxed">
                  {selectedVisa.description}
                </p>
                {selectedVisa.requiredDocuments?.length > 0 && (
                  <div>
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-1.5">
                      Required Document Checklist
                    </div>
                    <ul className="space-y-1">
                      {selectedVisa.requiredDocuments.map((item, i) => (
                        <li key={i} className="flex items-start gap-2 text-xs text-slate-700">
                          <FileCheck2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {submittedRecord ? (
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-extrabold text-emerald-950">
                      {submittedRecord.mode === 'direct_apply'
                        ? 'Visa Application Received'
                        : 'Visa Inquiry Logged'}
                    </h4>
                    <p className="text-xs text-emerald-900 mt-1">
                      Reference ID: <strong className="font-mono">{submittedRecord.id}</strong>. Our visa specialist desk will reach out on{' '}
                      <strong>{submittedRecord.applicantEmail}</strong> and WhatsApp{' '}
                      <strong>{submittedRecord.applicantPhone}</strong> with passport upload instructions.
                    </p>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="px-5 py-2 rounded-full bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Full Name (as per Passport)
                    </label>
                    <input
                      required
                      value={applicantName}
                      onChange={(e) => setApplicantName(e.target.value)}
                      placeholder="Applicant Full Name"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Email Address
                    </label>
                    <input
                      required
                      type="email"
                      value={applicantEmail}
                      onChange={(e) => setApplicantEmail(e.target.value)}
                      placeholder="you@email.com"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      WhatsApp / Mobile Number
                    </label>
                    <input
                      required
                      value={applicantPhone}
                      onChange={(e) => setApplicantPhone(e.target.value)}
                      placeholder="+91 / +60 ..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Passport Nationality
                    </label>
                    <input
                      required
                      value={nationality}
                      onChange={(e) => setNationality(e.target.value)}
                      placeholder="e.g. India, Malaysia, UK"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Destination Country
                    </label>
                    <input
                      required
                      value={selectedVisa ? selectedVisa.country : destinationCountry}
                      readOnly={Boolean(selectedVisa)}
                      onChange={(e) => setDestinationCountry(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF] read-only:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Intended Travel Date
                    </label>
                    <input
                      required
                      type="date"
                      value={travelDate}
                      onChange={(e) => setTravelDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Applicants
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={applicantsCount}
                      onChange={(e) => setApplicantsCount(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold tabular-nums outline-none focus:border-[#0066FF]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Notes / Hotel / Entry Port Details
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional: passport expiry date, arrival airport (KLIA/SIN), or multiple-entry requirement..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:border-[#0066FF]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3.5 rounded-full bg-[#0066FF] hover:bg-[#0052CC] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'Submitting Request...'
                      : isDirectBookable && selectedVisa
                        ? `Submit Visa Application${
                            selectedVisa.feeMyr
                              ? ` (${formatPrice(selectedVisa.feeMyr * Math.max(1, applicantsCount))})`
                              : ''
                          }`
                        : 'Send Visa Inquiry to Desk'}
                  </span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
