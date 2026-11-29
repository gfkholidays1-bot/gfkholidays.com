import {
  EmailHierarchyRule,
  GlobalSettings,
  ServiceHierarchyKey,
  TransactionalEmailTemplateConfig,
  TransactionalEmailTemplateId
} from '../types';
import { getAdminAuthHeaders } from './adminSession';
import { apiFetch } from './csrf';

export const CORE_SERVICE_HIERARCHY_KEYS: ServiceHierarchyKey[] = [
  'attractions',
  'hotels',
  'transfers',
  'dining',
  'packages'
];

export const ALL_MAIL_HIERARCHY_KEYS: ServiceHierarchyKey[] = [
  'attractions',
  'hotels',
  'transfers',
  'dining',
  'packages',
  'flights',
  'payments'
];

export const DEFAULT_EMAIL_HIERARCHY_MAP: Record<ServiceHierarchyKey, EmailHierarchyRule> = {
  attractions: {
    key: 'attractions',
    priority: 1,
    label: 'Attraction Tickets',
    description: 'Gate QR passes, theme parks, skybridges & observation decks',
    primaryEmail: 'booking@gfkholidays.com',
    ccEmail: 'tickets@gfkholidays.com',
    enabled: true,
    sendCustomerCopy: true,
    ccBillingDesk: true
  },
  hotels: {
    key: 'hotels',
    priority: 2,
    label: 'Hotels & Resorts',
    description: 'Direct contracted 3–5 star hotels, island villas & resorts',
    primaryEmail: 'booking@gfkholidays.com',
    ccEmail: 'hotels@gfkholidays.com',
    enabled: true,
    sendCustomerCopy: true,
    ccBillingDesk: true
  },
  transfers: {
    key: 'transfers',
    priority: 3,
    label: 'Private Transfers',
    description: 'KLIA / airport pickups, sedans, MPVs, 7-seater & 13-seater vans',
    primaryEmail: 'booking@gfkholidays.com',
    ccEmail: 'transfers@gfkholidays.com',
    enabled: true,
    sendCustomerCopy: true,
    ccBillingDesk: true
  },
  dining: {
    key: 'dining',
    priority: 4,
    label: 'Dining',
    description: 'Revolving tower buffets, heritage dinners & sunset dining experiences',
    primaryEmail: 'booking@gfkholidays.com',
    ccEmail: 'dining@gfkholidays.com',
    enabled: true,
    sendCustomerCopy: true,
    ccBillingDesk: true
  },
  packages: {
    key: 'packages',
    priority: 5,
    label: 'Holiday Packages',
    description: 'Multi-day Malaysia guided tours, islands & custom packages',
    primaryEmail: 'booking@gfkholidays.com',
    ccEmail: 'packages@gfkholidays.com',
    enabled: true,
    sendCustomerCopy: true,
    ccBillingDesk: true
  },
  flights: {
    key: 'flights',
    priority: 6,
    label: 'Flights Desk (Non-Banking)',
    description: 'Airline fare quotes, schedules & luggage inquiries',
    primaryEmail: 'flights@gfkholidays.com',
    ccEmail: '',
    enabled: true,
    sendCustomerCopy: true,
    ccBillingDesk: false
  },
  payments: {
    key: 'payments',
    priority: 7,
    label: 'Stripe Billing & Accounts',
    description: 'Stripe settlement receipts, invoices & finance follow-ups',
    primaryEmail: 'booking@gfkholidays.com',
    ccEmail: '',
    enabled: true,
    sendCustomerCopy: true,
    ccBillingDesk: false
  }
};

export function getMergedEmailHierarchy(
  settings?: Partial<GlobalSettings>
): Record<ServiceHierarchyKey, EmailHierarchyRule> {
  const custom = settings?.emailHierarchyRouting || {};
  const billingDefault = settings?.bookingEmail || 'booking@gfkholidays.com';
  const flightsDefault = settings?.flightsEmail || 'flights@gfkholidays.com';

  const result = {} as Record<ServiceHierarchyKey, EmailHierarchyRule>;

  for (const key of ALL_MAIL_HIERARCHY_KEYS) {
    const base = DEFAULT_EMAIL_HIERARCHY_MAP[key];
    const override = custom[key];
    const defaultPrimary =
      key === 'flights'
        ? flightsDefault
        : key === 'payments'
        ? billingDefault
        : base.primaryEmail || billingDefault;

    result[key] = {
      ...base,
      primaryEmail: defaultPrimary,
      ...(override || {})
    };
  }

  return result;
}

export function classifyServiceHierarchy(product: any): ServiceHierarchyKey {
  if (!product) return 'packages';

  const id = String(product.id || '').toLowerCase();
  const category = String(product.category || '').toLowerCase();
  const title = `${product.title || ''} ${product.name || ''} ${product.description || ''}`.toLowerCase();

  if (product.isFlight || category === 'flight' || id.startsWith('fl-')) {
    return 'flights';
  }

  if (
    category.includes('dining') ||
    category.includes('food') ||
    title.includes('dinner') ||
    title.includes('buffet') ||
    title.includes('restaurant') ||
    title.includes('high tea') ||
    title.includes('dining')
  ) {
    return 'dining';
  }

  if (
    id.startsWith('tr-') ||
    category === 'transport' ||
    category.includes('transfer') ||
    'car' in product ||
    'mpv' in product
  ) {
    return 'transfers';
  }

  if (
    id.startsWith('ht-') ||
    category.includes('hotel') ||
    category.includes('resort') ||
    'roomCategories' in product ||
    'cat' in product
  ) {
    return 'hotels';
  }

  if (
    id.startsWith('tk-') ||
    category.includes('attraction') ||
    category.includes('ticket') ||
    'ticketCategories' in product
  ) {
    return 'attractions';
  }

  return 'packages';
}

export interface ResolvedMailDispatch {
  categoryKey: ServiceHierarchyKey;
  rule: EmailHierarchyRule;
  primaryRecipient: string;
  ccRecipients: string[];
  billingEmail: string;
  sendCustomerCopy: boolean;
}

export function resolveBookingMailDispatch(
  product: any,
  settings?: Partial<GlobalSettings>
): ResolvedMailDispatch {
  const billingEmail = (settings?.bookingEmail || 'booking@gfkholidays.com').trim();
  const hierarchy = getMergedEmailHierarchy(settings);
  const categoryKey = classifyServiceHierarchy(product);
  const rule = hierarchy[categoryKey] || hierarchy.packages;

  const primaryRecipient =
    rule.enabled && rule.primaryEmail.trim() ? rule.primaryEmail.trim() : billingEmail;

  const ccSet = new Set<string>();
  if (rule.enabled && rule.ccEmail && rule.ccEmail.trim()) {
    rule.ccEmail
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((addr) => {
        if (addr.toLowerCase() !== primaryRecipient.toLowerCase()) {
          ccSet.add(addr);
        }
      });
  }

  if (rule.ccBillingDesk && billingEmail && billingEmail.toLowerCase() !== primaryRecipient.toLowerCase()) {
    ccSet.add(billingEmail);
  }

  return {
    categoryKey,
    rule,
    primaryRecipient,
    ccRecipients: Array.from(ccSet),
    billingEmail,
    sendCustomerCopy: rule.sendCustomerCopy !== false
  };
}

export const EMAIL_TEMPLATE_IDS: TransactionalEmailTemplateId[] = [
  'booking_confirmation',
  'voucher_confirmation',
  'invoice_dispatch',
  'flight_inquiry',
  'booking_cancelled'
];

export const EMAIL_TEMPLATE_VARIABLES: Array<{
  token: string;
  label: string;
  description: string;
}> = [
  { token: '{{companyName}}', label: 'Company Name', description: 'Legal company name from Common Invoice Settings' },
  { token: '{{client}}', label: 'Client Name', description: 'Customer or B2B agent name' },
  { token: '{{bookingId}}', label: 'Booking Ref', description: 'Voucher or inquiry code' },
  { token: '{{title}}', label: 'Service Title', description: 'Booked package, attraction, hotel, or route' },
  { token: '{{serviceTier}}', label: 'Service Tier', description: 'Attraction Tickets, Hotels, Transfers, Dining, or Packages' },
  { token: '{{date}}', label: 'Travel Date', description: 'Selected service or departure date' },
  { token: '{{timeSlot}}', label: 'Slot / Pax', description: 'Time slot, passengers, or route details' },
  { token: '{{total}}', label: 'Amount', description: 'Formatted currency / MYR amount' },
  { token: '{{assignedDeskEmail}}', label: 'Desk Email', description: 'Primary hierarchy desk recipient' },
  { token: '{{billingEmail}}', label: 'Billing Email', description: 'Stripe & Accounts desk address' },
  { token: '{{policyNote}}', label: 'Policy Note', description: 'Reservation & invoice note' },
  { token: '{{logo}}', label: 'Brand Logo', description: 'Company logo from Common Invoice Settings' },
  { token: '{{bankDetailsHtml}}', label: 'Payment / Bank Block', description: 'Payment link or bank remittance block (when needed)' }
];

export function isPlaceholderLogoUrl(url?: string | null): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  return (
    trimmed === '/logo-transparent.svg' ||
    trimmed === '/android-chrome-192x192.png' ||
    trimmed === '/android-chrome-512x512.png' ||
    trimmed === 'https://iili.io/ChVw1zF.png' ||
    trimmed.endsWith('/logo-transparent.svg') ||
    trimmed.endsWith('/android-chrome-192x192.png') ||
    trimmed.endsWith('/android-chrome-512x512.png')
  );
}

export function resolveActiveBrandLogo(
  ...candidates: Array<string | undefined | null>
): string {
  for (const c of candidates) {
    if (c && !isPlaceholderLogoUrl(c)) {
      return c.trim();
    }
  }
  if (typeof window !== 'undefined') {
    try {
      const localLogo = localStorage.getItem('gfk_active_logo');
      if (localLogo && !isPlaceholderLogoUrl(localLogo)) {
        return localLogo.trim();
      }
    } catch {
      // Ignore storage access errors
    }
  }
  for (const c of candidates) {
    if (c && c.trim() && c.trim() !== 'https://iili.io/ChVw1zF.png') {
      return c.trim();
    }
  }
  return '/gfk-custom-logo.webp';
}

export async function convertImageSrcToPngDataUrl(src: string): Promise<string> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !src) {
    return src;
  }
  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith('cid:')) {
    return trimmed;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(trimmed), 3500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const naturalW = img.naturalWidth || img.width || 220;
        const naturalH = img.naturalHeight || img.height || 72;
        const maxW = 280;
        const maxH = 110;
        const scale = Math.min(1, maxW / naturalW, maxH / naturalH);
        const outW = Math.max(1, Math.round(naturalW * scale));
        const outH = Math.max(1, Math.round(naturalH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(trimmed);
          return;
        }
        ctx.clearRect(0, 0, outW, outH);
        ctx.drawImage(img, 0, 0, outW, outH);
        const pngDataUrl = canvas.toDataURL('image/png');
        if (pngDataUrl && pngDataUrl.startsWith('data:image/png;base64,')) {
          resolve(pngDataUrl);
          return;
        }
      } catch {
        // Fallback to original src
      }
      resolve(trimmed);
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(trimmed);
    };

    img.src = trimmed;
  });
}

async function ensureEmailHtmlImagesArePngDataUrls(rawHtml: string): Promise<string> {
  if (!rawHtml || typeof window === 'undefined') return rawHtml;
  const imgRegex = /<img\b([^>]*?)src=(["'])([^"']+)\2([^>]*?)>/gi;
  const matches = Array.from(rawHtml.matchAll(imgRegex));
  if (matches.length === 0) return rawHtml;

  const replacementMap = new Map<string, string>();
  for (const m of matches) {
    const rawSrc = (m[3] || '').trim();
    if (!rawSrc || rawSrc.startsWith('cid:') || replacementMap.has(rawSrc)) continue;
    const preferredSrc = isPlaceholderLogoUrl(rawSrc)
      ? resolveActiveBrandLogo(rawSrc)
      : rawSrc;
    const resolvedBrowserSrc =
      preferredSrc.startsWith('/') && typeof window !== 'undefined'
        ? `${window.location.origin}${preferredSrc}`
        : preferredSrc;
    const pngDataUrl = await convertImageSrcToPngDataUrl(resolvedBrowserSrc);
    replacementMap.set(rawSrc, pngDataUrl);
  }

  return rawHtml.replace(imgRegex, (full, before, quote, rawSrc, after) => {
    const src = String(rawSrc || '').trim();
    const mapped = replacementMap.get(src);
    if (!mapped) return full;
    return `<img${before}src=${quote}${mapped}${quote}${after}>`;
  });
}

export const DEFAULT_EMAIL_TEMPLATES: Record<
  TransactionalEmailTemplateId,
  TransactionalEmailTemplateConfig
> = {
  booking_confirmation: {
    id: 'booking_confirmation',
    name: '1. After Booking / Request Received',
    description: 'Sent to customers right after checkout or availability request.',
    subjectTemplate: 'Booking #{{bookingId}} — {{title}}',
    badgeText: 'Ref #{{bookingId}}',
    heading: 'Booking Received',
    accentColor: '#111827',
    headerBgColor: '#ffffff',
    introText:
      'Dear {{client}},\n\nThank you for booking with {{companyName}}. Your reservation summary and official PDF invoice are attached.',
    bodyText: '',
    highlightBoxTitle: '',
    highlightBoxText: '{{policyNote}}',
    ctaLabel: '',
    footerText: '{{companyName}} · Operations Desk: {{assignedDeskEmail}} · Ref #{{bookingId}}',
    showLogo: true,
    showSummaryCard: true,
    editorMode: 'visual',
    customHtml: ''
  },
  voucher_confirmation: {
    id: 'voucher_confirmation',
    name: '2. Booking Confirmed (E-Voucher)',
    description: 'Sent to customers after admin confirms supplier & issues the E-Voucher.',
    subjectTemplate: 'Booking Confirmed #{{bookingId}} — {{title}}',
    badgeText: 'Confirmed #{{bookingId}}',
    heading: 'Booking Confirmed',
    accentColor: '#111827',
    headerBgColor: '#ffffff',
    introText:
      'Dear {{client}},\n\nYour reservation with {{companyName}} is confirmed. Your official PDF receipt is attached. Please keep reference #{{bookingId}} handy for check-in.',
    bodyText: '',
    highlightBoxTitle: '',
    highlightBoxText: '{{policyNote}}',
    ctaLabel: '',
    footerText: '{{companyName}} · Operations Desk: {{assignedDeskEmail}} · Ref #{{bookingId}}',
    showLogo: true,
    showSummaryCard: true,
    editorMode: 'visual',
    customHtml: ''
  },
  invoice_dispatch: {
    id: 'invoice_dispatch',
    name: '3. Invoice & Payment Link Email',
    description: 'Sent when admin triggers a payment link or emails the A4 PDF invoice.',
    subjectTemplate: 'Invoice #{{bookingId}} — {{title}}',
    badgeText: 'Invoice #{{bookingId}}',
    heading: 'Official Invoice',
    accentColor: '#111827',
    headerBgColor: '#ffffff',
    introText:
      'Dear {{client}},\n\nPlease find attached your official PDF invoice for {{title}}.',
    bodyText: '',
    highlightBoxTitle: '',
    highlightBoxText: '{{policyNote}}',
    ctaLabel: '',
    footerText: '{{companyName}} · Operations & Billing Desk: {{billingEmail}} · Ref #{{bookingId}}',
    showLogo: true,
    showSummaryCard: true,
    editorMode: 'visual',
    customHtml: ''
  },
  flight_inquiry: {
    id: 'flight_inquiry',
    name: '4. Flight Quote Request',
    description: 'Sent to customers when submitting a flight fare inquiry.',
    subjectTemplate: 'Flight Request #{{bookingId}} — {{title}}',
    badgeText: 'Ref #{{bookingId}}',
    heading: 'Flight Quote Request',
    accentColor: '#111827',
    headerBgColor: '#ffffff',
    introText:
      'Dear {{client}},\n\nWe have received your flight quote request for {{title}}. Our flights desk ({{assignedDeskEmail}}) will send fare options shortly.',
    bodyText: '',
    highlightBoxTitle: '',
    highlightBoxText: '',
    ctaLabel: '',
    footerText: '{{companyName}} · Flights Desk: {{assignedDeskEmail}} · Ref #{{bookingId}}',
    showLogo: true,
    showSummaryCard: true,
    editorMode: 'visual',
    customHtml: ''
  },
  booking_cancelled: {
    id: 'booking_cancelled',
    name: '5. Unavailable / Cancelled Notice',
    description: 'Sent if an inquiry is unavailable or a booking is cancelled.',
    subjectTemplate: 'Reservation Update #{{bookingId}} — {{title}}',
    badgeText: 'Ref #{{bookingId}}',
    heading: 'Reservation Update',
    accentColor: '#111827',
    headerBgColor: '#ffffff',
    introText:
      'Dear {{client}},\n\nBooking #{{bookingId}} ({{title}}) could not be confirmed for {{date}}. Please reply to {{assignedDeskEmail}} if you would like an alternative option.',
    bodyText: '',
    highlightBoxTitle: '',
    highlightBoxText: '',
    ctaLabel: '',
    footerText: '{{companyName}} · Operations Desk: {{assignedDeskEmail}} · Ref #{{bookingId}}',
    showLogo: true,
    showSummaryCard: true,
    editorMode: 'visual',
    customHtml: ''
  }
};

export const SAMPLE_EMAIL_PREVIEW_VARS: Record<
  TransactionalEmailTemplateId,
  Record<string, string>
> = {
  booking_confirmation: {
    companyName: 'GFK HOLIDAYS SDN BHD',
    client: 'Aisha Al-Mansoor',
    bookingId: 'GFK88412',
    title: 'Petronas Twin Towers Skybridge & Level 86 Observation Deck',
    serviceTier: 'Attraction Tickets',
    date: '2026-11-24',
    timeSlot: '10:00 AM · 2 Adults',
    total: 'RM 290',
    assignedDeskEmail: 'booking@gfkholidays.com',
    billingEmail: 'booking@gfkholidays.com',
    policyNote: 'Official PDF attached. Keep your Booking Reference handy.',
    logo: '/gfk-custom-logo.webp',
    bankDetailsHtml: ''
  },
  voucher_confirmation: {
    companyName: 'GFK HOLIDAYS SDN BHD',
    client: 'Aarav Sharma',
    bookingId: 'GFK90124',
    title: 'Sunway Resort Hotel · Deluxe Lagoon View',
    serviceTier: 'Hotels & Resorts',
    date: '2026-12-18',
    timeSlot: '3 Nights · Supplier Confirmed',
    total: 'RM 1,980',
    assignedDeskEmail: 'booking@gfkholidays.com',
    billingEmail: 'booking@gfkholidays.com',
    policyNote: 'Supplier Ref: HTL-GFK90124 · Official receipt PDF attached.',
    logo: '/gfk-custom-logo.webp',
    bankDetailsHtml: ''
  },
  invoice_dispatch: {
    companyName: 'GFK HOLIDAYS SDN BHD',
    client: 'Jonathan Doe',
    bookingId: 'GFK88210',
    title: 'Langkawi Luxury Overwater Escape 4D3N',
    serviceTier: 'Holiday Packages',
    date: '2026-12-04',
    timeSlot: '09:00 AM · 2 Adults',
    total: 'RM 3,410',
    assignedDeskEmail: 'booking@gfkholidays.com',
    billingEmail: 'booking@gfkholidays.com',
    policyNote: 'Your official PDF invoice is attached.',
    logo: '/gfk-custom-logo.webp',
    bankDetailsHtml: `<div style="border-top:1px solid #e5e7eb;padding:12px 0;margin:12px 0;font-size:13px;color:#111827;line-height:1.6;">
      <strong>Bank Transfer:</strong> GFK HOLIDAYS SDN BHD · Maybank · 5141 2345 6789
    </div>`
  },
  flight_inquiry: {
    companyName: 'GFK HOLIDAYS SDN BHD',
    client: 'Priya Sharma',
    bookingId: 'FLT44901',
    title: 'Malaysia Airlines (MH 1432) · KUL → LGK',
    serviceTier: 'Flights Desk',
    date: '2026-11-22',
    timeSlot: '4 Passengers · Fare Quote',
    total: 'Quote Requested',
    assignedDeskEmail: 'flights@gfkholidays.com',
    billingEmail: 'booking@gfkholidays.com',
    policyNote: 'Our team will send flight fare options to your email shortly.',
    logo: '/gfk-custom-logo.webp',
    bankDetailsHtml: ''
  },
  booking_cancelled: {
    companyName: 'GFK HOLIDAYS SDN BHD',
    client: 'Robert Kowalski',
    bookingId: 'GFK77309',
    title: 'The Datai Langkawi Rainforest Villa',
    serviceTier: 'Hotels & Resorts',
    date: '2026-12-12',
    timeSlot: '3 Nights · Rainforest Villa',
    total: 'RM 4,800',
    assignedDeskEmail: 'booking@gfkholidays.com',
    billingEmail: 'booking@gfkholidays.com',
    policyNote: 'No payment was charged. Reply for alternative options.',
    logo: '/gfk-custom-logo.webp',
    bankDetailsHtml: ''
  }
};

export function getMergedEmailTemplates(
  settings?: Partial<GlobalSettings>
): Record<TransactionalEmailTemplateId, TransactionalEmailTemplateConfig> {
  const customMap = settings?.emailTemplates || {};
  const merged = {} as Record<TransactionalEmailTemplateId, TransactionalEmailTemplateConfig>;
  for (const id of EMAIL_TEMPLATE_IDS) {
    const def = DEFAULT_EMAIL_TEMPLATES[id];
    const saved = customMap[id];
    if (!saved) {
      merged[id] = { ...def };
      continue;
    }
    const rawIntro = (saved.introText ?? def.introText).trim();
    const rawBody = (saved.bodyText ?? '').trim();
    const combinedMessage =
      rawBody && !rawIntro.includes(rawBody)
        ? `${rawIntro}\n\n${rawBody}`.trim()
        : rawIntro || def.introText;

    merged[id] = {
      ...def,
      ...saved,
      introText: combinedMessage,
      bodyText: '',
      accentColor: '#111827',
      headerBgColor: '#ffffff'
    };
  }
  return merged;
}

export function applyTemplateTokens(
  rawTemplate: string,
  vars: Record<string, string>
): string {
  if (!rawTemplate) return '';
  return rawTemplate.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_match, key) => {
    return vars[key] !== undefined ? String(vars[key]) : '';
  });
}

export function buildVisualEmailHtml(
  tpl: TransactionalEmailTemplateConfig
): string {
  const combinedMessage = [tpl.introText?.trim(), tpl.bodyText?.trim()]
    .filter(Boolean)
    .join('\n\n');

  const logoHeaderBlock = tpl.showLogo !== false
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-bottom:1px solid #e5e7eb;margin-bottom:20px;">
        <tr>
          <td style="padding:0 0 16px 0;" align="left" valign="middle">
            <img src="{{logo}}" alt="{{companyName}}" height="44" style="display:block;height:44px;width:auto;max-width:200px;object-fit:contain;border:0;outline:none;text-decoration:none;" />
          </td>
        </tr>
      </table>`
    : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-bottom:1px solid #e5e7eb;margin-bottom:20px;">
        <tr>
          <td style="padding:0 0 14px 0;font-size:15px;font-weight:700;color:#111827;font-family:Arial,Helvetica,sans-serif;">
            {{companyName}}
          </td>
        </tr>
      </table>`;

  const summaryBlock = tpl.showSummaryCard !== false
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;margin:18px 0;font-size:13px;font-family:Arial,Helvetica,sans-serif;color:#111827;">
        <tr>
          <td style="padding:10px 0 4px 0;color:#4b5563;width:38%;">Booking Reference</td>
          <td style="padding:10px 0 4px 0;color:#111827;font-weight:700;">#{{bookingId}}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#4b5563;">Service</td>
          <td style="padding:4px 0;color:#111827;">{{title}}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#4b5563;">Date</td>
          <td style="padding:4px 0;color:#111827;">{{date}}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#4b5563;">Details</td>
          <td style="padding:4px 0;color:#111827;">{{timeSlot}}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;color:#4b5563;">Total</td>
          <td style="padding:4px 0;color:#111827;font-weight:700;">{{total}}</td>
        </tr>
        <tr>
          <td style="padding:4px 0 10px 0;color:#4b5563;">Operations Desk</td>
          <td style="padding:4px 0 10px 0;color:#111827;">{{assignedDeskEmail}}</td>
        </tr>
      </table>`
    : '';

  const noteText = (tpl.highlightBoxText || '').trim();
  const noteBlock = noteText
    ? `<p style="margin:14px 0 0 0;font-size:13px;line-height:1.6;color:#374151;font-family:Arial,Helvetica,sans-serif;">
        ${noteText}
      </p>`
    : '';

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#111827;">
  <tr>
    <td align="center" style="padding:24px 16px;">
      <table role="presentation" width="580" cellpadding="0" cellspacing="0" style="max-width:580px;width:100%;background-color:#ffffff;text-align:left;">
        <tr>
          <td>
            ${logoHeaderBlock}
            <h1 style="margin:0 0 14px 0;font-size:18px;font-weight:700;color:#111827;font-family:Arial,Helvetica,sans-serif;line-height:1.35;">
              ${tpl.heading || 'Booking Notification'}
            </h1>
            <div style="margin:0 0 16px 0;font-size:14px;line-height:1.65;color:#111827;font-family:Arial,Helvetica,sans-serif;white-space:pre-line;">${combinedMessage}</div>
            ${summaryBlock}
            {{bankDetailsHtml}}
            ${noteBlock}
            <div style="border-top:1px solid #e5e7eb;margin-top:24px;padding-top:14px;font-size:12px;line-height:1.5;color:#6b7280;font-family:Arial,Helvetica,sans-serif;">
              ${tpl.footerText || '{{companyName}} · {{assignedDeskEmail}}'}
            </div>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

export function renderTransactionalEmail(
  templateId: TransactionalEmailTemplateId,
  vars: Record<string, string>,
  settings?: Partial<GlobalSettings>,
  overrideTemplate?: TransactionalEmailTemplateConfig
): { subject: string; html: string } {
  const merged = getMergedEmailTemplates(settings);
  const tpl = overrideTemplate || merged[templateId] || DEFAULT_EMAIL_TEMPLATES[templateId];
  const rawLogoCandidate = resolveActiveBrandLogo(
    vars.logo,
    settings?.invoiceLogoUrl,
    settings?.logoUrl
  );
  const browserResolvedLogo =
    rawLogoCandidate.startsWith('/') && typeof window !== 'undefined'
      ? `${window.location.origin}${rawLogoCandidate}`
      : rawLogoCandidate;

  const resolvedVars: Record<string, string> = {
    companyName: settings?.invoiceConfig?.companyLegalName || 'GFK Holidays Sdn Bhd',
    ...vars,
    logo: browserResolvedLogo
  };
  const rawHtml =
    tpl.editorMode === 'html' && tpl.customHtml && tpl.customHtml.trim()
      ? tpl.customHtml
      : buildVisualEmailHtml(tpl);

  return {
    subject: applyTemplateTokens(tpl.subjectTemplate, resolvedVars),
    html: applyTemplateTokens(rawHtml, resolvedVars)
  };
}

export interface EmailAttachmentPayload {
  filename: string;
  contentBase64: string;
  contentType?: string;
}

export interface EmailSendRequestPayload {
  to: string;
  cc?: string | string[];
  replyTo?: string;
  fromEmail?: string;
  fromName?: string;
  subject: string;
  html: string;
  text?: string;
  categoryKey?: ServiceHierarchyKey | string;
  categoryLabel?: string;
  bookingId?: string;
  attachments?: EmailAttachmentPayload[];
  smtpHost?: string;
  smtpPort?: string;
  smtpUser?: string;
  smtpPass?: string;
}

export interface EmailSendResult {
  ok: boolean;
  messageId?: string;
  deliveredTo?: string;
  code?: string;
  error?: string;
}

export async function dispatchTransactionalEmail(
  payload: EmailSendRequestPayload,
  authToken?: string
): Promise<EmailSendResult> {
  try {
    const headers: Record<string, string> = authToken
      ? {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        }
      : getAdminAuthHeaders({ 'Content-Type': 'application/json' });

    const htmlWithPngLogo = await ensureEmailHtmlImagesArePngDataUrls(payload.html);

    const res = await apiFetch('/api/send-email', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...payload,
        html: htmlWithPngLogo
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        code: data?.code || `HTTP_${res.status}`,
        error: data?.error || `Mail delivery failed (HTTP ${res.status})`
      };
    }
    return {
      ok: true,
      messageId: data?.messageId,
      deliveredTo: data?.deliveredTo || payload.to
    };
  } catch (err: any) {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: err?.message || 'Unable to reach mail delivery service'
    };
  }
}
