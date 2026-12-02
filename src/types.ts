export interface DayItinerary {
  day: number;
  title: string;
  activities: string;
}

export interface RoomCategory {
  name: string;
  price: number;
  pax: number;
}

export type SupplierQuestionType = 'TEXT' | 'DATE' | 'OPTION' | 'NUMBER' | 'EMAIL';

export interface SupplierQuestionField {
  id: string;
  question: string;
  type: SupplierQuestionType;
  required: boolean;
  optionList?: string[];
  placeholder?: string;
}

export interface SupplierQuestionAnswer {
  questionId: string;
  question: string;
  answer: string;
}

export interface TicketCategory {
  name: string;
  price: number;
  description: string;
  supplierOptionId?: string;
  supplierTicketTypeId?: string;
  wholesaleNetMyr?: number;
  isCancellable?: boolean;
  redemptionMethod?: 'DIRECT_QR' | 'PDF_VOUCHER';
  questionList?: SupplierQuestionField[];
}

export type SupplierProviderId = 'globaltix' | 'viator' | 'klook' | 'hotelbeds';
export type SupplierApiMode = 'sandbox_test' | 'uat_staging' | 'live_production';
export type SupplierFulfillmentStatus =
  | 'NOT_APPLICABLE'
  | 'PENDING_PAYMENT'
  | 'PROCESSING_TICKET'
  | 'ISSUED'
  | 'OPS_FALLBACK_REQUIRED'
  | 'MANUALLY_RESOLVED'
  | 'CANCELLED';

export interface GlobalTixSyncRunLog {
  id: string;
  timestamp: string;
  mode: SupplierApiMode;
  status: 'SUCCESS' | 'ERROR';
  endpoint: string;
  countryCodes: string[];
  importedCount: number;
  updatedCount: number;
  totalReturned: number;
  durationMs: number;
  httpStatus?: number;
  errorMessage?: string;
}

export type GlobalTixCertStepId =
  | 'auth_login'
  | 'countries_map'
  | 'catalog_hydrate'
  | 'cea_availability'
  | 'booking_reserve'
  | 'booking_confirm_release'
  | 'booking_details'
  | 'transaction_cancel';

export interface GlobalTixCertificationStepResult {
  stepId: GlobalTixCertStepId;
  order: number;
  title: string;
  endpoint: string;
  status: 'PASS' | 'FAIL' | 'SKIPPED';
  durationMs: number;
  httpStatus?: number;
  summary: string;
  detail?: string;
}

export interface GlobalTixCertificationRun {
  id: string;
  mode: SupplierApiMode;
  executedAt: string;
  executedBy?: string;
  overallStatus: 'PASSED' | 'PARTIAL' | 'FAILED';
  passedCount: number;
  totalCount: number;
  steps: GlobalTixCertificationStepResult[];
}

export interface SupplierBookingLedgerRecord {
  id: string;
  bookingId: string;
  provider: SupplierProviderId;
  mode: SupplierApiMode;
  supplierProductId: string;
  supplierTicketTypeId?: string;
  supplierReferenceNumber?: string;
  supplierBookingRef?: string;
  supplierReservationId?: string;
  supplierVoucherCode?: string;
  supplierTicketPdfUrl?: string;
  supplierQrData?: string;
  fulfillmentStatus: SupplierFulfillmentStatus;
  wholesaleNetTotalMyr: number;
  isCancellable?: boolean;
  travelDate?: string;
  timeSlot?: string;
  customerName?: string;
  errorMessage?: string;
  fulfilledAt?: string;
  cancelledAt?: string;
  cancellationReason?: string;
  updatedAt: string;
}

export interface SupplierApiConfig {
  mode: SupplierApiMode;
  globaltixEnabled: boolean;
  b2cMarkupPercent: number;
  b2bMarkupPercent: number;
  roundingStepMyr: 1 | 5;
  autoIssueOnStripePaid: boolean;
  selectedCountryCodes?: string[];
  walletLowBalanceThresholdMyr?: number;
  asyncTicketWebhookEnabled?: boolean;
  lastSyncedAt?: string;
  lastSyncedCount?: number;
  lastSyncedAddedCount?: number;
  lastSyncedUpdatedCount?: number;
  lastSyncedCountries?: string[];
  lastSyncDurationMs?: number;
  lastHealthCheckAt?: string;
  lastHealthStatus?: 'connected' | 'sandbox_ready' | 'error';
}

export interface Wallet {
  credit: number;
  earned: number;
  pending: number;
}

export interface Agent {
  id: string;
  company: string;
  email: string;
  password?: string;
  commission: number; // e.g., 15 for 15%
  wallet: Wallet;
}

export type PaymentPlan = 'full' | 'deposit_30' | 'approved_arrangement';
export type OperationsStatus =
  | 'AWAITING_OPS'
  | 'SUPPLIER_REQUESTED'
  | 'SUPPLIER_CONFIRMED'
  | 'VOUCHER_ISSUED';

export interface BookingAddonSelection {
  id: string;
  name: string;
  unitPriceMyr: number;
  pax: number;
  totalMyr: number;
}

export interface BookingCustomisations {
  originCountry?: string;
  hotelTierId?: string;
  hotelTierLabel?: string;
  hotelName?: string;
  nights?: number;
  rooms?: number;
  activities?: BookingAddonSelection[];
  transportTierId?: string;
  transportName?: string;
  transportPriceMyr?: number;
  specialRequests?: string;
}

export interface PricingBreakdown {
  baseAmountMyr: number;
  hotelUpgradeMyr: number;
  addonsTotalMyr: number;
  transportTotalMyr: number;
  subtotalMyr: number;
  promoCode?: string;
  discountAmountMyr: number;
  tourismTaxMyr: number;
  sstAndFeesMyr: number;
  preGatewayTotalMyr?: number;
  stripeFeePercent?: number;
  stripeFeeMyr?: number;
  grandTotalMyr: number;
  payableNowMyr: number;
  balanceDueMyr: number;
  depositPercent: number;
}

export interface Booking {
  id: string;
  pkgId: string; // references any item (pkg, tr, ht, tk)
  allotmentId?: string;
  client: string;
  email?: string;
  phone?: string;
  date: string;
  timeSlot?: string; // e.g. "09:00 AM", "02:00 PM"
  pax?: number;
  adults?: number;
  children?: number;
  infants?: number;
  originCountry?: string;
  durationDays?: number;
  optionName?: string;
  customisations?: BookingCustomisations;
  pricingBreakdown?: PricingBreakdown;
  total: number;
  commission: number;
  paymentPlan?: PaymentPlan;
  depositPercent?: number;
  depositAmountMyr?: number;
  balanceDueMyr?: number;
  arrangementNote?: string;
  status: 'CONFIRMED' | 'PENDING' | 'REQUEST_RECEIVED' | 'CONFIRMED_AWAITING_PAYMENT' | 'COMPLETED' | 'CANCELLED' | 'INVOICE_SENT' | 'PAID' | 'REJECTED';
  operationsStatus?: OperationsStatus;
  supplierName?: string;
  supplierRef?: string;
  operationsNotes?: string;
  confirmedAt?: string;
  unlockedAt?: string;
  unavailableReason?: string;
  voucherIssuedAt?: string;
  paymentStatus?: 'UNPAID' | 'PAID' | 'PARTIAL_DEPOSIT' | 'PENDING_STRIPE' | 'PENDING_BANK_TRANSFER' | 'CREDIT_CHARGED';
  paymentMethod?: 'stripe' | 'credit' | 'bank_transfer';
  currency?: 'INR' | 'MYR' | 'USD' | 'SGD' | 'GBP' | 'EUR' | 'AED' | 'AUD';
  xeRate?: number;
  chargedAmount?: number;
  chargedAmountInr?: number;
  stripeSessionId?: string;
  paymentLinkUrl?: string;
  stripeCheckoutUrl?: string;
  agentId: string | null; // null for direct customers
  createdAt: string;
  invoiceSentAt?: string;
  invoicePdfSentAt?: string;
  invoiceNumber?: string;
  invoiceTitle?: string;
  invoiceIssueDate?: string;
  invoiceDueDate?: string;
  invoiceDiscountMyr?: number;
  invoiceTaxMyr?: number;
  invoiceShowBankDetails?: boolean;
  paidAt?: string;
  paymentNotes?: string;
  invoiceMessage?: string;
  invoiceItems?: { desc: string; qty?: number; unitPrice?: number; amount: number }[];
  // Ticket validity & transferability
  instantVoucherIssued?: boolean;
  voucherValidUntil?: string;
  allowResale?: boolean;
  // Stripe 30-day payout safeguard & exception refund workflow
  paymentVerifiedBy?: 'stripe_api' | 'stripe_redirect' | 'admin_manual' | 'agent_credit';
  stripeSettledAt?: string;
  refundStatus?: 'NONE' | 'CREDIT_ISSUED' | 'PENDING_STRIPE_SETTLEMENT' | 'REFUNDED';
  stripeSettlementEta?: string;
  refundRequestedAt?: string;
  travelCreditCode?: string;
  travelCreditAmountMyr?: number;
  refundNote?: string;
  // External Supplier API fulfillment (GlobalTix API Connect v2 & future adapters)
  supplierProvider?: SupplierProviderId;
  supplierProductId?: string;
  supplierOptionId?: string;
  supplierTicketTypeId?: string;
  supplierBookingRef?: string;
  supplierReferenceNumber?: string;
  supplierReservationId?: string;
  supplierVoucherCode?: string;
  supplierVoucherUrl?: string;
  supplierTicketPdfUrl?: string;
  supplierQrData?: string;
  supplierRedemptionInfo?: string;
  supplierNetCostMyr?: number;
  gfkMarginMyr?: number;
  supplierFulfillmentStatus?: SupplierFulfillmentStatus;
  supplierFulfilledAt?: string;
  supplierErrorMessage?: string;
  supplierMode?: SupplierApiMode;
  supplierQuestionAnswers?: SupplierQuestionAnswer[];
  supplierCancellable?: boolean;
  supplierCancelledAt?: string;
  supplierCancellationReason?: string;
  supplierWebhookUpdatedAt?: string;
}

export interface Package {
  id: string;
  category: 'Packages' | 'Transport' | 'Attractions' | 'Food & Dining';
  title: string;
  destination: string;
  base_price: number;
  net_price: number;
  original_price?: number;
  duration_days: number;
  rating: number;
  reviews: number;
  image: string;
  mediaUrls?: string[];
  videoUrl?: string;
  tags: string[];
  description: string;
  itinerary?: DayItinerary[];
  instructions?: string;
  termsAndConditions?: string;
  importantInfo?: string;
  timings?: string;
  childPolicy?: string;
  childPrice?: number;
  featured?: boolean;
  trending?: boolean;
  requiresAvailabilityCheck?: boolean;
  validityDays?: number;
  allowResale?: boolean;
  viatorUrl?: string;
  tripadvisorUrl?: string;
}

export interface TransportRoute {
  id: string;
  name: string;
  image: string;
  mediaUrls?: string[];
  videoUrl?: string;
  rating?: number;
  reviews?: number;
  car: number;    // price for 1-3 Pax
  mpv: number;    // price for 4-5 Pax
  van7: number;   // price for 6-7 Pax
  van13: number;  // price for 8-13 Pax
  instructions?: string;
  termsAndConditions?: string;
  importantInfo?: string;
  timings?: string;
  childPolicy?: string;
  trending?: boolean;
  requiresAvailabilityCheck?: boolean;
  instantVoucher?: boolean;
  validityDays?: number;
  allowResale?: boolean;
  viatorUrl?: string;
  tripadvisorUrl?: string;
}

export interface Hotel {
  id: string;
  name: string;
  location?: string;
  image: string;
  mediaUrls?: string[];
  videoUrl?: string;
  rating?: number;
  reviews?: number;
  cat: '3-Star' | '4-Star' | '5-Star' | 'Resort' | 'Regional';
  price: number; // nightly rate
  originalPrice?: number;
  contractBadge?: string;
  roomCategories?: RoomCategory[];
  instructions?: string;
  termsAndConditions?: string;
  importantInfo?: string;
  timings?: string;
  childPolicy?: string;
  featuredContract?: boolean;
  trending?: boolean;
  viatorUrl?: string;
  tripadvisorUrl?: string;
}

export interface Ticket {
  id: string;
  name: string;
  category?: string;
  location?: string;
  image: string;
  mediaUrls?: string[];
  videoUrl?: string;
  rating?: number;
  reviews?: number;
  price: number;
  originalPrice?: number;
  info: string; // cancellation, etc.
  addInfo: string; // timings, slot info
  ticketCategories?: TicketCategory[];
  instructions?: string;
  termsAndConditions?: string;
  importantInfo?: string;
  timings?: string;
  childPolicy?: string;
  featured?: boolean;
  trending?: boolean;
  instantVoucher?: boolean;
  requiresAvailabilityCheck?: boolean;
  validityDays?: number; // 0 = fixed travel date/slot; 15 / 30 / 90 = open days from payment
  allowResale?: boolean;
  marketplaceEnabled?: boolean;
  getyourguideUrl?: string;
  klookUrl?: string;
  viatorUrl?: string;
  tripadvisorUrl?: string;
  // External Supplier API linkage (GlobalTix API Connect v2)
  supplierProvider?: SupplierProviderId;
  supplierProductId?: string;
  supplierOptionId?: string;
  supplierTicketTypeId?: string;
  supplierCountryCode?: string;
  wholesaleNetMyr?: number;
  supplierCurrency?: string;
  markupOverrideB2cPct?: number;
  markupOverrideB2bPct?: number;
  dynamicPricingEnabled?: boolean;
  instantApiFulfillment?: boolean;
  isCancellable?: boolean;
  redemptionMethod?: 'DIRECT_QR' | 'PDF_VOUCHER';
  questionList?: SupplierQuestionField[];
  lastSyncedAt?: string;
  supplierPublished?: boolean;
}

export type ServiceHierarchyKey =
  | 'attractions'
  | 'hotels'
  | 'transfers'
  | 'dining'
  | 'packages'
  | 'flights'
  | 'payments';

export interface EmailHierarchyRule {
  key: ServiceHierarchyKey;
  priority: number;
  label: string;
  description: string;
  primaryEmail: string;
  ccEmail?: string;
  enabled: boolean;
  sendCustomerCopy: boolean;
  ccBillingDesk: boolean;
}

export type TransactionalEmailTemplateId =
  | 'booking_confirmation'
  | 'voucher_confirmation'
  | 'invoice_dispatch'
  | 'flight_inquiry'
  | 'booking_cancelled';

export interface TransactionalEmailTemplateConfig {
  id: TransactionalEmailTemplateId;
  name: string;
  description: string;
  subjectTemplate: string;
  heading: string;
  badgeText: string;
  accentColor: string;
  headerBgColor: string;
  introText: string;
  bodyText: string;
  highlightBoxTitle: string;
  highlightBoxText: string;
  ctaLabel: string;
  footerText: string;
  showLogo: boolean;
  showSummaryCard: boolean;
  editorMode: 'visual' | 'html';
  customHtml?: string;
}

export interface Allotment {
  id: string;
  itemId: string; // references package / transport / hotel / ticket ID
  pkgId?: string; // backwards-compatible alias saved by AdminPortal
  itemName?: string; // helpful reference
  date: string; // YYYY-MM-DD
  timeSlot: string; // e.g., "10:00 AM", "02:00 PM"
  totalSlots: number; // capacity allotted
  bookedSlots: number; // quantity currently booked
}

export interface Review {
  id: string;
  itemId: string;
  author: string;
  rating: number;
  content: string;
  createdAt: string;
  reply?: string; // Admin reply
}

export interface CustomerMediaItem {
  id: string;
  type: 'photo' | 'video';
  url: string;
  posterUrl?: string;
  customerName: string;
  location: string;
  experienceTitle: string;
  caption: string;
  rating: number;
  date: string;
}

export interface SocialMediaChannel {
  id: string;
  platform: 'Instagram' | 'TikTok' | 'YouTube' | 'Facebook' | 'WhatsApp' | 'X' | 'RED';
  handle: string;
  url: string;
  followers: string;
  highlightText: string;
  enabled: boolean;
}

export interface OtaPartner {
  id: string;
  name: string;
  logoUrl?: string;
  roleBadge: string;
  description: string;
  rating: string;
  reviewsCount: string;
  accentColor: string;
  url?: string;
  verified: boolean;
  perks?: string[];
  ctaLabel?: string;
}

export interface PartnerLogoItem {
  id: string;
  category: 'hotel' | 'supplier' | 'flight' | 'ota' | 'transport';
  name: string;
  logoUrl: string;
  subtitle: string;
  badgeText: string;
  accentColor?: string;
  verified?: boolean;
}

export interface AvailableFlight {
  id: string;
  flightNumber: string;
  airline: string;
  originCode: string;
  originCity: string;
  destinationCode: string;
  destinationCity: string;
  departureDate: string;
  departureTime: string;
  arrivalTime: string;
  tripTitle?: string;
  status: 'SCHEDULED' | 'ON TIME' | 'BOARDING' | 'LIMITED SEATS' | 'DELAYED' | 'DEPARTED';
  seatsAvailable: number;
  farePerPax: number;
  cabinClass?: string;
  baggage?: string;
  notes?: string;
}

export interface FlightInquiry {
  id: string;
  airline: string;
  flightCode?: string;
  origin: string;
  destination: string;
  departureDate: string;
  pax: number;
  inquiryType: 'fare_quote' | 'schedule_baggage' | 'group_booking' | 'general_flight';
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  notes?: string;
  targetEmail: string;
  status: 'NEW' | 'QUOTED' | 'CLOSED';
  createdAt: string;
}

export interface PackagePoster {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  tag?: string;
  imageUrl: string;
  destination: string;
  priceLabel: string;
  validUntil?: string;
  linkedPackageId?: string;
}

export interface GlobalSettings {
  id: string;
  logoUrl: string;
  invoiceLogoUrl?: string;
  logoScale?: number;
  logoPadding?: number;
  logoRounded?: string;
  logoFit?: string;
  logoHeight?: number;
  logoAlign?: string;
  showBrandText?: boolean;
  heroVideoUrl: string;
  featuredVideoEmbedUrl?: string;
  heroVideoSource?: 'upload' | 'url';
  heroVideoFileName?: string;
  heroFallbackImage?: string;
  heroBgColor: string;
  heroOverlayOpacity?: number;
  heroBadgeText?: string;
  heroTitleLine1?: string;
  heroTitleLine2?: string;
  heroSubtitle?: string;
  heroHeadline?: string;
  heroSubheadline?: string;
  heroPrimaryCta?: string;
  mediaPresentationStyle?: 'sliding' | 'carousel' | 'bento' | 'stories';
  mediaAnimationSpeed?: 'slow' | 'normal' | 'fast';
  mediaSlideDirection?: 'left' | 'right';
  customerGalleryStyle?: string;
  customerGallerySpeed?: string;
  partnerAnimationStyle?: 'grid' | 'sliding';
  hotelContractsStyle?: 'grid' | 'sliding';
  hotelContractsTitle?: string;
  hotelContractsSubtitle?: string;
  // Live Video Sequenced Partnership Broadcast Reel settings
  partnerReelStyle?: 'live-video-sequence' | 'triple-cinema-stream' | 'spotlight-stage';
  partnerReelStageDuration?: number; // seconds per stage before transitioning to next stage
  partnerReelBgVideoUrl?: string;
  partnerReelAutoPlay?: boolean;
  partnerReelShowHud?: boolean;
  partnerReelTitle?: string;
  partnerReelSubtitle?: string;
  hotelPartnerLogos?: PartnerLogoItem[];
  flightPartnerLogos?: PartnerLogoItem[];
  customerMedia?: CustomerMediaItem[];
  socialChannels?: SocialMediaChannel[];
  otaPartners?: OtaPartner[];
  otaSectionTitle?: string;
  otaSectionSubtitle?: string;
  availableFlights?: AvailableFlight[];
  packagePosters?: PackagePoster[];
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string;
  invoiceMessage?: string;
  bankAccountName?: string;
  bankPartner?: string;
  bankAccountNumber?: string;
  invoiceTemplate?: string;
  customInvoiceHtml?: string;
  accountsEmail?: string;
  bookingEmail?: string;
  flightsEmail?: string;
  emailHierarchyRouting?: Partial<Record<ServiceHierarchyKey, EmailHierarchyRule>>;
  emailTemplates?: Partial<Record<TransactionalEmailTemplateId, TransactionalEmailTemplateConfig>>;
  bookingEmailToken?: string;
  accountsEmailToken?: string;
  partnerMarqueeEnabled?: boolean;
  partnerMarqueeDirection?: 'left' | 'right';
  partnerMarqueeSpeed?: 'slow' | 'normal' | 'fast';
  partnerMarqueeLogos?: PartnerLogoItem[];
  voucherDisplayMode?: 'payment_only' | 'homepage' | 'both' | 'hidden';
  fxMarkupInr?: number;
  fxMarkupPercent?: number;
  fxIntlMarkupPercent?: number;
  fxRefreshSeconds?: number;
  fxUseManualRate?: boolean;
  fxManualRateOverride?: number;
  stripeFeePercent?: number;
  stripeGrossUpEnabled?: boolean;
  stripePayoutWaitDays?: number;
  cancellationPolicyHeadline?: string;
  invoiceConfig?: InvoiceTemplateConfig;
  supplierApiConfig?: SupplierApiConfig;
}

export interface InvoiceTemplateConfig {
  companyLegalName?: string;
  companyRegNo?: string;
  companyTaxId?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyEmail?: string;
  companyWebsite?: string;
  accentHex?: string;
  proformaLabel?: string;
  taxInvoiceLabel?: string;
  paidReceiptLabel?: string;
  signatoryName?: string;
  signatoryTitle?: string;
  footerLegalText?: string;
  showLogo?: boolean;
  showTaxBreakdown?: boolean;
  showBankDetails?: boolean;
  showPaymentLink?: boolean;
  showPaidStamp?: boolean;
}

