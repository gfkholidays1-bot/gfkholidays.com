import {
  GlobalSettings,
  HeadingAnimationItemConfig,
  HeadingAnimationPreset,
  HeadingAnimationsConfig,
  HeadingColorTheme,
  HeadingMotionStyle,
  HeadingPoseId,
  ServiceModuleSetting,
  VisaPackage
} from '../types';

export const HEADING_MOTION_OPTIONS: Array<{ id: HeadingMotionStyle; label: string }> = [
  { id: 'auto', label: 'Auto (Matched Motion)' },
  { id: 'bounce', label: 'Playful Bounce' },
  { id: 'float', label: 'Gentle Float' },
  { id: 'pulse', label: 'Breathing Pulse' },
  { id: 'slide', label: 'Forward Glide' },
  { id: 'swing', label: 'Wave / Sway' },
  { id: 'static', label: 'Still Pose' }
];

export const HEADING_COLOR_THEMES: Array<{
  id: HeadingColorTheme;
  label: string;
  from: string;
  mid: string;
  to: string;
}> = [
  {
    id: 'ocean_cobalt',
    label: 'Ocean Cobalt & Sky',
    from: '#0D1B3E',
    mid: '#0066FF',
    to: '#0EA5E9'
  },
  {
    id: 'sunset_coral',
    label: 'Sunset Coral & Amber',
    from: '#0D1B3E',
    mid: '#EA580C',
    to: '#F59E0B'
  },
  {
    id: 'emerald_lagoon',
    label: 'Emerald Lagoon',
    from: '#064E3B',
    mid: '#059669',
    to: '#14B8A6'
  },
  {
    id: 'royal_violet',
    label: 'Royal Indigo & Violet',
    from: '#0D1B3E',
    mid: '#4F46E5',
    to: '#7C3AED'
  },
  {
    id: 'obsidian_gold',
    label: 'Obsidian & Gold',
    from: '#09090B',
    mid: '#D97706',
    to: '#F59E0B'
  },
  {
    id: 'custom',
    label: 'Custom Colors',
    from: '#0D1B3E',
    mid: '#0066FF',
    to: '#0EA5E9'
  }
];

export const DEFAULT_HEADING_ANIMATIONS: HeadingAnimationsConfig = {
  enabled: true,
  preset: 'energetic',
  speed: 'normal',
  scrollPlaneEnabled: true,
  scrollPlaneScope: 'all_devices',
  sections: {
    destinations: {
      enabled: true,
      pose: 'explorer_camera',
      characterPosition: 'front',
      motionStyle: 'auto',
      colorAnimation: true,
      colorTheme: 'sunset_coral',
      customColorFrom: '#0D1B3E',
      customColorTo: '#0066FF',
      showFire: false
    },
    packages: {
      enabled: true,
      pose: 'explorer_map',
      characterPosition: 'front',
      motionStyle: 'auto',
      colorAnimation: false,
      colorTheme: 'ocean_cobalt',
      bubbleText: ''
    },
    tickets: {
      enabled: true,
      pose: 'tickets_hi',
      characterPosition: 'front',
      motionStyle: 'auto',
      colorAnimation: false,
      colorTheme: 'ocean_cobalt',
      bubbleText: ''
    },
    hotels: {
      enabled: true,
      pose: 'hotel_checkin',
      characterPosition: 'front',
      motionStyle: 'auto',
      colorAnimation: false,
      colorTheme: 'ocean_cobalt',
      bubbleText: ''
    },
    transport: {
      enabled: true,
      pose: 'transfer_car',
      characterPosition: 'front',
      motionStyle: 'auto',
      colorAnimation: false,
      colorTheme: 'ocean_cobalt',
      bubbleText: ''
    },
    seasonal: {
      enabled: true,
      pose: 'seasonal_cycle',
      characterPosition: 'front',
      motionStyle: 'auto',
      colorAnimation: true,
      colorTheme: 'ocean_cobalt',
      bubbleText: ''
    },
    flights: {
      enabled: true,
      pose: 'flight_boarding',
      characterPosition: 'front',
      motionStyle: 'auto',
      colorAnimation: false,
      colorTheme: 'ocean_cobalt',
      bubbleText: ''
    },
    visa: {
      enabled: true,
      pose: 'visa_thankyou',
      characterPosition: 'front',
      motionStyle: 'auto',
      colorAnimation: false,
      colorTheme: 'emerald_lagoon',
      bubbleText: ''
    },
    dining: {
      enabled: true,
      pose: 'dining_cruise',
      characterPosition: 'front',
      motionStyle: 'auto',
      colorAnimation: false,
      colorTheme: 'sunset_coral',
      bubbleText: ''
    }
  }
};

export const HEADING_SECTION_META: Array<{
  id: string;
  label: string;
  description: string;
  allowedPoses: Array<{ id: HeadingPoseId; label: string }>;
  supportsFire?: boolean;
}> = [
  {
    id: 'destinations',
    label: 'Popular Holiday Destinations',
    description: 'Smooth gradient color animation on heading text with optional front silhouette.',
    allowedPoses: [
      { id: 'explorer_camera', label: 'Sightseer + Camera Flash' },
      { id: 'explorer_map', label: 'Backpacker + Map' },
      { id: 'seasonal_palm', label: 'Tropical Island Palm' },
      { id: 'flight_soaring', label: 'Soaring Jet' },
      { id: 'color_wave', label: 'Color Animation Only (No Character)' },
      { id: 'none', label: 'Static Title Only' }
    ]
  },
  {
    id: 'packages',
    label: 'Tours Across Malaysia',
    description: 'Small black character to the immediate left of heading + optional color sweep.',
    allowedPoses: [
      { id: 'explorer_map', label: 'Explorer Walking with Map' },
      { id: 'explorer_camera', label: 'Tourist Snapping Photos' },
      { id: 'seasonal_palm', label: 'Tropical Palm Traveler' },
      { id: 'seasonal_cycle', label: 'Four-Season Explorer' },
      { id: 'transfer_van', label: 'Tour Van Group' },
      { id: 'flight_boarding', label: 'Tour Arrival + Jet' },
      { id: 'none', label: 'Title Only' }
    ]
  },
  {
    id: 'tickets',
    label: 'Attraction Tickets',
    description: 'Small black character holding entry passes or celebrating.',
    allowedPoses: [
      { id: 'tickets_hi', label: 'Ticket Holder Waving Passes' },
      { id: 'tickets_jumping', label: 'Happy Traveler Jumping with Tickets' },
      { id: 'explorer_camera', label: 'Theme Park Photographer' },
      { id: 'explorer_map', label: 'Walk-Up Visitor' },
      { id: 'visa_stamp', label: 'Fast-Track Entry Stamp' },
      { id: 'none', label: 'Title Only' }
    ]
  },
  {
    id: 'hotels',
    label: 'Contracted Hotels & Resorts',
    description: 'Switch between checking in with luggage, bellhop trolley, or sleeping guest.',
    allowedPoses: [
      { id: 'hotel_checkin', label: 'Traveler Checking In (Luggage)' },
      { id: 'hotel_sleeping', label: 'Guest Sleeping (Zzz)' },
      { id: 'hotel_bellhop', label: 'Bellhop Luggage Trolley' },
      { id: 'seasonal_palm', label: 'Resort Lounge & Palm' },
      { id: 'dining_cloche', label: 'Room Service Concierge' },
      { id: 'none', label: 'Title Only' }
    ]
  },
  {
    id: 'transport',
    label: 'Airport & Private Transfers',
    description: 'Express black sedan, VIP family tour van, or traveler dashing with bag.',
    allowedPoses: [
      { id: 'transfer_car', label: 'Express Black Car' },
      { id: 'transfer_van', label: 'VIP MPV / Family Van' },
      { id: 'transfer_running', label: 'Traveler Running With Bag' },
      { id: 'hotel_checkin', label: 'Airport Pickup With Suitcase' },
      { id: 'flight_soaring', label: 'Airport Connect Jet' },
      { id: 'none', label: 'Title Only' }
    ]
  },
  {
    id: 'seasonal',
    label: 'Featured Seasonal Deals',
    description: 'Four-season wheel, island palm getaway, explorer, or color animation.',
    allowedPoses: [
      { id: 'seasonal_cycle', label: 'Four-Season Character' },
      { id: 'seasonal_palm', label: 'Sun & Palm Holiday' },
      { id: 'tickets_jumping', label: 'Holiday Deal Celebration' },
      { id: 'explorer_map', label: 'Trip Backpacker' },
      { id: 'color_wave', label: 'Color Animation Only' },
      { id: 'none', label: 'Title Only' }
    ]
  },
  {
    id: 'flights',
    label: 'Available Flights & Group Fares',
    description: 'Boarding passenger + climbing jet, cruising twin jet, or gate sprint.',
    allowedPoses: [
      { id: 'flight_boarding', label: 'Boarding Passenger & Jet' },
      { id: 'flight_soaring', label: 'Twin Jet In Cruise' },
      { id: 'transfer_running', label: 'Gate Runner' },
      { id: 'hotel_checkin', label: 'Cabin Bag Traveler' },
      { id: 'visa_thankyou', label: 'Cleared For Takeoff' },
      { id: 'none', label: 'Title Only' }
    ]
  },
  {
    id: 'visa',
    label: 'Visa Services & Travel Desk',
    description: 'Traveler holding an approved visa pass or passport stamp.',
    allowedPoses: [
      { id: 'visa_thankyou', label: 'Traveler Holding Approved Visa' },
      { id: 'visa_stamp', label: 'Official Passport Approval Stamp' },
      { id: 'flight_boarding', label: 'Arrival Gate Traveler' },
      { id: 'explorer_map', label: 'Travel Coordinator' },
      { id: 'none', label: 'Title Only' }
    ]
  },
  {
    id: 'dining',
    label: 'Dining & Cruising',
    description: 'Yacht sail gliding over waves, fine dining cloche, or tropical evening escape.',
    allowedPoses: [
      { id: 'dining_cruise', label: 'Dining & Cruise Sail' },
      { id: 'dining_cloche', label: 'Chef Cloche Platter' },
      { id: 'seasonal_palm', label: 'Sunset Beach Escape' },
      { id: 'explorer_camera', label: 'Waterfront Dining Moment' },
      { id: 'none', label: 'Title Only' }
    ]
  }
];

export function applyHeadingPreset(
  preset: HeadingAnimationPreset,
  current?: HeadingAnimationsConfig
): HeadingAnimationsConfig {
  const base = getMergedHeadingAnimations({ headingAnimations: current } as GlobalSettings);
  if (preset === 'static') {
    const sections: Record<string, HeadingAnimationItemConfig> = {};
    for (const [key, val] of Object.entries(base.sections)) {
      sections[key] = { ...val, enabled: true, colorAnimation: false, showFire: false };
    }
    return {
      ...base,
      enabled: true,
      preset: 'static',
      speed: 'gentle',
      scrollPlaneEnabled: true,
      sections
    };
  }
  if (preset === 'minimal') {
    const sections: Record<string, HeadingAnimationItemConfig> = {};
    for (const [key, val] of Object.entries(base.sections)) {
      sections[key] = {
        ...val,
        enabled: ['destinations', 'tickets', 'visa', 'flights'].includes(key),
        colorAnimation: key === 'destinations',
        showFire: false
      };
    }
    return {
      ...base,
      enabled: true,
      preset: 'minimal',
      speed: 'gentle',
      scrollPlaneEnabled: true,
      sections
    };
  }
  if (preset === 'festive') {
    const sections: Record<string, HeadingAnimationItemConfig> = {};
    for (const [key, val] of Object.entries(base.sections)) {
      sections[key] = {
        ...val,
        enabled: true,
        colorAnimation: ['destinations', 'seasonal', 'packages', 'tickets'].includes(key),
        showFire: false
      };
    }
    return {
      ...base,
      enabled: true,
      preset: 'festive',
      speed: 'lively',
      scrollPlaneEnabled: true,
      sections
    };
  }
  // 'energetic'
  return {
    ...DEFAULT_HEADING_ANIMATIONS,
    scrollPlaneEnabled: base.scrollPlaneEnabled,
    scrollPlaneScope: base.scrollPlaneScope,
    preset: 'energetic',
    speed: 'normal'
  };
}

export function getMergedHeadingAnimations(
  settings?: Partial<GlobalSettings> | null
): HeadingAnimationsConfig {
  const raw = settings?.headingAnimations;
  const mergedSections: Record<string, HeadingAnimationItemConfig> = {};
  for (const [k, defVal] of Object.entries(DEFAULT_HEADING_ANIMATIONS.sections)) {
    mergedSections[k] = {
      ...defVal,
      ...(raw?.sections?.[k] || {})
    };
  }
  if (raw?.sections) {
    for (const [k, val] of Object.entries(raw.sections)) {
      if (!mergedSections[k] && val) {
        mergedSections[k] = { ...val };
      }
    }
  }

  // Strip legacy default "Hi!" / "Thank you" bubbles unless saved explicitly after cleanup
  if (!raw?.bubblesClearedV2) {
    for (const sec of Object.values(mergedSections)) {
      const normalized = sec.bubbleText?.trim().toLowerCase();
      if (normalized === 'hi!' || normalized === 'hi' || normalized === 'thank you' || normalized === 'thank you!') {
        sec.bubbleText = '';
      }
    }
  }

  // Upgrade earlier mobile_only default to all_devices so desktop gets the scroll plane animation
  const resolvedScope =
    !raw?.desktopPlaneEnabledV2 && (!raw?.scrollPlaneScope || raw.scrollPlaneScope === 'mobile_only')
      ? 'all_devices'
      : raw?.scrollPlaneScope || DEFAULT_HEADING_ANIMATIONS.scrollPlaneScope;

  return {
    enabled:
      raw?.enabled !== undefined ? Boolean(raw.enabled) : DEFAULT_HEADING_ANIMATIONS.enabled,
    preset: raw?.preset || DEFAULT_HEADING_ANIMATIONS.preset,
    speed: raw?.speed || DEFAULT_HEADING_ANIMATIONS.speed,
    scrollPlaneEnabled:
      raw?.scrollPlaneEnabled !== undefined
        ? Boolean(raw.scrollPlaneEnabled)
        : DEFAULT_HEADING_ANIMATIONS.scrollPlaneEnabled,
    scrollPlaneScope: resolvedScope,
    bubblesClearedV2: Boolean(raw?.bubblesClearedV2),
    desktopPlaneEnabledV2: Boolean(raw?.desktopPlaneEnabledV2),
    sections: mergedSections
  };
}

export const DEFAULT_SERVICE_MODULES: ServiceModuleSetting[] = [
  {
    key: 'packages',
    label: 'Holiday Packages',
    subtitle: 'Curated multi-day Malaysia & regional tours',
    route: '/search',
    visible: true,
    bookable: true,
    comingSoonNote: 'Custom holiday inquiries open — submit your dates below.',
    accentColor: '#0066FF'
  },
  {
    key: 'tickets',
    label: 'Attraction Tickets',
    subtitle: 'Instant QR gate passes across Malaysia landmarks',
    route: '/tickets',
    visible: true,
    bookable: true,
    comingSoonNote: 'Ticket allotment inquiry desk open.',
    accentColor: '#059669'
  },
  {
    key: 'hotels',
    label: 'Hotels & Resorts',
    subtitle: 'Direct contracted 3-to-5 star hotel rooms',
    route: '/hotels',
    visible: true,
    bookable: true,
    comingSoonNote: 'Hotel room availability verification desk open.',
    accentColor: '#4F46E5'
  },
  {
    key: 'transport',
    label: 'Airport & Private Transfers',
    subtitle: 'KLIA pickups, sedans, MPVs & 13-seater vans',
    route: '/transport',
    visible: true,
    bookable: true,
    comingSoonNote: 'Chauffeur dispatch desk accepting trip requests.',
    accentColor: '#0284C7'
  },
  {
    key: 'flights',
    label: 'Flights & Group Fares',
    subtitle: 'Pre-allocated India–Malaysia & Borneo airfares',
    route: '/flights',
    visible: true,
    bookable: true,
    comingSoonNote: 'Flight group quota desk accepting fare inquiries.',
    accentColor: '#0369A1'
  },
  {
    key: 'dining',
    label: 'Dining & Cruising',
    subtitle: 'Revolving tower dining, Peranakan feasts & Langkawi yacht sails',
    route: '/restaurants',
    visible: true,
    bookable: true,
    comingSoonNote: 'Direct Dining & Cruise booking opens soon — leave an inquiry for priority table or charter slots.',
    accentColor: '#E11D48'
  },
  {
    key: 'visa',
    label: 'Visa Services',
    subtitle: 'Malaysia MDAC arrival cards, eVisas & outbound tourist visa desk',
    route: '/visa',
    visible: true,
    bookable: true,
    comingSoonNote: 'Consult our licensed Kuala Lumpur visa coordinators for custom document checklists.',
    accentColor: '#0F766E'
  }
];

export function getMergedServiceModules(
  settings?: Partial<GlobalSettings> | null
): ServiceModuleSetting[] {
  const configured = Array.isArray(settings?.serviceModules) ? settings!.serviceModules : [];
  if (configured.length === 0) return DEFAULT_SERVICE_MODULES;

  const byKey = new Map<string, ServiceModuleSetting>();
  for (const item of configured) {
    if (item && item.key) {
      byKey.set(String(item.key), {
        ...item,
        visible: item.visible !== false,
        bookable: item.bookable !== false
      });
    }
  }

  const merged: ServiceModuleSetting[] = DEFAULT_SERVICE_MODULES.map((def) => {
    const found = byKey.get(def.key);
    return found ? { ...def, ...found } : def;
  });

  // Preserve Admin-added custom modules
  for (const item of configured) {
    if (item && item.key && !DEFAULT_SERVICE_MODULES.some((d) => d.key === item.key)) {
      merged.push({
        ...item,
        isCustom: true,
        visible: item.visible !== false,
        bookable: item.bookable !== false
      });
    }
  }

  return merged;
}

export function getServiceModuleState(
  settings: Partial<GlobalSettings> | null | undefined,
  key: string
): { visible: boolean; bookable: boolean; config: ServiceModuleSetting } {
  const modules = getMergedServiceModules(settings);
  const found =
    modules.find((m) => m.key === key) ||
    DEFAULT_SERVICE_MODULES.find((m) => m.key === key) || {
      key,
      label: key,
      visible: true,
      bookable: true
    };
  return {
    visible: found.visible !== false,
    bookable: found.bookable !== false,
    config: found
  };
}

export const INITIAL_VISAS: VisaPackage[] = [
  {
    id: 'visa-my-mdac',
    title: 'Malaysia MDAC Digital Arrival Card + Arrival Assist',
    country: 'Malaysia',
    visaType: 'mdac',
    processingDays: 'Same Day (2–6 Hours)',
    validityLabel: 'Single Arrival Registration',
    feeMyr: 45,
    originalFeeMyr: 75,
    subtitle: 'Hassle-free mandatory MDAC registration checked by KL travel desk before flight.',
    description:
      'Complete error-free filing of the mandatory Malaysia Digital Arrival Card (MDAC) required within 3 days before arrival at KLIA, KLIA2, Penang, or Johor Bahru entry checkpoints, with PDF confirmation sent directly to WhatsApp and email.',
    requiredDocuments: [
      'Passport bio-data page scan (min 6 months validity)',
      'Confirmed return flight itinerary',
      'Malaysia hotel booking confirmation'
    ],
    inclusions: [
      'Official MDAC portal registration & verification',
      'Instant PDF slip sent on Email & WhatsApp',
      '24/7 KLIA immigration helpline prior to boarding'
    ],
    instantAssist: true,
    featured: true,
    publishStatus: 'published'
  },
  {
    id: 'visa-my-evisa',
    title: 'Malaysia 30-Day Tourist eVisa (Full Guided Filing)',
    country: 'Malaysia',
    visaType: 'evisa',
    processingDays: '2–4 Working Days',
    validityLabel: '30 Days Single / Multiple Entry',
    feeMyr: 220,
    originalFeeMyr: 280,
    subtitle: 'Complete eVisa documentation audit, photo compliance check & embassy filing.',
    description:
      'End-to-end Malaysia Tourist eVisa processing handled by our Kuala Lumpur visa specialists—ideal for nationalities requiring advance eVisa clearance, including cover letter drafting, hotel & flight itinerary verification, and biometric photo formatting.',
    requiredDocuments: [
      'Valid passport (minimum 6 months validity + 2 blank pages)',
      'Recent studio photo on white background (35mm × 50mm)',
      'Confirmed return air tickets & hotel vouchers',
      'Last 3 months bank statement (stamped or e-statement)'
    ],
    inclusions: [
      'Pre-submission document scrub to prevent rejections',
      'Embassy fee handling & application tracking',
      'Digital eVisa PDF ready for print & boarding'
    ],
    instantAssist: false,
    featured: true,
    publishStatus: 'published'
  },
  {
    id: 'visa-sg-evisa',
    title: 'Singapore Tourist eVisa + Malaysia Twin-Country Filing',
    country: 'Singapore',
    visaType: 'evisa',
    processingDays: '3–5 Working Days',
    validityLabel: 'Up to 2 Years Multiple / 30 Days Stay',
    feeMyr: 265,
    originalFeeMyr: 320,
    subtitle: 'Authorized Singapore ICA partner filing paired with SG Arrival Card guidance.',
    description:
      'Seamless Singapore Tourist Visa assistance for travelers combining Kuala Lumpur, Genting, or Legoland Johor with Singapore city stays. Includes Form 14A preparation, V39A verification check, and SG Arrival Card scheduling.',
    requiredDocuments: [
      'Original passport scan (valid 6+ months)',
      'Form 14A signed + digital white-background photo',
      'Flight & Singapore/Malaysia accommodation itinerary',
      'Employment / business proof or leave approval letter'
    ],
    inclusions: [
      'Form 14A compliance review',
      'Authorized partner submission & status tracking',
      'SG Arrival Card submission checklist'
    ],
    instantAssist: false,
    featured: true,
    publishStatus: 'published'
  },
  {
    id: 'visa-outbound-consult',
    title: 'Thailand, Dubai & Schengen Outbound Visa Consultation',
    country: 'International',
    visaType: 'outbound',
    processingDays: '5–12 Working Days',
    validityLabel: 'Custom Single / Multiple Entry',
    feeMyr: 180,
    originalFeeMyr: 250,
    subtitle: 'Dedicated appointment booking, itinerary letters, insurance & file assembly.',
    description:
      'Personalized outbound tourist visa assistance for families and corporate groups travelling from Malaysia or India to Dubai (UAE), Thailand, Vietnam, UK, or Schengen countries. Includes confirmed flight/hotel dummy reservations for embassy submission.',
    requiredDocuments: [
      'Passport validity minimum 6 months from return date',
      '2 recent passport photographs per country norms',
      'Financial proof (3–6 months bank statement) & employment letter'
    ],
    inclusions: [
      'Embassy-compliant travel itinerary & cover letter',
      'VFS / embassy appointment scheduling assistance',
      'Travel medical insurance advisory'
    ],
    instantAssist: false,
    featured: true,
    publishStatus: 'published'
  }
];
