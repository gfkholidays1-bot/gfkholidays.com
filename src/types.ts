export interface DayItinerary {
  day: number;
  title: string;
  activities: string;
}

export type PublishStatus = 'draft' | 'published';

export type OtaPlatformId =
  | 'getyourguide'
  | 'viator'
  | 'tripadvisor'
  | 'klook'
  | 'tripcom';

export interface DestinationSpotlight {
  id: string;
  name: string;
  region?: string;
  subtitle?: string;
  imageUrl: string;
  startingPriceRm?: number;
  filterDestination: string;
  enabled?: boolean;
}

export interface ServiceOption {
  id?: string;
  name: string;
  price: number; // Adult / unit price (MYR)
  childPrice?: number; // Child price (MYR)
  originalPrice?: number; // Strike-through MSRP (MYR) for auto -X% discount badge
  durationLabel?: string; // e.g. "20 minutes", "2 hours", "Full Day"
  location?: string; // e.g. "118 Mall", "KLIA Terminal 1"
  operatingHours?: string; // e.g. "10:00 - 22:00"
  spotsLeft?: number | null; // Optional scarcity badge ("Only N spots left")
  reservePolicy?: string; // e.g. "Reserve now and pay later"
  cancellationPolicy?: string; // e.g. "Cancel for free up to 24 hours before"
  description?: string;
  pax?: number; // Room occupancy (Hotels) / Max pax (Transfers)
  vehicleKey?: 'car' | 'mpv' | 'van7' | 'van13';
}

export interface RoomCategory extends ServiceOption {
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

export interface TicketCategory extends ServiceOption {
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
  stripePaymentIntentId?: string;
  paymentMode?: 'sandbox' | 'live';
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
  packageOptions?: ServiceOption[];
  publishStatus?: PublishStatus;
  productLanguage?: string;
  productTypeCategory?: string;
  referenceCode?: string;
  keywords?: string[];
  guideInfo?: string;
  meetingInstructions?: string;
  subtitle?: string;
  highlights?: string[];
  inclusions?: string[];
  exclusions?: string[];
  meetingPoint?: string;
  durationLabel?: string;
  cancellationPolicy?: string;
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
  bestTime?: string;
  marketplaceEnabled?: boolean;
  listedOtas?: OtaPlatformId[];
  getyourguideUrl?: string;
  klookUrl?: string;
  viatorUrl?: string;
  tripadvisorUrl?: string;
  tripcomUrl?: string;
}

export interface TransportRoute {
  id: string;
  name: string;
  location?: string;
  image: string;
  mediaUrls?: string[];
  videoUrl?: string;
  rating?: number;
  reviews?: number;
  car: number;    // price for 1-3 Pax
  mpv: number;    // price for 4-5 Pax
  van7: number;   // price for 6-7 Pax
  van13: number;  // price for 8-13 Pax
  childPrice?: number;
  originalPrice?: number;
  transferOptions?: ServiceOption[];
  publishStatus?: PublishStatus;
  productLanguage?: string;
  productTypeCategory?: string;
  referenceCode?: string;
  keywords?: string[];
  guideInfo?: string;
  meetingInstructions?: string;
  subtitle?: string;
  description?: string;
  highlights?: string[];
  inclusions?: string[];
  exclusions?: string[];
  meetingPoint?: string;
  durationLabel?: string;
  cancellationPolicy?: string;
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
  bestTime?: string;
  marketplaceEnabled?: boolean;
  listedOtas?: OtaPlatformId[];
  getyourguideUrl?: string;
  klookUrl?: string;
  viatorUrl?: string;
  tripadvisorUrl?: string;
  tripcomUrl?: string;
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
  childPrice?: number;
  originalPrice?: number;
  contractBadge?: string;
  publishStatus?: PublishStatus;
  productLanguage?: string;
  productTypeCategory?: string;
  referenceCode?: string;
  keywords?: string[];
  guideInfo?: string;
  meetingInstructions?: string;
  subtitle?: string;
  description?: string;
  highlights?: string[];
  inclusions?: string[];
  exclusions?: string[];
  meetingPoint?: string;
  durationLabel?: string;
  cancellationPolicy?: string;
  roomCategories?: RoomCategory[];
  instructions?: string;
  termsAndConditions?: string;
  importantInfo?: string;
  timings?: string;
  childPolicy?: string;
  featuredContract?: boolean;
  trending?: boolean;
  bestTime?: string;
  marketplaceEnabled?: boolean;
  listedOtas?: OtaPlatformId[];
  getyourguideUrl?: string;
  klookUrl?: string;
  viatorUrl?: string;
  tripadvisorUrl?: string;
  tripcomUrl?: string;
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
  childPrice?: number;
  originalPrice?: number;
  publishStatus?: PublishStatus;
  productLanguage?: string;
  productTypeCategory?: string;
  referenceCode?: string;
  keywords?: string[];
  guideInfo?: string;
  meetingInstructions?: string;
  subtitle?: string;
  description?: string;
  highlights?: string[];
  inclusions?: string[];
  exclusions?: string[];
  meetingPoint?: string;
  durationLabel?: string;
  cancellationPolicy?: string;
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
  bestTime?: string;
  marketplaceEnabled?: boolean;
  listedOtas?: OtaPlatformId[];
  getyourguideUrl?: string;
  klookUrl?: string;
  viatorUrl?: string;
  tripadvisorUrl?: string;
  tripcomUrl?: string;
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

export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export type ReviewProductType = 'package' | 'ticket' | 'hotel' | 'transport' | 'general';
export type ReviewSource = 'customer_web' | 'verified_booking' | 'admin_import';

export interface CustomerReview {
  id: string;
  productId: string;
  productTitle?: string;
  productType?: ReviewProductType;
  userName: string;
  country?: string;
  rating: number;
  title?: string;
  comment: string;
  date: string;
  createdAt: string;
  status: ReviewStatus;
  verifiedBooking: boolean;
  purchaseVerified?: boolean;
  verifiedBookingId?: string;
  bookingRef?: string;
  source?: ReviewSource;
  featured?: boolean;
  avatar?: string;
  adminReply?: string;
  adminRepliedAt?: string;
  moderatedBy?: string;
  moderatedAt?: string;
}

export type Review = CustomerReview;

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
  enabled?: boolean;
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
  enabled?: boolean;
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
  destinationSpotlights?: DestinationSpotlight[];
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
  bookingLanguages?: BookingLanguageOption[];
  loaderConfig?: GfkLoaderConfig;
  siteCopy?: SiteCopyOverrides;
  helpCenterConfig?: HelpCenterConfig;
  smartSearchConfig?: SmartSearchConfig;
  headingAnimations?: HeadingAnimationsConfig;
  serviceModules?: ServiceModuleSetting[];
}

export type HeadingAnimationPreset = 'energetic' | 'minimal' | 'festive' | 'static';
export type HeadingAnimationSpeed = 'gentle' | 'normal' | 'lively';
export type HeadingMotionStyle =
  | 'auto'
  | 'bounce'
  | 'float'
  | 'pulse'
  | 'slide'
  | 'swing'
  | 'static';
export type HeadingColorTheme =
  | 'ocean_cobalt'
  | 'sunset_coral'
  | 'emerald_lagoon'
  | 'royal_violet'
  | 'obsidian_gold'
  | 'custom';
export type HeadingPoseId =
  | 'fire_glow'
  | 'color_wave'
  | 'tickets_hi'
  | 'tickets_jumping'
  | 'hotel_checkin'
  | 'hotel_sleeping'
  | 'hotel_bellhop'
  | 'transfer_running'
  | 'transfer_car'
  | 'transfer_van'
  | 'seasonal_cycle'
  | 'seasonal_palm'
  | 'flight_boarding'
  | 'flight_soaring'
  | 'visa_thankyou'
  | 'visa_stamp'
  | 'explorer_map'
  | 'explorer_camera'
  | 'dining_cruise'
  | 'dining_cloche'
  | 'none';

export interface HeadingAnimationItemConfig {
  enabled: boolean;
  pose: HeadingPoseId;
  characterPosition?: 'front' | 'end';
  motionStyle?: HeadingMotionStyle;
  colorAnimation?: boolean;
  colorTheme?: HeadingColorTheme;
  customColorFrom?: string;
  customColorTo?: string;
  bubbleText?: string;
  showFire?: boolean;
  firePosition?: 'below' | 'behind';
}

export interface HeadingAnimationsConfig {
  enabled: boolean;
  preset: HeadingAnimationPreset;
  speed: HeadingAnimationSpeed;
  scrollPlaneEnabled: boolean;
  scrollPlaneScope: 'mobile_only' | 'all_devices' | 'desktop_only' | 'off';
  bubblesClearedV2?: boolean;
  desktopPlaneEnabledV2?: boolean;
  sections: Record<string, HeadingAnimationItemConfig>;
}

export interface ServiceModuleSetting {
  key: string;
  label: string;
  subtitle?: string;
  route?: string;
  visible: boolean;
  bookable: boolean;
  comingSoonNote?: string;
  isCustom?: boolean;
  accentColor?: string;
}

export type VisaProcessingType = 'mdac' | 'evisa' | 'sticker' | 'transit' | 'outbound';

export interface VisaPackage {
  id: string;
  title: string;
  country: string;
  visaType: VisaProcessingType;
  processingDays: string;
  validityLabel: string;
  feeMyr: number;
  originalFeeMyr?: number;
  subtitle?: string;
  description: string;
  requiredDocuments: string[];
  inclusions?: string[];
  notes?: string;
  instantAssist?: boolean;
  featured?: boolean;
  publishStatus?: PublishStatus;
}

export type VisaApplicationStatus = 'NEW' | 'DOCS_REVIEW' | 'SUBMITTED' | 'APPROVED' | 'CLOSED';

export interface VisaApplication {
  id: string;
  visaId: string;
  visaTitle: string;
  country: string;
  mode: 'direct_apply' | 'inquiry';
  applicantName: string;
  applicantEmail: string;
  applicantPhone: string;
  nationality: string;
  passportNumber?: string;
  travelDate: string;
  applicantsCount: number;
  totalFeeMyr: number;
  notes?: string;
  status: VisaApplicationStatus;
  adminNotes?: string;
  createdAt: string;
}

export interface SmartSearchConfig {
  mode: 'catalog_only' | 'auto';
  voiceSearchEnabled?: boolean;
  brandBadgeLabel?: string;
  defaultSummaryTemplate?: string;
  packagesTemplate?: string;
  ticketsTemplate?: string;
  hotelsTemplate?: string;
  transfersTemplate?: string;
  flightsTemplate?: string;
  fallbackTemplate?: string;
  quickPrompts?: string[];
}

export interface BookingLanguageOption {
  id: string;
  code: string;
  label: string;
  region?: string;
  enabled: boolean;
}

export type GfkLoaderStyle =
  | 'breathing_glow'
  | 'ambient_pulse'
  | 'orbit_halo'
  | 'minimal_shimmer';

export interface GfkLoaderConfig {
  enabled: boolean;
  style: GfkLoaderStyle;
  glowColor: string;
  tagline: string;
}

export interface SiteCopyOverrides {
  brandName?: string;
  brandSubline?: string;
  navPackages?: string;
  navTickets?: string;
  navHotels?: string;
  navTransport?: string;
  navFlights?: string;
  navVisa?: string;
  navMyBookings?: string;
  navHelpCenter?: string;
  productCheckAvailabilityCta?: string;
  productContinueCheckoutCta?: string;
  productHighlightsHeading?: string;
  productDescriptionHeading?: string;
  productIncludesHeading?: string;
  productExcludesHeading?: string;
  productImportantInfoHeading?: string;
  productMeetingPointHeading?: string;
  productReviewsHeading?: string;
  checkoutStep1Title?: string;
  checkoutStep1Subtitle?: string;
  checkoutStep2Title?: string;
  checkoutStep3Title?: string;
  checkoutConfirmCta?: string;
  myBookingsTitle?: string;
  myBookingsSubtitle?: string;
  myBookingsGateTitle?: string;
  myBookingsGateSubtitle?: string;
  reviewsVerifiedNotice?: string;
  helpCenterTitle?: string;
  helpCenterSubtitle?: string;
  footerTagline?: string;
  companyAddress?: string;
  modeTogglePrimary?: string;
  modeToggleSecondary?: string;
  discoverCtaLabel?: string;
  discoverDestinationLabel?: string;
  discoverOriginLabel?: string;
  discoverLengthLabel?: string;
  discoverTravellersLabel?: string;
}

export interface HelpCenterConfig {
  headline: string;
  subtitle: string;
  whatsappNumber: string;
  supportEmail: string;
  supportPhone: string;
  workingHours: string;
  emergencyNote?: string;
}

export type HelpArticleCategory =
  | 'Bookings & Vouchers'
  | 'Payments & Refunds'
  | 'Attraction Tickets'
  | 'Hotels & Packages'
  | 'Airport Transfers'
  | 'General Support';

export interface HelpArticle {
  id: string;
  category: HelpArticleCategory;
  question: string;
  answer: string;
  sortOrder: number;
  published: boolean;
  updatedAt?: string;
}

export type SupportTicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';

export interface SupportTicket {
  id: string;
  ticketCode: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  bookingRef?: string;
  bookingMatched?: boolean;
  category: string;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  adminReply?: string;
  repliedAt?: string;
  repliedBy?: string;
  createdAt: string;
  updatedAt?: string;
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

