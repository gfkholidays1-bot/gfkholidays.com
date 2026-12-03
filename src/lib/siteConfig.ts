import {
  BookingLanguageOption,
  GfkLoaderConfig,
  GlobalSettings,
  HelpArticle,
  HelpArticleCategory,
  HelpCenterConfig,
  SiteCopyOverrides
} from '../types';

export const DEFAULT_BOOKING_LANGUAGES: BookingLanguageOption[] = [
  { id: 'English', code: 'EN', label: 'English', region: 'International', enabled: true },
  { id: 'Malay', code: 'MS', label: 'Bahasa Melayu', region: 'Malaysia', enabled: true },
  { id: 'Mandarin', code: 'ZH', label: 'Mandarin (中文)', region: 'China / SG / MY', enabled: true },
  { id: 'Hindi', code: 'HI', label: 'Hindi (हिन्दी)', region: 'India', enabled: true },
  { id: 'Tamil', code: 'TA', label: 'Tamil (தமிழ்)', region: 'India / MY / SG', enabled: true }
];

export const DEFAULT_LOADER_CONFIG: GfkLoaderConfig = {
  enabled: true,
  style: 'breathing_glow',
  glowColor: '#0066FF',
  tagline: 'Preparing your Malaysia journey...'
};

export const DEFAULT_SITE_COPY: Required<SiteCopyOverrides> = {
  brandName: 'GFK Holidays',
  brandSubline: 'Malaysia DMC',
  navPackages: 'Packages',
  navTickets: 'Tickets',
  navHotels: 'Hotels',
  navTransport: 'Transport',
  navFlights: 'Flights',
  navVisa: 'Visa',
  navMyBookings: 'My Bookings',
  navHelpCenter: 'Help Center',
  productCheckAvailabilityCta: 'Check availability',
  productContinueCheckoutCta: 'Continue to checkout',
  productHighlightsHeading: 'Highlights',
  productDescriptionHeading: 'Full description',
  productIncludesHeading: "What's included",
  productExcludesHeading: 'Not included',
  productImportantInfoHeading: 'Important information & policies',
  productMeetingPointHeading: 'Meeting point & location',
  productReviewsHeading: 'Customer reviews',
  checkoutStep1Title: 'Verify your contact email',
  checkoutStep1Subtitle:
    'No account needed. Enter your email to receive a quick 6-digit verification code and your e-voucher.',
  checkoutStep2Title: 'Traveler details',
  checkoutStep3Title: 'Review & payment',
  checkoutConfirmCta: 'Confirm & pay securely',
  myBookingsTitle: 'My Bookings & E-Vouchers',
  myBookingsSubtitle:
    'Private trip vault — view confirmed vouchers, download tax invoices, or request priority desk support.',
  myBookingsGateTitle: 'Sign in to view your private bookings',
  myBookingsGateSubtitle:
    'To protect your privacy, bookings and vouchers are only visible after signing in with Google or verifying your booking email.',
  reviewsVerifiedNotice:
    'Only travelers with a verified GFK Holidays purchase can submit a review for this experience.',
  helpCenterTitle: 'GFK Holidays Help Center',
  helpCenterSubtitle:
    'Instant answers for Malaysia attraction tickets, holiday packages, hotel stays, and airport transfers.',
  footerTagline:
    "Malaysia's premier Destination Management Company. Direct supplier for GetYourGuide, Trip.com & Viator with contracted 3-to-5 star hotels, attraction passes, and private tours.",
  companyAddress:
    'Suite 18-04, Menara Sentral Vista, Jalan Sultan Abdul Samad, 50470 Kuala Lumpur, Malaysia',
  modeTogglePrimary: 'Malaysia Direct',
  modeToggleSecondary: 'Tours & Passes',
  discoverCtaLabel: 'Discover',
  discoverDestinationLabel: 'Destination',
  discoverOriginLabel: 'Travelling from',
  discoverLengthLabel: 'Length of trip',
  discoverTravellersLabel: 'Travellers'
};

export const DEFAULT_HELP_CENTER_CONFIG: HelpCenterConfig = {
  headline: 'How can we help with your Malaysia trip?',
  subtitle:
    'Browse instant answers below or contact our Kuala Lumpur Operations Desk with your Booking Reference for priority assistance.',
  whatsappNumber: '+60 18-941 3812',
  supportEmail: 'booking@gfkholidays.com',
  supportPhone: '+60 18-941 3812 (MY) · +91 78889 71303 (IN)',
  workingHours: 'Daily 08:00 AM – 11:00 PM MYT (24/7 Emergency Duty Desk for active travelers)',
  emergencyNote: 'Travelling today? Include your Booking Reference (e.g. GFK...) for immediate priority dispatch.'
};

export const HELP_ARTICLE_CATEGORIES: HelpArticleCategory[] = [
  'Bookings & Vouchers',
  'Payments & Refunds',
  'Attraction Tickets',
  'Hotels & Packages',
  'Airport Transfers',
  'General Support'
];

export const DEFAULT_HELP_ARTICLES: HelpArticle[] = [
  {
    id: 'faq_guest_booking_access',
    category: 'Bookings & Vouchers',
    question: 'I booked as a guest without creating an account. How do I view my booking and e-voucher?',
    answer:
      'Open "My Bookings" and sign in using Google Sign-In or Email 6-Digit OTP with the exact email address you verified at checkout. Every past guest booking made with that email links automatically and privately to your account.',
    sortOrder: 1,
    published: true
  },
  {
    id: 'faq_otp_email',
    category: 'Bookings & Vouchers',
    question: 'Why do I verify my email with a 6-digit code at checkout?',
    answer:
      'Verifying your contact email at Step 1 ensures your official e-vouchers, QR gate passes, and tax invoices reach the right inbox without typos—and lets you book in seconds without creating a password.',
    sortOrder: 2,
    published: true
  },
  {
    id: 'faq_ticket_qr_delivery',
    category: 'Attraction Tickets',
    question: 'When will I receive my Malaysia attraction QR ticket or GlobalTix PDF?',
    answer:
      'Instant-voucher attractions issue your e-ticket immediately upon payment confirmation. For timed-entry attractions generating official supplier PDFs asynchronously, your pass arrives by email within minutes and can also be refreshed anytime in My Bookings.',
    sortOrder: 3,
    published: true
  },
  {
    id: 'faq_payment_methods',
    category: 'Payments & Refunds',
    question: 'Which currencies and payment methods are accepted?',
    answer:
      'You can pay securely online by Credit / Debit Card (Visa, Mastercard, Amex) in INR, MYR, USD, SGD, GBP, EUR, AED, or AUD, or opt for 0% fee corporate bank transfer. Complete holiday packages also support a 30% booking deposit plan.',
    sortOrder: 4,
    published: true
  },
  {
    id: 'faq_cancellation_policy',
    category: 'Payments & Refunds',
    question: 'What is the cancellation and refund policy?',
    answer:
      'Because GFK Holidays secures contracted hotel allotments and direct attraction QR passes immediately upon confirmation, most tickets are final sale once issued. Eligible exception cancellations or travel credits are handled directly by our Kuala Lumpur desk when you submit a ticket with your Booking Reference.',
    sortOrder: 5,
    published: true
  },
  {
    id: 'faq_airport_pickup',
    category: 'Airport Transfers',
    question: 'Where will my KLIA / KLIA2 chauffeur meet me on arrival?',
    answer:
      'Your assigned driver monitors your flight arrival time and meets you at the Arrivals Hall holding a GFK Holidays paging board with your lead traveler name. Driver WhatsApp details are shared 12–24 hours prior to pickup.',
    sortOrder: 6,
    published: true
  },
  {
    id: 'faq_custom_packages',
    category: 'Hotels & Packages',
    question: 'Can I customize hotel star rating, room count, or vegetarian meals in a Malaysia package?',
    answer:
      'Yes. On any holiday package page, you can select 3-Star, 4-Star, or 5-Star contracted hotels, add attraction tickets or private chauffeur upgrades, and note meal preferences like Indian Vegetarian or Jain meals during checkout.',
    sortOrder: 7,
    published: true
  }
];

export function getActiveBookingLanguages(
  settings?: Partial<GlobalSettings> | null
): BookingLanguageOption[] {
  const configured = Array.isArray(settings?.bookingLanguages)
    ? settings!.bookingLanguages.filter((l) => l && l.id && l.label)
    : [];
  if (configured.length === 0) return DEFAULT_BOOKING_LANGUAGES;
  const active = configured.filter((l) => l.enabled !== false);
  return active.length > 0 ? active : DEFAULT_BOOKING_LANGUAGES;
}

export function getAllBookingLanguages(
  settings?: Partial<GlobalSettings> | null
): BookingLanguageOption[] {
  const configured = Array.isArray(settings?.bookingLanguages)
    ? settings!.bookingLanguages.filter((l) => l && l.id && l.label)
    : [];
  return configured.length > 0 ? configured : DEFAULT_BOOKING_LANGUAGES;
}

export function getMergedLoaderConfig(
  settings?: Partial<GlobalSettings> | null
): GfkLoaderConfig {
  const raw = settings?.loaderConfig;
  const validStyle =
    raw?.style === 'breathing_glow' ||
    raw?.style === 'ambient_pulse' ||
    raw?.style === 'orbit_halo' ||
    raw?.style === 'minimal_shimmer'
      ? raw.style
      : DEFAULT_LOADER_CONFIG.style;
  return {
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : DEFAULT_LOADER_CONFIG.enabled,
    style: validStyle,
    glowColor:
      typeof raw?.glowColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.glowColor.trim())
        ? raw.glowColor.trim()
        : DEFAULT_LOADER_CONFIG.glowColor,
    tagline:
      typeof raw?.tagline === 'string' && raw.tagline.trim().length > 0
        ? raw.tagline.trim()
        : DEFAULT_LOADER_CONFIG.tagline
  };
}

export function getSiteCopy(
  settings?: Partial<GlobalSettings> | null
): Required<SiteCopyOverrides> {
  const raw = settings?.siteCopy || {};
  const merged: Record<string, string> = { ...DEFAULT_SITE_COPY };
  for (const key of Object.keys(DEFAULT_SITE_COPY) as Array<keyof SiteCopyOverrides>) {
    const val = raw[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      merged[key] = val.trim();
    }
  }
  return merged as Required<SiteCopyOverrides>;
}

export function getMergedHelpCenterConfig(
  settings?: Partial<GlobalSettings> | null
): HelpCenterConfig {
  const raw = settings?.helpCenterConfig;
  return {
    headline: raw?.headline?.trim() || DEFAULT_HELP_CENTER_CONFIG.headline,
    subtitle: raw?.subtitle?.trim() || DEFAULT_HELP_CENTER_CONFIG.subtitle,
    whatsappNumber: raw?.whatsappNumber?.trim() || DEFAULT_HELP_CENTER_CONFIG.whatsappNumber,
    supportEmail:
      raw?.supportEmail?.trim() ||
      settings?.bookingEmail?.trim() ||
      DEFAULT_HELP_CENTER_CONFIG.supportEmail,
    supportPhone: raw?.supportPhone?.trim() || DEFAULT_HELP_CENTER_CONFIG.supportPhone,
    workingHours: raw?.workingHours?.trim() || DEFAULT_HELP_CENTER_CONFIG.workingHours,
    emergencyNote: raw?.emergencyNote?.trim() || DEFAULT_HELP_CENTER_CONFIG.emergencyNote
  };
}

export const SITE_COPY_GROUPS: Array<{
  title: string;
  description: string;
  fields: Array<{ key: keyof SiteCopyOverrides; label: string; multiline?: boolean }>;
}> = [
  {
    title: 'Brand & Navigation Labels',
    description: 'Header brand identity and top menu link labels across desktop and mobile.',
    fields: [
      { key: 'brandName', label: 'Brand Name' },
      { key: 'brandSubline', label: 'Brand Subline (under logo)' },
      { key: 'navPackages', label: 'Nav: Packages' },
      { key: 'navTickets', label: 'Nav: Tickets' },
      { key: 'navHotels', label: 'Nav: Hotels' },
      { key: 'navTransport', label: 'Nav: Transport' },
      { key: 'navFlights', label: 'Nav: Flights' },
      { key: 'navVisa', label: 'Nav: Visa Desk' },
      { key: 'navMyBookings', label: 'Nav: My Bookings' },
      { key: 'navHelpCenter', label: 'Nav: Help Center' }
    ]
  },
  {
    title: 'Product Detail & Availability Headings',
    description: 'Headings and primary buttons displayed on every package, ticket, hotel, and transfer page.',
    fields: [
      { key: 'productCheckAvailabilityCta', label: 'Check Availability Button' },
      { key: 'productContinueCheckoutCta', label: 'Continue to Checkout Button' },
      { key: 'productHighlightsHeading', label: 'Highlights Section Heading' },
      { key: 'productDescriptionHeading', label: 'Full Description Heading' },
      { key: 'productIncludesHeading', label: "What's Included Heading" },
      { key: 'productExcludesHeading', label: 'Not Included Heading' },
      { key: 'productMeetingPointHeading', label: 'Meeting Point Heading' },
      { key: 'productImportantInfoHeading', label: 'Important Information Heading' },
      { key: 'productReviewsHeading', label: 'Customer Reviews Heading' },
      { key: 'reviewsVerifiedNotice', label: 'Verified Buyers Only Review Notice', multiline: true }
    ]
  },
  {
    title: '3-Step Guest Checkout Copy',
    description: 'Step headers and confirmation prompts shown during GetYourGuide-style guest checkout.',
    fields: [
      { key: 'checkoutStep1Title', label: 'Step 1 Heading (Email & OTP)' },
      { key: 'checkoutStep1Subtitle', label: 'Step 1 Helper Text', multiline: true },
      { key: 'checkoutStep2Title', label: 'Step 2 Heading (Traveler Details)' },
      { key: 'checkoutStep3Title', label: 'Step 3 Heading (Payment)' },
      { key: 'checkoutConfirmCta', label: 'Primary Confirm & Pay Button' }
    ]
  },
  {
    title: 'Private My Bookings & Help Center Copy',
    description: 'Privacy gate messaging, Help Center header, and footer description.',
    fields: [
      { key: 'myBookingsTitle', label: 'My Bookings Page Title' },
      { key: 'myBookingsSubtitle', label: 'My Bookings Subtitle', multiline: true },
      { key: 'myBookingsGateTitle', label: 'Locked Vault Sign-In Title' },
      { key: 'myBookingsGateSubtitle', label: 'Locked Vault Explanation', multiline: true },
      { key: 'helpCenterTitle', label: 'Help Center Page Title' },
      { key: 'helpCenterSubtitle', label: 'Help Center Subtitle', multiline: true },
      { key: 'footerTagline', label: 'Footer Company Description', multiline: true }
    ]
  }
];
