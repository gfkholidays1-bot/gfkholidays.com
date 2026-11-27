import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code,
  Eye,
  FileText,
  Mail,
  Monitor,
  RotateCcw,
  Send,
  Smartphone,
  Sparkles,
  Tag
} from 'lucide-react';
import {
  TransactionalEmailTemplateConfig,
  TransactionalEmailTemplateId
} from '../types';
import {
  DEFAULT_EMAIL_TEMPLATES,
  EMAIL_TEMPLATE_IDS,
  EMAIL_TEMPLATE_VARIABLES,
  SAMPLE_EMAIL_PREVIEW_VARS,
  buildVisualEmailHtml,
  convertImageSrcToPngDataUrl,
  renderTransactionalEmail,
  resolveActiveBrandLogo
} from '../lib/mailRouting';

interface EmailTemplateEditorProps {
  templates: Record<TransactionalEmailTemplateId, TransactionalEmailTemplateConfig>;
  onChangeTemplate: (
    id: TransactionalEmailTemplateId,
    patch: Partial<TransactionalEmailTemplateConfig>
  ) => void;
  onResetTemplate: (id: TransactionalEmailTemplateId) => void;
  onSaveTemplates: () => Promise<void>;
  onSendPreviewEmail: (
    subject: string,
    html: string,
    templateId: TransactionalEmailTemplateId
  ) => Promise<void>;
  onChangeDeskEmail?: (deskType: 'booking' | 'flights', nextEmail: string) => void;
  logoUrl?: string;
  companyName?: string;
  senderName?: string;
  senderEmail?: string;
  bookingEmail?: string;
  flightsEmail?: string;
  invoiceMessage?: string;
  focusedTemplateId?: TransactionalEmailTemplateId;
  saving?: boolean;
  sendingPreview?: boolean;
}

type EditableFieldKey =
  | 'subjectTemplate'
  | 'heading'
  | 'introText'
  | 'highlightBoxText'
  | 'footerText'
  | 'customHtml';

const FIELD_LABELS: Record<EditableFieldKey, string> = {
  subjectTemplate: 'Subject Line',
  heading: 'Email Heading',
  introText: 'Main Email Message',
  highlightBoxText: 'Optional Note',
  footerText: 'Footer Line',
  customHtml: 'HTML Source'
};

export default function EmailTemplateEditor({
  templates,
  onChangeTemplate,
  onResetTemplate,
  onSaveTemplates,
  onSendPreviewEmail,
  onChangeDeskEmail,
  logoUrl,
  companyName,
  senderName,
  senderEmail,
  bookingEmail,
  flightsEmail,
  invoiceMessage,
  focusedTemplateId,
  saving = false,
  sendingPreview = false
}: EmailTemplateEditorProps) {
  const [selectedId, setSelectedId] =
    useState<TransactionalEmailTemplateId>(focusedTemplateId || 'booking_confirmation');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [activeField, setActiveField] = useState<EditableFieldKey>('introText');
  const [pngLogoPreview, setPngLogoPreview] = useState<string>('');
  const fieldRefs = useRef<
    Partial<Record<EditableFieldKey, HTMLInputElement | HTMLTextAreaElement | null>>
  >({});

  useEffect(() => {
    if (focusedTemplateId) {
      setSelectedId(focusedTemplateId);
    }
  }, [focusedTemplateId]);

  const activeTemplate =
    templates[selectedId] || DEFAULT_EMAIL_TEMPLATES[selectedId];

  const unifiedBodyText = useMemo(() => {
    const intro = (activeTemplate.introText ?? '').trim();
    const extra = (activeTemplate.bodyText ?? '').trim();
    if (extra && !intro.includes(extra)) {
      return `${intro}\n\n${extra}`.trim();
    }
    return activeTemplate.introText ?? '';
  }, [activeTemplate.introText, activeTemplate.bodyText]);

  const resolvedLogoSrc = useMemo(() => {
    const candidate = resolveActiveBrandLogo(logoUrl);
    if (candidate.startsWith('http') || candidate.startsWith('data:')) {
      return candidate;
    }
    if (typeof window !== 'undefined') {
      return `${window.location.origin}${candidate.startsWith('/') ? '' : '/'}${candidate}`;
    }
    return candidate;
  }, [logoUrl]);

  useEffect(() => {
    let cancelled = false;
    convertImageSrcToPngDataUrl(resolvedLogoSrc).then((pngUrl) => {
      if (!cancelled && pngUrl) {
        setPngLogoPreview(pngUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedLogoSrc]);

  const effectiveLogoForEmail = pngLogoPreview || resolvedLogoSrc;

  const isFlightTemplate = selectedId === 'flight_inquiry';
  const currentDeskEmail = isFlightTemplate
    ? flightsEmail || 'flights@gfkholidays.com'
    : bookingEmail || 'booking@gfkholidays.com';

  const previewVars = useMemo(() => {
    const sample = SAMPLE_EMAIL_PREVIEW_VARS[selectedId];
    return {
      ...sample,
      companyName: companyName || sample.companyName,
      logo: effectiveLogoForEmail,
      billingEmail: bookingEmail || sample.billingEmail,
      assignedDeskEmail: currentDeskEmail,
      policyNote: invoiceMessage?.trim() || sample.policyNote
    };
  }, [
    selectedId,
    companyName,
    effectiveLogoForEmail,
    bookingEmail,
    currentDeskEmail,
    invoiceMessage
  ]);

  const compiledPreview = useMemo(() => {
    return renderTransactionalEmail(selectedId, previewVars, undefined, {
      ...activeTemplate,
      introText: unifiedBodyText,
      bodyText: ''
    });
  }, [selectedId, previewVars, activeTemplate, unifiedBodyText]);

  const handleInsertVariable = (token: string) => {
    const targetField: EditableFieldKey =
      activeTemplate.editorMode === 'html' ? 'customHtml' : activeField;
    const currentValue =
      targetField === 'introText'
        ? unifiedBodyText
        : String((activeTemplate as any)[targetField] ?? '');
    const el = fieldRefs.current[targetField];

    if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const updated = currentValue.slice(0, start) + token + currentValue.slice(end);
      if (targetField === 'introText') {
        onChangeTemplate(selectedId, { introText: updated, bodyText: '' });
      } else {
        onChangeTemplate(selectedId, {
          [targetField]: updated
        } as Partial<TransactionalEmailTemplateConfig>);
      }
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      });
      return;
    }

    const appended = currentValue ? `${currentValue} ${token}` : token;
    if (targetField === 'introText') {
      onChangeTemplate(selectedId, { introText: appended, bodyText: '' });
    } else {
      onChangeTemplate(selectedId, {
        [targetField]: appended
      } as Partial<TransactionalEmailTemplateConfig>);
    }
  };

  const handleSwitchMode = (mode: 'visual' | 'html') => {
    if (mode === 'html' && !(activeTemplate.customHtml || '').trim()) {
      onChangeTemplate(selectedId, {
        editorMode: 'html',
        customHtml: buildVisualEmailHtml({
          ...activeTemplate,
          introText: unifiedBodyText,
          bodyText: ''
        })
      });
      setActiveField('customHtml');
      return;
    }
    onChangeTemplate(selectedId, { editorMode: mode });
    setActiveField(mode === 'html' ? 'customHtml' : 'introText');
  };

  const handleSyncVisualToHtml = () => {
    const generatedHtml = buildVisualEmailHtml({
      ...activeTemplate,
      introText: unifiedBodyText,
      bodyText: ''
    });
    onChangeTemplate(selectedId, {
      editorMode: 'html',
      customHtml: generatedHtml
    });
    setActiveField('customHtml');
  };

  const registerRef =
    (key: EditableFieldKey) => (el: HTMLInputElement | HTMLTextAreaElement | null) => {
      fieldRefs.current[key] = el;
    };

  return (
    <div className="bg-white rounded-3xl border border-zinc-200 p-6 shadow-xs space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-zinc-100">
        <div>
          <h3 className="text-lg font-black text-zinc-950 flex items-center gap-2">
            <FileText className="w-5 h-5 text-zinc-900" />
            <span>Plain-Text Customer Email Templates</span>
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5">
            Clean, simple white-background corporate emails with your company logo, message body, operations desk email, and attached PDF invoice.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onResetTemplate(selectedId)}
            className="px-3 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset to Default</span>
          </button>
          <button
            type="button"
            disabled={sendingPreview}
            onClick={() =>
              onSendPreviewEmail(compiledPreview.subject, compiledPreview.html, selectedId)
            }
            className="px-3.5 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 border border-zinc-300 text-zinc-900 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sendingPreview ? 'Sending Test...' : 'Send Test Email'}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onSaveTemplates}
            className="px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Email Templates'}</span>
          </button>
        </div>
      </div>

      {/* Template Selector Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {EMAIL_TEMPLATE_IDS.map((id) => {
          const item = templates[id] || DEFAULT_EMAIL_TEMPLATES[id];
          const isSelected = id === selectedId;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSelectedId(id)}
              className={`text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                isSelected
                  ? 'bg-zinc-950 text-white border-zinc-950 shadow-sm'
                  : 'bg-zinc-50 hover:bg-zinc-100 text-zinc-900 border-zinc-200'
              }`}
            >
              <p className="font-black text-xs leading-snug">{item.name}</p>
              <p
                className={`text-[11px] mt-1 line-clamp-2 ${
                  isSelected ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {item.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Main Split Workspace: Left Simple Form / Right Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Pane: Simplified Editor */}
        <div className="xl:col-span-5 space-y-4">
          {/* 1. Direct Operations Desk Email Editor */}
          <div className="p-3.5 rounded-2xl bg-zinc-50 border border-zinc-200 space-y-1.5">
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-700 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-zinc-700" />
              <span>
                {isFlightTemplate
                  ? 'Flights Operations Desk Email'
                  : 'Operations & Booking Desk Email'}
              </span>
            </label>
            <input
              type="email"
              value={currentDeskEmail}
              onChange={(e) =>
                onChangeDeskEmail?.(isFlightTemplate ? 'flights' : 'booking', e.target.value)
              }
              className="w-full p-2.5 bg-white border border-zinc-200 rounded-xl font-bold text-zinc-900 text-xs outline-none focus:border-zinc-900"
              placeholder="booking@gfkholidays.com"
            />
            <p className="text-[11px] text-zinc-500">
              Used for <code className="font-mono font-bold text-zinc-700">{'{{assignedDeskEmail}}'}</code> and customer replies.
            </p>
          </div>

          {/* 2. Email Subject Line */}
          <div>
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-600 mb-1">
              Email Subject Line
            </label>
            <input
              ref={registerRef('subjectTemplate')}
              type="text"
              value={activeTemplate.subjectTemplate ?? ''}
              onFocus={() => setActiveField('subjectTemplate')}
              onChange={(e) =>
                onChangeTemplate(selectedId, { subjectTemplate: e.target.value })
              }
              className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 text-xs outline-none focus:border-zinc-900"
              placeholder="Booking #{{bookingId}} — {{title}}"
            />
          </div>

          {activeTemplate.editorMode === 'visual' ? (
            <div className="space-y-4">
              {/* 3. Email Heading */}
              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-600 mb-1">
                  Heading
                </label>
                <input
                  ref={registerRef('heading')}
                  type="text"
                  value={activeTemplate.heading ?? ''}
                  onFocus={() => setActiveField('heading')}
                  onChange={(e) =>
                    onChangeTemplate(selectedId, { heading: e.target.value })
                  }
                  className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 text-xs outline-none focus:border-zinc-900"
                  placeholder="Booking Confirmed"
                />
              </div>

              {/* 4. Unified Main Email Message Body */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-600">
                    Main Email Message (Body)
                  </label>
                  <span className="text-[10px] font-semibold text-zinc-400">
                    Plain text · supports multiple lines
                  </span>
                </div>
                <textarea
                  ref={registerRef('introText')}
                  rows={5}
                  value={unifiedBodyText}
                  onFocus={() => setActiveField('introText')}
                  onChange={(e) =>
                    onChangeTemplate(selectedId, {
                      introText: e.target.value,
                      bodyText: ''
                    })
                  }
                  className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl font-medium text-zinc-900 text-xs leading-relaxed outline-none focus:border-zinc-900 resize-y"
                  placeholder="Dear {{client}}, thank you for booking with {{companyName}}..."
                />
              </div>

              {/* 5. Optional Note & Footer */}
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-600 mb-1">
                    Additional Note (Optional)
                  </label>
                  <input
                    ref={registerRef('highlightBoxText')}
                    type="text"
                    value={activeTemplate.highlightBoxText ?? ''}
                    onFocus={() => setActiveField('highlightBoxText')}
                    onChange={(e) =>
                      onChangeTemplate(selectedId, {
                        highlightBoxText: e.target.value,
                        highlightBoxTitle: ''
                      })
                    }
                    className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-medium text-zinc-900 text-xs outline-none focus:border-zinc-900"
                    placeholder="{{policyNote}}"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-600 mb-1">
                    Footer Sign-Off
                  </label>
                  <input
                    ref={registerRef('footerText')}
                    type="text"
                    value={activeTemplate.footerText ?? ''}
                    onFocus={() => setActiveField('footerText')}
                    onChange={(e) =>
                      onChangeTemplate(selectedId, { footerText: e.target.value })
                    }
                    className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-medium text-zinc-900 text-xs outline-none focus:border-zinc-900"
                    placeholder="{{companyName}} · Operations Desk: {{assignedDeskEmail}}"
                  />
                </div>
              </div>

              {/* Checkboxes */}
              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeTemplate.showLogo !== false}
                    onChange={(e) =>
                      onChangeTemplate(selectedId, { showLogo: e.target.checked })
                    }
                    className="w-4 h-4 accent-zinc-900 rounded"
                  />
                  <span>Include Company Logo</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeTemplate.showSummaryCard !== false}
                    onChange={(e) =>
                      onChangeTemplate(selectedId, { showSummaryCard: e.target.checked })
                    }
                    className="w-4 h-4 accent-zinc-900 rounded"
                  />
                  <span>Include Booking Details Table</span>
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                  Custom HTML Source
                </label>
                <button
                  type="button"
                  onClick={handleSyncVisualToHtml}
                  className="text-[11px] font-bold text-zinc-700 hover:text-zinc-950 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Reset HTML from Plain Text</span>
                </button>
              </div>
              <textarea
                ref={registerRef('customHtml')}
                rows={16}
                value={activeTemplate.customHtml ?? ''}
                onFocus={() => setActiveField('customHtml')}
                onChange={(e) =>
                  onChangeTemplate(selectedId, { customHtml: e.target.value })
                }
                spellCheck={false}
                className="w-full p-3.5 bg-zinc-950 text-zinc-100 font-mono text-xs rounded-2xl border border-zinc-800 outline-none leading-relaxed resize-y"
              />
            </div>
          )}

          {/* Insert Merge Tag Chips + Optional HTML Toggle */}
          <div className="bg-zinc-50 border border-zinc-200 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-zinc-500 flex items-center gap-1">
                <Tag className="w-3 h-3 text-zinc-700" />
                <span>
                  Insert placeholder into{' '}
                  <strong className="text-zinc-900">{FIELD_LABELS[activeField]}</strong>:
                </span>
              </p>
              <button
                type="button"
                onClick={() =>
                  handleSwitchMode(activeTemplate.editorMode === 'html' ? 'visual' : 'html')
                }
                className="text-[11px] font-bold text-zinc-600 hover:text-zinc-950 inline-flex items-center gap-1 cursor-pointer"
              >
                <Code className="w-3 h-3" />
                <span>
                  {activeTemplate.editorMode === 'html' ? 'Simple Text Editor' : 'Advanced HTML'}
                </span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EMAIL_TEMPLATE_VARIABLES.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  title={v.description}
                  onClick={() => handleInsertVariable(v.token)}
                  className="px-2 py-1 rounded-lg bg-white border border-zinc-200 hover:border-zinc-900 text-[11px] font-mono font-bold text-zinc-800 cursor-pointer transition-colors"
                >
                  {v.token}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Pane: Real-time Live Email Preview */}
        <div className="xl:col-span-7 bg-zinc-100 border border-zinc-200 rounded-2xl overflow-hidden flex flex-col">
          {/* Email Client Header Chrome */}
          <div className="bg-white border-b border-zinc-200 px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-zinc-700" />
                <span className="text-xs font-black uppercase tracking-wider text-zinc-900">
                  Live Plain-Text Email Preview
                </span>
              </div>
              <div className="inline-flex bg-zinc-100 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    previewDevice === 'desktop'
                      ? 'bg-white text-zinc-950 shadow-2xs'
                      : 'text-zinc-500'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    previewDevice === 'mobile'
                      ? 'bg-white text-zinc-950 shadow-2xs'
                      : 'text-zinc-500'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Mobile</span>
                </button>
              </div>
            </div>

            <div className="text-[11px] bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 space-y-1">
              <div className="flex items-center gap-2 text-zinc-600">
                <span className="font-bold text-zinc-400 w-16 shrink-0">From:</span>
                <span className="font-semibold text-zinc-800 truncate">
                  {senderName || companyName || 'GFK Holidays Malaysia'} &lt;
                  {senderEmail || currentDeskEmail}&gt;
                </span>
              </div>
              <div className="flex items-center gap-2 text-zinc-600">
                <span className="font-bold text-zinc-400 w-16 shrink-0">Reply-To:</span>
                <span className="font-semibold text-zinc-800 truncate">{currentDeskEmail}</span>
              </div>
              <div className="flex items-center gap-2 text-zinc-600">
                <span className="font-bold text-zinc-400 w-16 shrink-0">Subject:</span>
                <span className="font-black text-zinc-950 truncate">
                  {compiledPreview.subject}
                </span>
              </div>
            </div>
          </div>

          {/* Preview Canvas */}
          <div className="p-4 flex justify-center overflow-x-auto bg-zinc-100">
            <div
              className={`transition-all duration-200 bg-white rounded-xl shadow-xs overflow-hidden border border-zinc-200 ${
                previewDevice === 'mobile' ? 'w-[375px]' : 'w-full'
              }`}
            >
              <iframe
                title={`Live Email Preview - ${activeTemplate.name}`}
                srcDoc={compiledPreview.html}
                sandbox="allow-same-origin"
                className="w-full h-[520px] border-0 bg-white"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
