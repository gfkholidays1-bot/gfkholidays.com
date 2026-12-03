import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  Flame,
  Globe2,
  Info,
  Plus,
  Save,
  Trash2,
  X
} from 'lucide-react';
import { DayItinerary, OtaPlatformId, PublishStatus, ServiceOption } from '../types';
import {
  ALL_OTA_IDS,
  SUPPORTED_OTAS,
  getServiceListedOtas
} from '../lib/ota';
import {
  AdminServiceKind,
  getServiceOptionsList,
  sanitizeServiceOptionsForSave,
  WIZARD_PRODUCT_CATEGORIES,
  WIZARD_PRODUCT_LANGUAGES
} from '../lib/catalogOptions';
import CatalogPhotoManager from './CatalogPhotoManager';
import AdminOptionsBuilder from './AdminOptionsBuilder';

interface AdminProductWizardProps {
  mode: 'create' | 'edit';
  initialKind: AdminServiceKind;
  initialItem?: any;
  imageMap: Record<string, string>;
  onSave: (result: {
    kind: AdminServiceKind;
    item: any;
    exitAfterSave: boolean;
  }) => void;
  onDelete?: (kind: AdminServiceKind, id: string) => void;
  onCancel: () => void;
  onToast: (msg: string) => void;
}

type WizardStepId =
  | 'category'
  | 'title'
  | 'descriptions'
  | 'locations'
  | 'keywords'
  | 'inclusions'
  | 'guide'
  | 'extra'
  | 'photos'
  | 'ota'
  | 'options';

const ACTIVITY_TC_PRESETS = [
  {
    label: 'Strict No-Cancellation',
    text: 'Strict No-Cancellation Policy once payment is completed. No refunds, date changes, or name transfers permitted.'
  },
  {
    label: 'Availability Check First',
    text: 'Availability is verified with the hotel/attraction partner BEFORE you pay. Submit RM 0 inquiry first; once confirmed, complete checkout via your direct link.'
  },
  {
    label: 'Package 30% Deposit',
    text: 'Reserve with 30% deposit upon booking; remaining 70% balance is due prior to travel date. Strict No-Cancellation once confirmed.'
  },
  {
    label: 'Instant Open QR Pass',
    text: 'Instant E-Voucher issued immediately upon payment. Valid during operating hours within the stated open-validity window.'
  }
];

function joinLines(val: any): string {
  return Array.isArray(val) ? val.filter(Boolean).join('\n') : '';
}

function parseLines(text: string): string[] | undefined {
  const arr = text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  return arr.length > 0 ? arr : undefined;
}

function prefixForKind(kind: AdminServiceKind): string {
  return kind === 'packages'
    ? 'pkg'
    : kind === 'hotels'
    ? 'ht'
    : kind === 'transport'
    ? 'tr'
    : 'tk';
}

function defaultIdForKind(kind: AdminServiceKind): string {
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefixForKind(kind)}-${Date.now()}-${rand}`;
}

function defaultCategoryForKind(kind: AdminServiceKind): string {
  if (kind === 'packages') return 'Tour';
  if (kind === 'hotels') return 'Hotel & Resort Stay';
  if (kind === 'transport') return 'Private Transfer & Vehicle';
  return 'Entry ticket';
}

export default function AdminProductWizard({
  mode,
  initialKind,
  initialItem,
  imageMap,
  onSave,
  onDelete,
  onCancel,
  onToast
}: AdminProductWizardProps) {
  const [kind, setKind] = useState<AdminServiceKind>(initialKind);
  const [onboardingStep, setOnboardingStep] = useState<1 | 2 | 3>(mode === 'create' ? 1 : 3);

  // Publishing & Onboarding Metadata
  const [publishStatus, setPublishStatus] = useState<PublishStatus>(
    initialItem?.publishStatus === 'draft' ? 'draft' : 'published'
  );
  const [productLanguage, setProductLanguage] = useState<string>(
    initialItem?.productLanguage || 'English'
  );
  const [productTypeCategory, setProductTypeCategory] = useState<string>(
    initialItem?.productTypeCategory || defaultCategoryForKind(initialKind)
  );

  // Core Identity & Title
  const [itemId, setItemId] = useState<string>(initialItem?.id || defaultIdForKind(initialKind));
  const [title, setTitle] = useState<string>(
    initialItem?.title || initialItem?.name || ''
  );
  const [subtitle, setSubtitle] = useState<string>(initialItem?.subtitle || '');
  const [referenceCode, setReferenceCode] = useState<string>(
    initialItem?.referenceCode || ''
  );
  const [location, setLocation] = useState<string>(
    initialItem?.destination || initialItem?.location || ''
  );
  const [meetingPoint, setMeetingPoint] = useState<string>(
    initialItem?.meetingPoint || ''
  );
  const [keywordsText, setKeywordsText] = useState<string>(
    Array.isArray(initialItem?.keywords)
      ? initialItem.keywords.join(', ')
      : Array.isArray(initialItem?.tags)
      ? initialItem.tags.join(', ')
      : ''
  );

  // Descriptions & Highlights
  const [description, setDescription] = useState<string>(
    initialItem?.description || ''
  );
  const [bestTime, setBestTime] = useState<string>(initialItem?.bestTime || '');
  const [highlightsText, setHighlightsText] = useState<string>(
    joinLines(initialItem?.highlights)
  );
  const [inclusionsText, setInclusionsText] = useState<string>(
    joinLines(initialItem?.inclusions)
  );
  const [exclusionsText, setExclusionsText] = useState<string>(
    joinLines(initialItem?.exclusions)
  );

  // Pricing & Type-specific fields
  const [adultPrice, setAdultPrice] = useState<number>(
    Number(initialItem?.base_price ?? initialItem?.price ?? initialItem?.car ?? 0) || 0
  );
  const [childPrice, setChildPrice] = useState<string>(
    initialItem?.childPrice !== undefined && initialItem?.childPrice !== null
      ? String(initialItem.childPrice)
      : ''
  );
  const [originalPrice, setOriginalPrice] = useState<string>(
    initialItem?.originalPrice ?? initialItem?.original_price
      ? String(initialItem?.originalPrice ?? initialItem?.original_price)
      : ''
  );
  const [netPrice, setNetPrice] = useState<number>(Number(initialItem?.net_price || 0));
  const [durationDays, setDurationDays] = useState<number>(
    Number(initialItem?.duration_days || initialItem?.days || 3) || 3
  );
  const [pkgCategory, setPkgCategory] = useState<string>(
    initialItem?.category || 'Packages'
  );
  const [hotelClass, setHotelClass] = useState<string>(
    initialItem?.cat || initialItem?.category || '4-Star'
  );
  const [carPrice, setCarPrice] = useState<number>(Number(initialItem?.car || 0));
  const [mpvPrice, setMpvPrice] = useState<number>(Number(initialItem?.mpv || 0));
  const [van7Price, setVan7Price] = useState<number>(Number(initialItem?.van7 || 0));
  const [van13Price, setVan13Price] = useState<number>(Number(initialItem?.van13 || 0));
  const [itinerary, setItinerary] = useState<DayItinerary[]>(
    Array.isArray(initialItem?.itinerary) ? initialItem.itinerary : []
  );

  // Guide / Meeting / Redemption / Fulfillment
  const [durationLabel, setDurationLabel] = useState<string>(
    initialItem?.durationLabel || ''
  );
  const [timings, setTimings] = useState<string>(
    initialItem?.timings || initialItem?.addInfo || ''
  );
  const [guideInfo, setGuideInfo] = useState<string>(initialItem?.guideInfo || '');
  const [instructions, setInstructions] = useState<string>(
    initialItem?.instructions || ''
  );
  const [importantInfo, setImportantInfo] = useState<string>(
    initialItem?.importantInfo || ''
  );
  const [infoSummary, setInfoSummary] = useState<string>(initialItem?.info || '');
  const [cancellationPolicy, setCancellationPolicy] = useState<string>(
    initialItem?.cancellationPolicy || ''
  );
  const [childPolicy, setChildPolicy] = useState<string>(initialItem?.childPolicy || '');
  const [termsAndConditions, setTermsAndConditions] = useState<string>(
    initialItem?.termsAndConditions || ''
  );
  const [videoUrl, setVideoUrl] = useState<string>(initialItem?.videoUrl || '');

  // Flags & Fulfillment
  const [trending, setTrending] = useState<boolean>(Boolean(initialItem?.trending));
  const [instantVoucher, setInstantVoucher] = useState<boolean>(
    initialItem?.instantVoucher !== false && !initialItem?.requiresAvailabilityCheck
  );
  const [requiresAvailabilityCheck, setRequiresAvailabilityCheck] = useState<boolean>(
    Boolean(initialItem?.requiresAvailabilityCheck)
  );
  const [validityDays, setValidityDays] = useState<number>(
    Number(initialItem?.validityDays) || 0
  );
  const [allowResale, setAllowResale] = useState<boolean>(Boolean(initialItem?.allowResale));
  // Per-service OTA distribution (0, 1, multiple, or all 5 OTAs)
  const [listedOtas, setListedOtas] = useState<OtaPlatformId[]>(() =>
    getServiceListedOtas(initialItem)
  );
  const [gygUrl, setGygUrl] = useState<string>(initialItem?.getyourguideUrl || '');
  const [viatorUrl, setViatorUrl] = useState<string>(initialItem?.viatorUrl || '');
  const [tripadvisorUrl, setTripadvisorUrl] = useState<string>(
    initialItem?.tripadvisorUrl || ''
  );
  const [klookUrl, setKlookUrl] = useState<string>(initialItem?.klookUrl || '');
  const [tripcomUrl, setTripcomUrl] = useState<string>(initialItem?.tripcomUrl || '');

  const toggleOtaPlatform = (otaId: OtaPlatformId) => {
    setListedOtas((prev) =>
      prev.includes(otaId) ? prev.filter((id) => id !== otaId) : [...prev, otaId]
    );
  };

  const allOtasSelected = ALL_OTA_IDS.every((id) => listedOtas.includes(id));
  const toggleAllOtas = () => {
    setListedOtas(allOtasSelected ? [] : [...ALL_OTA_IDS]);
  };

  // Photos
  const [coverImage, setCoverImage] = useState<string>(
    initialItem?.image || initialItem?.imageUrl || ''
  );
  const [galleryImages, setGalleryImages] = useState<string[]>(
    Array.isArray(initialItem?.mediaUrls) ? initialItem.mediaUrls.filter(Boolean) : []
  );

  // Unified Bookable Options (for ALL 4 service types, deep-cloned to avoid cross-item mutation)
  const [options, setOptions] = useState<ServiceOption[]>(() =>
    getServiceOptionsList(initialItem, initialKind).map((o) => ({ ...o }))
  );

  // Left-Rail Stepper Navigation
  const [activeStep, setActiveStep] = useState<WizardStepId>('title');
  const [mainGroupOpen, setMainGroupOpen] = useState<boolean>(true);
  const [inclusionsGroupOpen, setInclusionsGroupOpen] = useState<boolean>(true);
  const [guideGroupOpen, setGuideGroupOpen] = useState<boolean>(true);
  const [validationError, setValidationError] = useState<string>('');

  const stepOrder: WizardStepId[] = [
    'category',
    'title',
    'descriptions',
    'locations',
    'keywords',
    'inclusions',
    'guide',
    'extra',
    'photos',
    'ota',
    'options'
  ];

  const completionMetrics = useMemo(() => {
    const hasTitle = title.trim().length >= 3;
    const hasDesc = description.trim().length >= 10 || subtitle.trim().length >= 5;
    const hasLoc = location.trim().length >= 2 || meetingPoint.trim().length >= 2;
    const hasPrice =
      Number(adultPrice) > 0 ||
      options.some((o) => Number(o.price) > 0) ||
      (kind === 'transport' && (carPrice > 0 || mpvPrice > 0 || van7Price > 0));
    const hasInclusions =
      inclusionsText.trim().length > 0 || highlightsText.trim().length > 0;
    const hasGuide =
      timings.trim().length > 0 ||
      instructions.trim().length > 0 ||
      cancellationPolicy.trim().length > 0;
    const hasExtra =
      termsAndConditions.trim().length > 0 || importantInfo.trim().length > 0;
    const hasPhotos = coverImage.trim().length > 0 || galleryImages.length > 0;
    const hasOptions = options.length > 0;

    const checks = [
      true, // product category
      hasTitle,
      hasDesc,
      hasLoc,
      hasPrice,
      hasInclusions,
      hasGuide,
      hasExtra,
      hasPhotos,
      hasOptions
    ];
    const pct = Math.round((checks.filter(Boolean).length / checks.length) * 100);
    return {
      pct,
      category: true,
      title: hasTitle,
      descriptions: hasDesc,
      locations: hasLoc,
      keywords: hasPrice,
      inclusions: hasInclusions,
      guide: hasGuide,
      extra: hasExtra,
      photos: hasPhotos,
      options: hasOptions
    };
  }, [
    title,
    description,
    subtitle,
    location,
    meetingPoint,
    adultPrice,
    options,
    kind,
    carPrice,
    mpvPrice,
    van7Price,
    inclusionsText,
    highlightsText,
    timings,
    instructions,
    cancellationPolicy,
    termsAndConditions,
    importantInfo,
    coverImage,
    galleryImages
  ]);

  const photoScope: 'packages' | 'attractions' | 'tours' | 'hotels' =
    kind === 'packages'
      ? 'packages'
      : kind === 'hotels'
      ? 'hotels'
      : kind === 'transport'
      ? 'tours'
      : 'attractions';

  const fallbackPhotoKey =
    kind === 'packages'
      ? 'kl'
      : kind === 'hotels'
      ? 'hotel'
      : kind === 'transport'
      ? 'transfer'
      : 'petronas';

  const buildPayloadItem = (nextStatus: PublishStatus): any => {
    const cleanOptions = sanitizeServiceOptionsForSave(options, kind);
    const derivedLowestPrice = cleanOptions
      .map((o) => Number(o.price) || 0)
      .filter((n) => n > 0)
      .sort((a, b) => a - b)[0];

    const effectiveAdultPrice =
      Number(adultPrice) > 0 ? Number(adultPrice) : derivedLowestPrice || 0;
    const parsedChild =
      childPrice.trim() !== '' && Number(childPrice) >= 0
        ? Number(childPrice)
        : undefined;
    const parsedOriginal =
      originalPrice.trim() !== '' && Number(originalPrice) > effectiveAdultPrice
        ? Number(originalPrice)
        : undefined;

    const keywordArr = keywordsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const expectedPrefix = prefixForKind(kind);
    const effectiveId =
      mode === 'create' && !String(itemId || '').startsWith(`${expectedPrefix}-`)
        ? defaultIdForKind(kind)
        : itemId;
    if (effectiveId !== itemId) {
      setItemId(effectiveId);
    }

    const sharedMeta: Record<string, any> = {
      ...(initialItem || {}),
      id: effectiveId,
      publishStatus: nextStatus,
      productLanguage,
      productTypeCategory,
      ...(referenceCode.trim() ? { referenceCode: referenceCode.trim() } : {}),
      ...(keywordArr.length > 0 ? { keywords: keywordArr } : {}),
      subtitle: subtitle.trim() || undefined,
      description: description.trim() || undefined,
      bestTime: bestTime.trim() || undefined,
      durationLabel: durationLabel.trim() || undefined,
      meetingPoint: meetingPoint.trim() || undefined,
      cancellationPolicy: cancellationPolicy.trim() || undefined,
      highlights: parseLines(highlightsText),
      inclusions: parseLines(inclusionsText),
      exclusions: parseLines(exclusionsText),
      guideInfo: guideInfo.trim() || undefined,
      importantInfo: importantInfo.trim() || undefined,
      termsAndConditions: termsAndConditions.trim() || undefined,
      instructions: instructions.trim() || undefined,
      timings: timings.trim() || undefined,
      childPolicy: childPolicy.trim() || undefined,
      ...(parsedChild !== undefined ? { childPrice: parsedChild } : {}),
      mediaUrls: galleryImages.filter(Boolean),
      ...(videoUrl.trim() ? { videoUrl: videoUrl.trim() } : {}),
      trending: Boolean(trending),
      requiresAvailabilityCheck: Boolean(requiresAvailabilityCheck),
      listedOtas: [...listedOtas],
      marketplaceEnabled: listedOtas.length > 0,
      getyourguideUrl: listedOtas.includes('getyourguide') ? gygUrl.trim() : '',
      viatorUrl: listedOtas.includes('viator') ? viatorUrl.trim() : '',
      tripadvisorUrl: listedOtas.includes('tripadvisor') ? tripadvisorUrl.trim() : '',
      klookUrl: listedOtas.includes('klook') ? klookUrl.trim() : '',
      tripcomUrl: listedOtas.includes('tripcom') ? tripcomUrl.trim() : '',
      _updatedAt: Date.now()
    };

    // Strip all service-specific fields before building target collection payload so info/options never bleed across services
    delete sharedMeta.imageUrl;
    delete sharedMeta.packageOptions;
    delete sharedMeta.ticketCategories;
    delete sharedMeta.roomCategories;
    delete sharedMeta.transferOptions;
    delete sharedMeta.car;
    delete sharedMeta.mpv;
    delete sharedMeta.van7;
    delete sharedMeta.van13;
    delete sharedMeta.category;
    delete sharedMeta.cat;
    delete sharedMeta.base_price;
    delete sharedMeta.net_price;
    delete sharedMeta.duration_days;
    delete sharedMeta.days;
    delete sharedMeta.itinerary;
    delete sharedMeta.tags;
    delete sharedMeta.original_price;
    delete sharedMeta.originalPrice;
    delete sharedMeta.price;
    delete sharedMeta.title;
    delete sharedMeta.name;
    delete sharedMeta.destination;
    delete sharedMeta.location;
    delete sharedMeta.info;
    delete sharedMeta.addInfo;

    const isolatedOptions = cleanOptions.map((o) => ({ ...o }));

    if (kind === 'packages') {
      return {
        ...sharedMeta,
        title: title.trim() || 'Untitled Malaysia Package',
        destination: location.trim() || 'Malaysia',
        category: pkgCategory || 'Packages',
        base_price: effectiveAdultPrice,
        net_price: Number(netPrice) || 0,
        ...(parsedOriginal !== undefined ? { original_price: parsedOriginal } : {}),
        duration_days: Number(durationDays) || 1,
        tags: keywordArr.length > 0 ? keywordArr : ['Malaysia'],
        itinerary,
        packageOptions: isolatedOptions,
        image: coverImage || 'kl',
        rating: Number(initialItem?.rating) || 5,
        reviews: Number(initialItem?.reviews) || 24
      };
    }

    if (kind === 'hotels') {
      return {
        ...sharedMeta,
        name: title.trim() || 'Untitled Hotel Property',
        location: location.trim() || 'Kuala Lumpur, Malaysia',
        cat: hotelClass || '4-Star',
        price: effectiveAdultPrice,
        ...(parsedOriginal !== undefined ? { originalPrice: parsedOriginal } : {}),
        roomCategories:
          isolatedOptions.length > 0
            ? isolatedOptions
            : [{ name: 'Standard Room', price: effectiveAdultPrice, pax: 2 }],
        image: coverImage || 'hotel'
      };
    }

    if (kind === 'transport') {
      const findVeh = (k: string, fallback: number) => {
        const match = isolatedOptions.find((o) => o.vehicleKey === k);
        return match && Number(match.price) > 0 ? Number(match.price) : fallback;
      };
      const resolvedCar = findVeh('car', Number(carPrice) || effectiveAdultPrice || 0);
      const resolvedMpv = findVeh('mpv', Number(mpvPrice) || 0);
      const resolvedVan7 = findVeh('van7', Number(van7Price) || 0);
      const resolvedVan13 = findVeh('van13', Number(van13Price) || 0);
      return {
        ...sharedMeta,
        name: title.trim() || 'Untitled Transfer Route',
        location: location.trim() || 'Kuala Lumpur / KLIA',
        car: resolvedCar,
        mpv: resolvedMpv,
        van7: resolvedVan7,
        van13: resolvedVan13,
        transferOptions: isolatedOptions,
        instantVoucher: Boolean(instantVoucher) && !requiresAvailabilityCheck,
        image: coverImage || 'transfer'
      };
    }

    // tickets
    const needsVerify = Boolean(requiresAvailabilityCheck) || !Boolean(instantVoucher);
    return {
      ...sharedMeta,
      name: title.trim() || 'Untitled Attraction Pass',
      location: location.trim() || 'Malaysia',
      price: effectiveAdultPrice,
      ...(parsedOriginal !== undefined ? { originalPrice: parsedOriginal } : {}),
      info: infoSummary.trim() || (needsVerify ? 'Verify Availability First' : 'Instant E-Voucher'),
      addInfo: timings.trim() || '',
      ticketCategories: isolatedOptions,
      instantVoucher: !needsVerify,
      requiresAvailabilityCheck: needsVerify,
      validityDays: Number(validityDays) || 0,
      allowResale: Boolean(allowResale),
      image: coverImage || 'petronas'
    };
  };

  const handleSaveWithStatus = (nextStatus: PublishStatus, exitAfterSave: boolean) => {
    setValidationError('');
    if (!title.trim()) {
      setValidationError('Please enter a customer-facing title before saving.');
      setActiveStep('title');
      return;
    }

    if (nextStatus === 'published') {
      const hasAnyPrice =
        Number(adultPrice) > 0 ||
        options.some((o) => Number(o.price) > 0) ||
        (kind === 'transport' && (carPrice > 0 || mpvPrice > 0 || van7Price > 0 || van13Price > 0));
      if (!hasAnyPrice) {
        setValidationError(
          'Before publishing live, please set at least one Adult/Base Price or Option price (> RM 0).'
        );
        setActiveStep(options.length > 0 ? 'options' : 'keywords');
        return;
      }
    }

    setPublishStatus(nextStatus);
    const builtItem = buildPayloadItem(nextStatus);
    onSave({ kind, item: builtItem, exitAfterSave });
  };

  const handleContinueStep = () => {
    const idx = stepOrder.indexOf(activeStep);
    if (idx < stepOrder.length - 1) {
      setActiveStep(stepOrder[idx + 1]);
    } else {
      handleSaveWithStatus(publishStatus, true);
    }
  };

  const renderStepNavRow = (
    stepId: WizardStepId,
    label: string,
    done: boolean,
    indent = true
  ) => {
    const isActive = activeStep === stepId;
    return (
      <button
        key={stepId}
        type="button"
        onClick={() => setActiveStep(stepId)}
        className={`w-full flex items-center justify-between gap-2 text-left rounded-lg transition-colors cursor-pointer ${
          indent ? 'px-3 py-2 text-[13px]' : 'px-3 py-2.5 text-[13.5px] font-semibold'
        } ${
          isActive
            ? 'bg-[#E6F1FD] text-[#0071EB] font-semibold'
            : 'text-slate-700 hover:bg-slate-100/80 font-medium'
        }`}
      >
        <span className="truncate">{label}</span>
        {done && (
          <span className="w-4 h-4 rounded-full border border-emerald-600 text-emerald-600 flex items-center justify-center shrink-0">
            <Check className="w-2.5 h-2.5" />
          </span>
        )}
      </button>
    );
  };

  // --- ONBOARDING VIEW (STEPS 1 & 2) FOR NEW SERVICES ---
  if (onboardingStep < 3) {
    return (
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[110] flex items-center justify-center p-3 sm:p-6">
        <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl">
          <div className="px-6 sm:px-10 py-6 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-extrabold text-slate-950 tracking-tight">
                Create a new product
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Guided setup for your GFK Holidays live catalog
              </p>
            </div>
            <button
              type="button"
              onClick={onCancel}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              aria-label="Close creator"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="px-6 sm:px-10 py-6 space-y-6">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-blue-50/80 border border-blue-200 text-xs sm:text-sm text-slate-800">
              <Info className="w-4 h-4 text-[#0071EB] shrink-0 mt-0.5" />
              <span>
                We customize the product creation workspace based on what you choose here. You can save as Draft anytime and publish live whenever ready.
              </span>
            </div>

            {onboardingStep === 1 ? (
              <div className="space-y-6">
                <div className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-full bg-[#0071EB] text-white text-xs font-bold flex items-center justify-center">
                    1
                  </span>
                  <span className="text-sm font-bold text-[#0071EB]">
                    Service Type &amp; Product Language
                  </span>
                </div>

                <div className="pl-2 sm:pl-10 space-y-5">
                  <div>
                    <div className="text-sm font-bold text-slate-950 mb-2">
                      Which GFK catalog section does this product belong to?
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {[
                        {
                          id: 'tickets' as AdminServiceKind,
                          title: 'Attractions & Tickets',
                          desc: 'Theme parks, towers, entry passes, dining & combos'
                        },
                        {
                          id: 'packages' as AdminServiceKind,
                          title: 'Holiday Packages',
                          desc: 'Multi-day Malaysia tours, hotels & itineraries'
                        },
                        {
                          id: 'hotels' as AdminServiceKind,
                          title: 'Hotel Contracts',
                          desc: 'Contracted stays, room categories & resorts'
                        },
                        {
                          id: 'transport' as AdminServiceKind,
                          title: 'Transfers & Day Tours',
                          desc: 'Airport pickups, chauffeur cars, MPVs & vans'
                        }
                      ].map((svc) => {
                        const selected = kind === svc.id;
                        return (
                          <button
                            key={svc.id}
                            type="button"
                            onClick={() => {
                              if (svc.id === kind) return;
                              setKind(svc.id);
                              setProductTypeCategory(defaultCategoryForKind(svc.id));
                              if (mode === 'create') {
                                setItemId(defaultIdForKind(svc.id));
                                setOptions([]);
                                if (svc.id === 'packages') setPkgCategory('Packages');
                              }
                            }}
                            className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                              selected
                                ? 'border-[#0071EB] bg-blue-50/70 ring-1 ring-[#0071EB]/25'
                                : 'border-slate-200 hover:border-slate-300 bg-white'
                            }`}
                          >
                            <div className="text-xs font-bold text-slate-950">{svc.title}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">{svc.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-950 mb-1">
                      What language will you use to write your activity?
                    </label>
                    <p className="text-xs text-slate-500 mb-2.5">
                      Make sure your title, highlights, and option cards match your primary language.
                    </p>
                    <select
                      value={productLanguage}
                      onChange={(e) => setProductLanguage(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 outline-none focus:border-[#0071EB]"
                    >
                      {WIZARD_PRODUCT_LANGUAGES.map((lang) => (
                        <option key={lang} value={lang}>
                          {lang}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between border-t border-slate-100">
                  <div className="flex items-center gap-2 text-xs text-slate-400 font-semibold">
                    <span className="w-6 h-6 rounded-full border border-slate-300 flex items-center justify-center">
                      2
                    </span>
                    <span>Product Category</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOnboardingStep(2)}
                    className="px-6 py-2.5 rounded-full bg-[#0071EB] hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer transition-colors"
                  >
                    Continue
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex items-center gap-3 text-slate-500">
                  <span className="w-7 h-7 rounded-full border border-slate-300 text-xs font-bold flex items-center justify-center">
                    1
                  </span>
                  <span className="text-sm font-semibold">
                    Product Language ({productLanguage})
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-full bg-[#0071EB] text-white text-xs font-bold flex items-center justify-center">
                    2
                  </span>
                  <span className="text-sm font-bold text-[#0071EB]">Product Category</span>
                </div>

                <div className="pl-2 sm:pl-10 space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-950">
                      Which of these best describes your activity or service?
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Helps customers discover your service accurately on the website.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 divide-y divide-slate-200 overflow-hidden">
                    {WIZARD_PRODUCT_CATEGORIES.map((catDef) => {
                      const active = productTypeCategory === catDef.id;
                      return (
                        <label
                          key={catDef.id}
                          className={`flex items-start gap-3.5 p-4 cursor-pointer transition-colors ${
                            active ? 'bg-blue-50/60' : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="radio"
                            name="wizard-product-category"
                            checked={active}
                            onChange={() => setProductTypeCategory(catDef.id)}
                            className="mt-1 accent-[#0071EB] w-4 h-4 shrink-0"
                          />
                          <div>
                            <div className="text-xs sm:text-sm font-bold text-slate-950">
                              {catDef.label}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                              {catDef.description}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setOnboardingStep(1)}
                    className="px-5 py-2.5 rounded-full border border-[#0071EB] text-[#0071EB] hover:bg-blue-50 text-sm font-semibold cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnboardingStep(3)}
                    className="px-6 py-2.5 rounded-full bg-[#0071EB] hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
                  >
                    Continue
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- MAIN GUIDED LEFT-SIDEBAR PRODUCT EDITOR WORKSPACE ---
  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[110] flex items-center justify-center p-2 sm:p-5">
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-6xl h-[93vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Action Bar */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onCancel}
              className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer shrink-0"
              title="Back to Catalog List"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {kind === 'tickets'
                    ? 'Attraction / Ticket'
                    : kind === 'packages'
                    ? 'Holiday Package'
                    : kind === 'hotels'
                    ? 'Hotel Contract'
                    : 'Transfer / Route'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                    publishStatus === 'published'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {publishStatus === 'published' ? 'Published Live' : 'Draft (Hidden)'}
                </span>
                {referenceCode && (
                  <span className="text-[11px] font-mono text-slate-500">{referenceCode}</span>
                )}
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-950 truncate">
                {title.trim() || 'New Product Setup'}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Save Draft */}
            <button
              type="button"
              onClick={() => handleSaveWithStatus('draft', false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Draft</span>
            </button>

            {/* Publish Live CTA */}
            <button
              type="button"
              onClick={() => handleSaveWithStatus('published', true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Globe2 className="w-3.5 h-3.5" />
              <span>{publishStatus === 'published' ? 'Save & Update Live' : 'Publish Live'}</span>
            </button>

            {mode === 'edit' && onDelete && (
              <button
                type="button"
                onClick={() => onDelete(kind, itemId)}
                className="p-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                title="Delete Service"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Workspace Body: Sticky Left Stepper + Focused Step Content */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-slate-50/40">
          {/* Left Navigation Rail (Matches GetYourGuide Screenshot 3) */}
          <aside className="lg:w-[270px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white p-4 overflow-y-auto space-y-3">
            {/* Live Progress Bar */}
            <div className="pb-3 border-b border-slate-100">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-700 mb-1.5">
                <span>Setup Completion</span>
                <span className="tabular-nums text-emerald-700">{completionMetrics.pct}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                  style={{ width: `${completionMetrics.pct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              {renderStepNavRow('category', 'Product category', completionMetrics.category, false)}

              {/* Main information accordion */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setMainGroupOpen((o) => !o)}
                  className="w-full flex items-center justify-between px-3 py-2 text-[13.5px] font-semibold text-slate-900 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <span>Main information</span>
                  {mainGroupOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>
                {mainGroupOpen && (
                  <div className="pl-2 space-y-0.5 mt-0.5">
                    {renderStepNavRow('title', 'Title & Reference', completionMetrics.title)}
                    {renderStepNavRow(
                      'descriptions',
                      'Descriptions & highlights',
                      completionMetrics.descriptions
                    )}
                    {renderStepNavRow('locations', 'Locations', completionMetrics.locations)}
                    {renderStepNavRow(
                      'keywords',
                      'Pricing & keywords',
                      completionMetrics.keywords
                    )}
                  </div>
                )}
              </div>

              {/* Inclusions */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setInclusionsGroupOpen((o) => !o)}
                  className="w-full flex items-center justify-between px-3 py-2 text-[13.5px] font-semibold text-slate-900 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <span>Inclusions</span>
                  {inclusionsGroupOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>
                {inclusionsGroupOpen && (
                  <div className="pl-2 space-y-0.5 mt-0.5">
                    {renderStepNavRow(
                      'inclusions',
                      kind === 'packages' ? 'Inclusions & itinerary' : "What's included",
                      completionMetrics.inclusions
                    )}
                  </div>
                )}
              </div>

              {/* Guide / Meeting & Fulfillment */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setGuideGroupOpen((o) => !o)}
                  className="w-full flex items-center justify-between px-3 py-2 text-[13.5px] font-semibold text-slate-900 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <span>Guide &amp; booking info</span>
                  {guideGroupOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>
                {guideGroupOpen && (
                  <div className="pl-2 space-y-0.5 mt-0.5">
                    {renderStepNavRow(
                      'guide',
                      'Meeting, hours & vouchers',
                      completionMetrics.guide
                    )}
                  </div>
                )}
              </div>

              {renderStepNavRow('extra', 'Extra information', completionMetrics.extra, false)}
              {renderStepNavRow('photos', 'Photos', completionMetrics.photos, false)}
              {renderStepNavRow(
                'ota',
                `OTA distribution (${listedOtas.length}/${ALL_OTA_IDS.length})`,
                listedOtas.length > 0,
                false
              )}
              {renderStepNavRow(
                'options',
                `Options (${options.length})`,
                completionMetrics.options,
                false
              )}
            </div>
          </aside>

          {/* Main Form Column */}
          <main className="flex-1 overflow-y-auto p-5 sm:p-8 lg:p-10">
            <div className="max-w-3xl mx-auto space-y-6">
              {validationError && (
                <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{validationError}</span>
                </div>
              )}

              {/* STEP: PRODUCT CATEGORY */}
              {activeStep === 'category' && (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-lg font-extrabold text-slate-950">
                      Product Language &amp; Category
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Confirm the service catalog, language, and experience category.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Product Language
                      </label>
                      <select
                        value={productLanguage}
                        onChange={(e) => setProductLanguage(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 outline-none focus:border-[#0071EB]"
                      >
                        {WIZARD_PRODUCT_LANGUAGES.map((lang) => (
                          <option key={lang} value={lang}>
                            {lang}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Experience Category
                      </label>
                      <select
                        value={productTypeCategory}
                        onChange={(e) => setProductTypeCategory(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 outline-none focus:border-[#0071EB]"
                      >
                        {WIZARD_PRODUCT_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP: TITLE & REFERENCE CODE (Matches Screenshot 3!) */}
              {activeStep === 'title' && (
                <div className="space-y-6">
                  <div>
                    <label className="block text-base font-bold text-slate-950 mb-1">
                      What&apos;s the title that customers will see?
                    </label>
                    <p className="text-xs text-slate-500 mb-3 leading-relaxed">
                      Provide a location followed by a colon (:), and include the activity type e.g. Tour or Entry Ticket, and the important inclusions. Use title case.
                    </p>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={`Please insert your text in ${productLanguage}`}
                      className="w-full px-4 py-3 rounded-lg border border-slate-300 bg-white focus:border-[#0071EB] text-sm font-semibold text-slate-950 outline-none"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1.5 tabular-nums">
                      <span>Recommended: under 60 characters for mobile cards</span>
                      <span className={title.length > 60 ? 'text-amber-700 font-bold' : ''}>
                        {title.length} / 60
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-950 mb-1">
                      Short Customer Tagline / Subtitle (optional)
                    </label>
                    <input
                      value={subtitle}
                      onChange={(e) => setSubtitle(e.target.value)}
                      placeholder="e.g. Skip-the-line QR admission with instant confirmation"
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-300 bg-white focus:border-[#0071EB] text-sm font-medium text-slate-900 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-base font-bold text-slate-950 mb-1">
                      Create a product reference code{' '}
                      <span className="font-normal text-slate-500 text-sm">(optional)</span>
                    </label>
                    <p className="text-xs text-slate-500 mb-2.5">
                      To help you keep track of your products in GFK Admin, you can add your internal code. If left blank, the automatic ID ({itemId}) is used.
                    </p>
                    <input
                      value={referenceCode}
                      maxLength={20}
                      onChange={(e) => setReferenceCode(e.target.value)}
                      placeholder="e.g. KL-118-VIEW"
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-300 bg-white focus:border-[#0071EB] text-sm font-mono font-semibold text-slate-900 outline-none"
                    />
                    <div className="text-right text-[11px] text-slate-500 mt-1 tabular-nums">
                      {referenceCode.length} / 20
                    </div>
                  </div>

                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                    <div className="text-xs font-bold text-slate-800">
                      Homepage Highlighting &amp; Live Status
                    </div>
                    <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={trending}
                        onChange={(e) => setTrending(e.target.checked)}
                        className="w-4 h-4 accent-amber-500 rounded"
                      />
                      <span className="inline-flex items-center gap-1">
                        <Flame className="w-3.5 h-3.5 text-amber-600" />
                        Feature in Trending Highlights on Customer Website
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {/* STEP: DESCRIPTIONS & HIGHLIGHTS */}
              {activeStep === 'descriptions' && (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-base font-bold text-slate-950 mb-1">
                      Full Experience Overview / Description
                    </h3>
                    <p className="text-xs text-slate-500 mb-2">
                      Tell guests what makes this experience special and what to expect step-by-step.
                    </p>
                    <textarea
                      rows={5}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Describe the experience, key attractions, sightseeing stops, and visitor flow..."
                      className="w-full px-4 py-3 rounded-lg border border-slate-300 bg-white focus:border-[#0071EB] text-sm text-slate-900 outline-none resize-y"
                    />
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-950 mb-1">
                      Best Time Tip (optional)
                    </h3>
                    <p className="text-xs text-slate-500 mb-2">
                      Short insider note shown in blue on storefront cards (e.g. &quot;Mornings are cooler&quot;, &quot;Sunset departures at 5 PM&quot;).
                    </p>
                    <input
                      value={bestTime}
                      onChange={(e) => setBestTime(e.target.value)}
                      placeholder="e.g. Mornings are cooler"
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-300 bg-white focus:border-[#0071EB] text-sm font-medium text-slate-900 outline-none"
                    />
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-950 mb-1">
                      Experience Highlights (One bullet per line)
                    </h3>
                    <p className="text-xs text-slate-500 mb-2">
                      Displayed prominently near the top of the product detail page.
                    </p>
                    <textarea
                      rows={4}
                      value={highlightsText}
                      onChange={(e) => setHighlightsText(e.target.value)}
                      placeholder={'Direct mobile QR entry at gate\nPanoramic skyline views from observation deck\nOfficial GFK Holidays contracted pricing'}
                      className="w-full px-4 py-3 rounded-lg border border-slate-300 bg-white focus:border-[#0071EB] text-sm text-slate-900 outline-none resize-y"
                    />
                  </div>
                </div>
              )}

              {/* STEP: LOCATIONS */}
              {activeStep === 'locations' && (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-base font-bold text-slate-950 mb-1">
                      Destination &amp; Venue Location
                    </h3>
                    <p className="text-xs text-slate-500 mb-3">
                      Determines which destination filter shows this service on the live website.
                    </p>
                    <input
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="e.g. Kuala Lumpur, Selangor, Langkawi, Genting Highlands"
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-300 bg-white focus:border-[#0071EB] text-sm font-semibold text-slate-950 outline-none"
                    />
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-slate-950 mb-1">
                      Specific Venue / Meeting Point Address
                    </h3>
                    <input
                      value={meetingPoint}
                      onChange={(e) => setMeetingPoint(e.target.value)}
                      placeholder="e.g. 118 Mall · Entrance Lobby / KLIA Arrival Hall Gate"
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-300 bg-white focus:border-[#0071EB] text-sm text-slate-900 outline-none"
                    />
                  </div>

                  <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/60 text-xs text-blue-950 flex items-center justify-between gap-3">
                    <span>
                      Want to choose which OTAs (GetYourGuide, Viator, TripAdvisor, Klook, Trip.com) list this service?
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveStep('ota')}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-[#0066FF] text-white font-semibold hover:bg-blue-700 cursor-pointer"
                    >
                      Configure OTAs ({listedOtas.length}/{ALL_OTA_IDS.length})
                    </button>
                  </div>
                </div>
              )}

              {/* STEP: PRICING & KEYWORDS */}
              {activeStep === 'keywords' && (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-base font-bold text-slate-950 mb-1">
                      Default Pricing &amp; Search Keywords
                    </h3>
                    <p className="text-xs text-slate-500">
                      Set the starting price shown on home &amp; catalog cards. Individual ticket/package/room/vehicle prices can be customized per option in the Options tab.
                    </p>
                  </div>

                  {kind === 'transport' ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Sedan (1–3 Pax) RM
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={carPrice}
                          onChange={(e) => setCarPrice(Number(e.target.value) || 0)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-bold text-sm tabular-nums outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          MPV (4–5 Pax) RM
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={mpvPrice}
                          onChange={(e) => setMpvPrice(Number(e.target.value) || 0)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-bold text-sm tabular-nums outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Van (6–7 Pax) RM
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={van7Price}
                          onChange={(e) => setVan7Price(Number(e.target.value) || 0)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-bold text-sm tabular-nums outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Van (8–13 Pax) RM
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={van13Price}
                          onChange={(e) => setVan13Price(Number(e.target.value) || 0)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-bold text-sm tabular-nums outline-none"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Starting Adult / Night Price (RM) *
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={adultPrice}
                          onChange={(e) => setAdultPrice(Number(e.target.value) || 0)}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-bold text-sm tabular-nums outline-none focus:border-[#0071EB]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Default Child Price (RM)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={childPrice}
                          onChange={(e) => setChildPrice(e.target.value)}
                          placeholder={`Auto RM ${Math.round(adultPrice * 0.75)}`}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-bold text-sm tabular-nums outline-none focus:border-[#0071EB]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Original Strike-through Price (RM)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={originalPrice}
                          onChange={(e) => setOriginalPrice(e.target.value)}
                          placeholder="Optional"
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-semibold text-sm tabular-nums outline-none focus:border-[#0071EB]"
                        />
                      </div>
                    </div>
                  )}

                  {kind === 'packages' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Net B2B Cost (RM)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={netPrice}
                          onChange={(e) => setNetPrice(Number(e.target.value) || 0)}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-bold text-sm tabular-nums outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Package Days
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={durationDays}
                          onChange={(e) => setDurationDays(Math.max(1, Number(e.target.value) || 1))}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white font-bold text-sm tabular-nums outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Package Sub-Category
                        </label>
                        <select
                          value={pkgCategory}
                          onChange={(e) => setPkgCategory(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold outline-none"
                        >
                          <option value="Packages">Packages</option>
                          <option value="Attractions">Attractions</option>
                          <option value="Transport">Transport</option>
                          <option value="Food & Dining">Food &amp; Dining</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {kind === 'hotels' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Star / Property Class
                      </label>
                      <select
                        value={hotelClass}
                        onChange={(e) => setHotelClass(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold outline-none"
                      >
                        <option value="3-Star">3-Star</option>
                        <option value="4-Star">4-Star</option>
                        <option value="5-Star">5-Star</option>
                        <option value="Resort">Resort</option>
                        <option value="Regional">Regional</option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-sm font-bold text-slate-950 mb-1">
                      Search Keywords (Comma separated)
                    </label>
                    <p className="text-xs text-slate-500 mb-2">
                      Add phrases visitors might search (e.g. wetlands, safari, boat cruise, wildlife, selangor).
                    </p>
                    <input
                      value={keywordsText}
                      onChange={(e) => setKeywordsText(e.target.value)}
                      placeholder="e.g. Luxury, Family, Wetlands, Safari, Cruise"
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-300 bg-white focus:border-[#0071EB] text-sm font-medium outline-none"
                    />
                  </div>
                </div>
              )}

              {/* STEP: INCLUSIONS & ITINERARY */}
              {activeStep === 'inclusions' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-bold text-slate-950 mb-1">
                        What&apos;s Included (One per line)
                      </label>
                      <textarea
                        rows={5}
                        value={inclusionsText}
                        onChange={(e) => setInclusionsText(e.target.value)}
                        placeholder={'Entry admission ticket\nGuided safari & boat cruise\nTaxes and service fees'}
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none resize-y"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-slate-950 mb-1">
                        What&apos;s Not Included / Exclusions (One per line)
                      </label>
                      <textarea
                        rows={5}
                        value={exclusionsText}
                        onChange={(e) => setExclusionsText(e.target.value)}
                        placeholder={'Hotel pickup & drop-off\nFood & beverages\nPersonal expenses'}
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none resize-y"
                      />
                    </div>
                  </div>

                  {kind === 'packages' && (
                    <div className="pt-4 border-t border-slate-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-sm font-bold text-slate-950">
                            Day-by-Day Package Itinerary
                          </h4>
                          <p className="text-xs text-slate-500">
                            Shown on the package detail page and emailed confirmation.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setItinerary([
                              ...itinerary,
                              { day: itinerary.length + 1, title: '', activities: '' }
                            ])
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0071EB] text-white text-xs font-semibold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Day
                        </button>
                      </div>
                      <div className="space-y-3">
                        {itinerary.map((day, idx) => (
                          <div
                            key={idx}
                            className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2 relative"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setItinerary(itinerary.filter((_, i) => i !== idx))
                              }
                              className="absolute top-3 right-3 text-rose-600 text-xs font-bold cursor-pointer"
                            >
                              Remove
                            </button>
                            <div className="text-xs font-bold text-slate-500">
                              Day {day.day}
                            </div>
                            <input
                              value={day.title}
                              onChange={(e) => {
                                const next = [...itinerary];
                                next[idx] = { ...next[idx], title: e.target.value };
                                setItinerary(next);
                              }}
                              placeholder="Day Title (e.g. Arrival & KL City Tour)"
                              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold outline-none"
                            />
                            <textarea
                              rows={2}
                              value={day.activities}
                              onChange={(e) => {
                                const next = [...itinerary];
                                next[idx] = { ...next[idx], activities: e.target.value };
                                setItinerary(next);
                              }}
                              placeholder="Activities & stops..."
                              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs outline-none resize-y"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP: GUIDE, MEETING & BOOKING INFO */}
              {activeStep === 'guide' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Default Duration Label
                      </label>
                      <input
                        value={durationLabel}
                        onChange={(e) => setDurationLabel(e.target.value)}
                        placeholder="e.g. 2 - 4 hours or Full Day"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Operating Hours / Timings
                      </label>
                      <input
                        value={timings}
                        onChange={(e) => setTimings(e.target.value)}
                        placeholder="e.g. Daily 09:00 - 18:00"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Guide &amp; Host Information
                    </label>
                    <input
                      value={guideInfo}
                      onChange={(e) => setGuideInfo(e.target.value)}
                      placeholder="e.g. Live English & Bahasa Melayu guide, or self-guided QR entry"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Voucher Summary Badge (Optional)
                    </label>
                    <input
                      value={infoSummary}
                      onChange={(e) => setInfoSummary(e.target.value)}
                      placeholder="e.g. Instant E-Voucher | 15-Day Open Validity"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Redemption / Meeting Instructions
                    </label>
                    <textarea
                      rows={2}
                      value={instructions}
                      onChange={(e) => setInstructions(e.target.value)}
                      placeholder="e.g. Present mobile QR voucher at main entrance 15 minutes before slot."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none resize-y"
                    />
                  </div>

                  {/* Fulfillment & Open Validity Controls */}
                  <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-3">
                    <div className="text-xs font-bold text-emerald-950">
                      Booking Fulfillment &amp; Voucher Rules
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setInstantVoucher(true);
                          setRequiresAvailabilityCheck(false);
                        }}
                        className={`p-3 rounded-xl border text-left cursor-pointer ${
                          instantVoucher && !requiresAvailabilityCheck
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-white text-slate-800 border-slate-200'
                        }`}
                      >
                        <div className="text-xs font-bold">Instant E-Voucher Upon Payment</div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            instantVoucher && !requiresAvailabilityCheck
                              ? 'text-emerald-100'
                              : 'text-slate-500'
                          }`}
                        >
                          Issues instant confirmation &amp; QR pass immediately at checkout
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setInstantVoucher(false);
                          setRequiresAvailabilityCheck(true);
                        }}
                        className={`p-3 rounded-xl border text-left cursor-pointer ${
                          requiresAvailabilityCheck || !instantVoucher
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-white text-slate-800 border-slate-200'
                        }`}
                      >
                        <div className="text-xs font-bold">Verify Availability First (RM 0 Inquiry)</div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            requiresAvailabilityCheck || !instantVoucher
                              ? 'text-amber-100'
                              : 'text-slate-500'
                          }`}
                        >
                          Ops verifies slot/allotment first and sends direct payment link
                        </div>
                      </button>
                    </div>

                    {kind === 'tickets' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Open Validity Window
                          </label>
                          <select
                            value={validityDays}
                            onChange={(e) => setValidityDays(Number(e.target.value) || 0)}
                            className="w-full px-3 py-2 rounded-lg border border-emerald-200 bg-white text-xs font-bold outline-none"
                          >
                            <option value={0}>0 — Fixed Selected Date Only</option>
                            <option value={15}>15 Days Open Validity</option>
                            <option value={30}>30 Days Open Validity</option>
                            <option value={90}>90 Days Open Validity</option>
                          </select>
                        </div>
                        <label className="flex items-center gap-2 p-2.5 rounded-lg border border-emerald-200 bg-white text-xs font-semibold cursor-pointer mt-2 sm:mt-4">
                          <input
                            type="checkbox"
                            checked={allowResale}
                            onChange={(e) => setAllowResale(e.target.checked)}
                            className="w-4 h-4 accent-emerald-700"
                          />
                          <span>Allow Transfer / Resale before QR scan</span>
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* STEP: EXTRA INFORMATION */}
              {activeStep === 'extra' && (
                <div className="space-y-5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Default Cancellation Policy Summary
                    </label>
                    <input
                      value={cancellationPolicy}
                      onChange={(e) => setCancellationPolicy(e.target.value)}
                      placeholder="e.g. Free cancellation up to 24 hours before / Strict No-Cancellation"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Important Information / Know Before You Go
                    </label>
                    <textarea
                      rows={3}
                      value={importantInfo}
                      onChange={(e) => setImportantInfo(e.target.value)}
                      placeholder="What to bring, dress code, weather notes, blackout dates..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none resize-y"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Child Policy Notes
                    </label>
                    <textarea
                      rows={2}
                      value={childPolicy}
                      onChange={(e) => setChildPolicy(e.target.value)}
                      placeholder="e.g. Children ages 3–12 qualify for Child rate; infants under 3 enter free"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none resize-y"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-slate-700">
                        Terms &amp; Conditions (Shown at Checkout &amp; Voucher)
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {ACTIVITY_TC_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setTermsAndConditions(preset.text)}
                            className="px-2 py-1 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold cursor-pointer"
                          >
                            + {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      rows={3}
                      value={termsAndConditions}
                      onChange={(e) => setTermsAndConditions(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-xs outline-none resize-y"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Promo Video URL (Optional)
                    </label>
                    <input
                      value={videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm outline-none"
                    />
                  </div>
                </div>
              )}

              {/* STEP: PHOTOS */}
              {activeStep === 'photos' && (
                <div className="space-y-4">
                  <div key={itemId}>
                    <CatalogPhotoManager
                      serviceId={itemId}
                      coverImage={coverImage}
                      onChangeCover={setCoverImage}
                      galleryImages={galleryImages}
                      onChangeGallery={setGalleryImages}
                      scope={photoScope}
                      imageMap={imageMap}
                      fallbackKey={fallbackPhotoKey}
                      coverLabel="Main Cover Photo"
                      galleryLabel="Product Photo Gallery (Arrange, Crop & Delete)"
                      onToast={onToast}
                    />
                  </div>
                </div>
              )}

              {/* STEP: PER-SERVICE OTA DISTRIBUTION */}
              {activeStep === 'ota' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-950">
                        OTA Platform Distribution (Per Service)
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Select the exact OTAs where <strong>{title.trim() || 'this service'}</strong> is listed. Only checked OTAs will appear as &quot;Also verified on&quot; badges on the live product page and count toward that OTA in the Marketplace Hub.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={toggleAllOtas}
                      className={`shrink-0 px-4 py-2 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                        allOtasSelected
                          ? 'bg-slate-900 text-white hover:bg-slate-800'
                          : 'bg-[#0066FF] text-white hover:bg-blue-700'
                      }`}
                    >
                      {allOtasSelected ? 'Deselect All OTAs' : 'Select All OTAs'}
                    </button>
                  </div>

                  {/* Master Select All Checkbox Row */}
                  <label className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer hover:bg-slate-100/70 transition-colors">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={allOtasSelected}
                        onChange={toggleAllOtas}
                        className="w-4 h-4 accent-[#0066FF] rounded cursor-pointer"
                      />
                      <div>
                        <div className="text-sm font-bold text-slate-950">
                          Listed on all {ALL_OTA_IDS.length} OTA platforms
                        </div>
                        <div className="text-xs text-slate-500">
                          Toggle all platforms on or off, or check individual OTAs below.
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[#0066FF] tabular-nums">
                      {listedOtas.length} / {ALL_OTA_IDS.length} active
                    </span>
                  </label>

                  {/* Individual OTA Selection Cards */}
                  <div className="space-y-3">
                    {SUPPORTED_OTAS.map((ota) => {
                      const isChecked = listedOtas.includes(ota.id);
                      const urlValue =
                        ota.id === 'getyourguide'
                          ? gygUrl
                          : ota.id === 'viator'
                          ? viatorUrl
                          : ota.id === 'tripadvisor'
                          ? tripadvisorUrl
                          : ota.id === 'klook'
                          ? klookUrl
                          : tripcomUrl;
                      const setUrlValue = (val: string) => {
                        if (ota.id === 'getyourguide') setGygUrl(val);
                        else if (ota.id === 'viator') setViatorUrl(val);
                        else if (ota.id === 'tripadvisor') setTripadvisorUrl(val);
                        else if (ota.id === 'klook') setKlookUrl(val);
                        else setTripcomUrl(val);
                      };

                      return (
                        <div
                          key={ota.id}
                          className={`rounded-xl border p-4 transition-all ${
                            isChecked
                              ? 'border-[#0066FF] bg-blue-50/40 ring-1 ring-[#0066FF]/15'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <label className="flex items-center justify-between gap-3 cursor-pointer">
                            <div className="flex items-center gap-3">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleOtaPlatform(ota.id)}
                                className="w-4 h-4 accent-[#0066FF] rounded cursor-pointer"
                              />
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: ota.accentColor }}
                              />
                              <div>
                                <div className="text-sm font-bold text-slate-950">
                                  {ota.name}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {isChecked
                                    ? `Active on ${ota.name} — badge & Hub listing enabled`
                                    : `Not listed on ${ota.name}`}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                                isChecked
                                  ? 'bg-[#0066FF] text-white'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {isChecked ? 'Listed' : 'Off'}
                            </span>
                          </label>

                          {isChecked && (
                            <div className="mt-3 pl-7">
                              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                Direct {ota.name} Listing URL (optional — auto-links to GFK search if blank)
                              </label>
                              <input
                                type="url"
                                value={urlValue}
                                onChange={(e) => setUrlValue(e.target.value)}
                                placeholder={ota.placeholderUrl}
                                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white focus:border-[#0066FF] text-xs text-slate-900 outline-none"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Live Customer Preview */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Live Product Page Preview
                    </div>
                    {listedOtas.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Direct GFK Holidays booking only — no external OTA badges will be shown for this service.
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-slate-600">
                          Also verified on:
                        </span>
                        {SUPPORTED_OTAS.filter((o) => listedOtas.includes(o.id)).map((ota) => (
                          <span
                            key={ota.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: ota.accentColor }}
                            />
                            {ota.name}
                            <ExternalLink className="w-3 h-3 text-slate-400" />
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* STEP: OPTIONS */}
              {activeStep === 'options' && (
                <AdminOptionsBuilder
                  kind={kind}
                  options={options}
                  onChange={setOptions}
                  defaultBasePrice={adultPrice || carPrice || 0}
                  defaultChildPrice={
                    childPrice.trim() !== '' ? Number(childPrice) : undefined
                  }
                  defaultLocation={meetingPoint || location}
                  defaultHours={timings || '10:00 - 22:00'}
                  serviceTitle={title || 'this product'}
                />
              )}
            </div>
          </main>
        </div>

        {/* Sticky Bottom Footer (Save and exit + Continue) */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Eye className="w-3.5 h-3.5" />
            <span>
              Status:{' '}
              <strong className="text-slate-900">
                {publishStatus === 'published' ? 'Published Live on Website' : 'Saved as Draft'}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleSaveWithStatus(publishStatus, true)}
              className="px-5 py-2.5 rounded-full border border-[#0071EB] text-[#0071EB] hover:bg-blue-50 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              Save and exit
            </button>
            <button
              type="button"
              onClick={handleContinueStep}
              className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-full bg-[#0071EB] hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <span>
                {activeStep === 'options'
                  ? publishStatus === 'published'
                    ? 'Save & Finish'
                    : 'Save & Publish Live'
                  : 'Continue'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
