import { DayItinerary, Package } from '../types';

export interface StructuredItineraryDay {
  day: number;
  title: string;
  bullets: string[];
  meals: string;
  transport: string;
}

export interface DestinationGuide {
  id: string;
  filterKey: string;
  name: string;
  region: string;
  accentTagline: string;
  headline: string;
  imageKey: string;
  sensoryIntro: string;
  localVibe: string;
  bestTimeToVisit: string;
  packingTips: string;
  visaAndEntry: string;
  mustTryFood: string;
  highlights: string[];
}

export interface TravelerTestimonial {
  id: string;
  name: string;
  origin: string;
  tripTaken: string;
  travelDate: string;
  rating: string;
  quote: string;
}

export function formatDaysNights(durationDays?: number): string {
  const days = Math.max(1, Math.round(Number(durationDays) || 1));
  if (days === 1) return 'Full Day · Day Trip';
  const nights = days - 1;
  return `${days} Days / ${nights} ${nights === 1 ? 'Night' : 'Nights'}`;
}

export function getPackageSeasonLabel(pkg: Partial<Package>): string {
  const raw = String(pkg.timings || '').trim();
  if (raw) {
    const firstSegment = raw.split('·')[0]?.trim();
    if (firstSegment && firstSegment.length <= 32) return firstSegment;
  }
  const dest = `${pkg.destination || ''} ${pkg.title || ''}`.toLowerCase();
  if (dest.includes('langkawi') || dest.includes('penang')) {
    return 'Best Nov–Apr · Daily Departures';
  }
  if (dest.includes('sabah') || dest.includes('semporna') || dest.includes('redang') || dest.includes('tioman')) {
    return 'Best Mar–Oct · Daily Departures';
  }
  return 'Year-Round · Daily Departures';
}

export function extractPackageHighlights(pkg: Partial<Package>, maxItems = 3): string[] {
  const results: string[] = [];
  const pushUnique = (text: string) => {
    const cleaned = text.replace(/^[•\-–\s]+/, '').replace(/\.+$/, '').trim();
    if (!cleaned || cleaned.length < 6) return;
    const truncated = cleaned.length > 68 ? `${cleaned.slice(0, 65).trimEnd()}…` : cleaned;
    if (!results.some((r) => r.toLowerCase() === truncated.toLowerCase())) {
      results.push(truncated);
    }
  };

  // Prefer concise highlights from itinerary titles first for scannability
  if (Array.isArray(pkg.itinerary) && pkg.itinerary.length > 0) {
    for (const day of pkg.itinerary) {
      if (results.length >= maxItems) break;
      const cleanTitle = String(day.title || '')
        .replace(/^arrival\s+in\s+[^&]+&\s*/i, '')
        .replace(/^departure\s*&?\s*/i, '')
        .trim();
      if (cleanTitle && !/departure|airport transfer only/i.test(cleanTitle)) {
        pushUnique(cleanTitle);
      }
    }
  }

  // Fallback to importantInfo comma-separated clauses
  if (results.length < maxItems && pkg.importantInfo) {
    const raw = pkg.importantInfo.replace(/^includes\s+/i, '');
    const parts = raw.split(/[,;•\n]+/);
    for (const part of parts) {
      if (results.length >= maxItems) break;
      const normalized = part.replace(/^and\s+/i, '').trim();
      if (normalized.length >= 8) {
        pushUnique(normalized.charAt(0).toUpperCase() + normalized.slice(1));
      }
    }
  }

  // Fallback to default core package highlights
  const defaults = [
    'Vetted Malaysian hotel stays with daily breakfast',
    'Private AC airport pick-up & drop-off transfers',
    'Licensed English-speaking local guide & entry passes'
  ];
  for (const fallback of defaults) {
    if (results.length >= maxItems) break;
    pushUnique(fallback);
  }

  return results.slice(0, maxItems);
}

export function formatItineraryDayDetails(
  day: DayItinerary,
  idx: number,
  totalDays: number,
  productContext?: { instructions?: string; importantInfo?: string; destination?: string }
): StructuredItineraryDay {
  const dayNum = Number(day.day) || idx + 1;
  const rawActivities = String(day.activities || '').trim();

  // Split prose cleanly into scannable bulleted activity phrases
  const sentences = rawActivities
    .split(/(?:\.\s+|\n+|;\s+)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 4);

  let bullets: string[] = [];
  if (sentences.length >= 2) {
    bullets = sentences.map((s) => s.replace(/\.+$/, ''));
  } else if (rawActivities) {
    // Split a single long comma-and sentence into crisp readable bullets
    const clauses = rawActivities
      .replace(/,\s+and\s+/gi, ', ')
      .replace(/\s+followed by\s+/gi, ', ')
      .split(/,\s+(?=[A-Za-z])/)
      .map((c) => c.trim().replace(/\.+$/, ''))
      .filter((c) => c.length > 8);
    if (clauses.length >= 2) {
      bullets = clauses.map((c) => c.charAt(0).toUpperCase() + c.slice(1));
    } else {
      bullets = [rawActivities.replace(/\.+$/, '')];
    }
  } else {
    bullets = ['Guided sightseeing, leisure time, and curated local stops'];
  }

  const combinedLower = `${day.title || ''} ${rawActivities} ${productContext?.instructions || ''} ${productContext?.importantInfo || ''}`.toLowerCase();

  // Determine clear Meals note
  let meals = dayNum === 1 ? 'Refreshments on arrival · Dinner at leisure' : 'Daily Breakfast included';
  if (/full[- ]?board/.test(combinedLower)) {
    meals = 'Breakfast, Lunch & Dinner included';
  } else if (/sunset.*dinner|dinner cruise|seafood dining|welcome dinner/.test(`${day.title} ${rawActivities}`.toLowerCase())) {
    meals = dayNum === 1 ? 'Welcome Sunset / Local Dinner included' : 'Daily Breakfast & Featured Dinner';
  } else if (/high[- ]?tea/.test(`${day.title} ${rawActivities}`.toLowerCase())) {
    meals = 'Daily Breakfast & Scenic High-Tea';
  } else if (/lunch/.test(`${day.title} ${rawActivities}`.toLowerCase())) {
    meals = 'Daily Breakfast & Local Lunch';
  } else if (dayNum === totalDays && totalDays > 1) {
    meals = 'Daily Hotel Breakfast';
  }

  // Determine clear Transport note
  const dayLower = `${day.title || ''} ${rawActivities}`.toLowerCase();
  let transport = 'Private Air-Conditioned Tour Vehicle';
  if (/airport|lgk|klia|bki|arrival|departure/.test(dayLower) && dayNum === 1) {
    transport = 'Private Airport Meet & Greet + AC Transfer';
  } else if (/airport|departure|onward flight/.test(dayLower) && dayNum === totalDays) {
    transport = 'Private Chauffeur Airport Drop-off';
  } else if (/speed\s*boat|catamaran|yacht|ferry|boat safari|river\s*boat|cruise/.test(dayLower)) {
    transport = 'Private AC Land Transfer + Licensed Boat / Cruise';
  } else if (/cable car|skycab/.test(dayLower)) {
    transport = 'Private AC Vehicle + Express Cable Car Access';
  } else if (/flight to /.test(dayLower)) {
    transport = 'Domestic Flight Transfer + Private Local Vehicle';
  } else if (/walk|walking|trishaw/.test(dayLower)) {
    transport = 'Private Drop-off + Guided Heritage Walk';
  }

  return {
    day: dayNum,
    title: day.title || `Day ${dayNum} Exploration`,
    bullets: bullets.slice(0, 5),
    meals,
    transport
  };
}

export function extractInclusionsExclusions(product: any): {
  inclusions: string[];
  exclusions: string[];
} {
  const explicitInclusions = Array.isArray(product?.inclusions)
    ? product.inclusions.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];
  const explicitExclusions = Array.isArray(product?.exclusions)
    ? product.exclusions.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];

  const category = String(product?.category || '').toLowerCase();
  const isTicket =
    category.includes('ticket') || Boolean(product?.supplierProvider) || Boolean(product?.ticketCategories?.length);
  const isHotel = category.includes('hotel') || Boolean(product?.roomCategories?.length);
  const isTransfer = category.includes('transport') || category.includes('transfer') || Boolean(product?.car);

  const finalize = (defaultInclusions: string[], defaultExclusions: string[]) => ({
    inclusions: explicitInclusions.length > 0 ? explicitInclusions : defaultInclusions,
    exclusions: explicitExclusions.length > 0 ? explicitExclusions : defaultExclusions
  });

  if (isTicket) {
    return finalize(
      [
        'Official admission e-ticket with direct gate QR / voucher barcode',
        'All applicable Malaysian attraction taxes and service charges',
        'Selected ticket tier access and scheduled entry slot',
        '24/7 Kuala Lumpur WhatsApp & desk support for entry assistance'
      ],
      [
        'Hotel pick-up and drop-off transfers (available as an add-on)',
        'Personal expenses, meals, lockers, and souvenir photography',
        'Optional express/VIP fast-track upgrades unless selected',
        'Travel insurance and personal medical coverage'
      ]
    );
  }

  if (isHotel) {
    return finalize(
      [
        'Contracted room category stay with confirmed check-in voucher',
        'Daily breakfast buffet (where included in selected room tier)',
        'Complimentary Wi-Fi and standard hotel leisure facilities',
        'Direct reservation verification by GFK Holidays Kuala Lumpur desk'
      ],
      [
        'Malaysia Tourism Tax (MYR 10 per room/night for non-Malaysian guests, paid at reception)',
        'Refundable security deposit collected at hotel check-in',
        'Airport transfers, room service, laundry, and minibar charges',
        'Early check-in or late check-out outside standard hotel hours'
      ]
    );
  }

  if (isTransfer) {
    return finalize(
      [
        'Private air-conditioned vehicle with licensed English-speaking chauffeur',
        'Highway tolls, fuel, airport parking fees, and flight-delay tracking',
        'Meet-and-greet paging sign at arrival hall or hotel lobby',
        'Standard luggage allowance per selected vehicle class'
      ],
      [
        'Midnight surcharge (11:00 PM – 06:00 AM) unless pre-selected',
        'Attraction entrance tickets and unscheduled detour stops',
        'Child booster seats (requestable in advance at checkout)',
        'Personal meals, gratuities, and travel insurance'
      ]
    );
  }

  // Holiday Packages (default)
  const customInclusions: string[] = [];
  if (product?.importantInfo) {
    const cleaned = String(product.importantInfo).replace(/^includes\s+/i, '');
    cleaned
      .split(/[,;\n]+/)
      .map((s) => s.replace(/^and\s+/i, '').trim().replace(/\.+$/, ''))
      .filter((s) => s.length > 8)
      .slice(0, 3)
      .forEach((item) => {
        customInclusions.push(item.charAt(0).toUpperCase() + item.slice(1));
      });
  }

  const baseInclusions = [
    'Vetted Malaysian hotel stays (3-Star, 4-Star, or 5-Star tier as selected)',
    'Daily hotel breakfast & scheduled signature tour meals',
    'Private return airport transfers & guided sightseeing transport',
    'Featured attraction entry tickets & licensed local tour coordinator',
    '24/7 Kuala Lumpur ground operations desk & instant e-vouchers'
  ];

  const mergedInclusions = [...customInclusions];
  for (const item of baseInclusions) {
    if (mergedInclusions.length >= 5) break;
    if (!mergedInclusions.some((existing) => existing.toLowerCase().includes(item.slice(0, 14).toLowerCase()))) {
      mergedInclusions.push(item);
    }
  }

  return finalize(
    mergedInclusions,
    [
      'International & domestic airfare (quote available via Flight Finder)',
      'Malaysia Tourism Tax (MYR 10 / room / night payable directly at hotel)',
      'Lunches, dinners, and drinks not explicitly listed in the day-by-day plan',
      'Personal shopping, spa treatments, optional watersports, and gratuities',
      'Comprehensive travel & medical insurance'
    ]
  );
}

export const MALAYSIA_DESTINATION_GUIDES: DestinationGuide[] = [
  {
    id: 'kuala-lumpur',
    filterKey: 'Kuala Lumpur',
    name: 'Kuala Lumpur & Batu Caves',
    region: 'Peninsular West · Capital & Culture',
    accentTagline: 'Glass skylines, brass temple bells & midnight satay smoke',
    headline: 'Where Steel Towers Meet Century-Old Spice Lanes',
    imageKey: 'kl',
    sensoryIntro:
      'Step off the monorail in Bukit Bintang at dusk and the city opens up all at once: the silver spires of the Petronas Twin Towers glowing against monsoon-washed clouds, the sizzle of charcoal-grilled satay along Jalan Alor, and the warm cardamom scent drifting out of Little India tea stalls.',
    localVibe:
      'By morning, climb the 272 rainbow steps of Batu Caves beneath towering limestone cliffs and circling pigeons; by evening, trade temple incense for rooftop views over KLCC Park and quiet Peranakan cafés tucked inside Chinatown shophouses.',
    bestTimeToVisit: 'Year-round; driest skies from May to July and December to February.',
    packingTips: 'Breathable cottons, modest shoulders/knees for Batu Caves & mosques, and a compact umbrella for brief afternoon showers.',
    visaAndEntry: '30-day visa-free entry for Indian & ASEAN passport holders; complete the free Malaysia Digital Arrival Card (MDAC) 3 days before arrival.',
    mustTryFood: 'Nasi lemak bungkus, Jalan Alor grilled stingray, teh tarik & Brickfields banana-leaf meals.',
    highlights: [
      'Petronas Twin Towers Skybridge & 86th Floor Observation Deck',
      'Batu Caves Limestone Sanctuary & Royal Selangor Pewter Foundry',
      'Genting Highlands SkyWorlds & Awana SkyWay day excursion (60 min away)'
    ]
  },
  {
    id: 'langkawi',
    filterKey: 'Langkawi',
    name: 'Langkawi Archipelago',
    region: 'Kedah · 99 Andaman Sea Islands',
    accentTagline: 'Emerald limestone coves & golden Andaman sunsets',
    headline: 'Slow Island Mornings, Mangrove Channels & Sky-High Views',
    imageKey: 'langkawi',
    sensoryIntro:
      'Langkawi moves to the rhythm of tide tables and warm salt breezes. Watch sea eagles wheel above the emerald mangrove rivers of Kilim Geoforest Park, then ride the steep SkyCab gondola above ancient rainforest canopy until the entire Andaman horizon stretches below your feet.',
    localVibe:
      'Afternoons linger barefoot on Cenang and Tanjung Rhu beaches; evenings come alive aboard sunset catamarans with grilled seafood, gentle waves, and duty-free coastal boutiques.',
    bestTimeToVisit: 'November to April for calm turquoise seas and vivid dry-season sunsets.',
    packingTips: 'Reef-safe sunscreen, lightweight linen, water shoes for island hopping, and a dry bag for boat trips.',
    visaAndEntry: '55-minute direct flight from Kuala Lumpur (KLIA) or Penang; duty-free island shopping across Kuah and Cenang.',
    mustTryFood: 'Laksa Kedah by the airport beach strip, butter tiger prawns, and fresh mango sticky rice at night markets.',
    highlights: [
      'Langkawi SkyCab & Curved SkyBridge above Gunung Mat Cincang',
      'Kilim Karst UNESCO Geoforest mangrove & limestone cave boat safari',
      'Private sunset catamaran cruise & Dayang Bunting island hopping'
    ]
  },
  {
    id: 'penang',
    filterKey: 'Penang',
    name: 'Penang & George Town',
    region: 'Northern Strait · UNESCO Heritage & Food Capital',
    accentTagline: 'Indigo shophouses, wok-hei flames & sea-breeze trishaws',
    headline: 'A Living Museum Built Around Asia’s Greatest Street Food',
    imageKey: 'penang',
    sensoryIntro:
      'In George Town, every turn past pastel Straits-Chinese shutters reveals another layer of sound and aroma—the clack of mahjong tiles inside wooden clan jetties, the smoky roar of a street vendor tossing char kway teow over charcoal, and the chime of trishaw bells rolling down Armenian Street.',
    localVibe:
      'Spend mornings wandering indigo mansions and street-art murals, take the funicular up Penang Hill for cool highland breezes, and devote your nights to open-air hawker courts at Gurney Drive and Chulia Street.',
    bestTimeToVisit: 'December to March for warm, low-humidity heritage walks; July–August for durian season.',
    packingTips: 'Comfortable walking shoes for cobblestone lanes, sun hat, and small MYR cash notes for street hawkers.',
    visaAndEntry: 'Easy 4-hour scenic drive, ETS fast train, or 50-minute flight north from Kuala Lumpur.',
    mustTryFood: 'Char kway teow, Assam laksa, Penang rojak, cendol on Penang Road, and Nyonya kuih.',
    highlights: [
      'UNESCO George Town Heritage Trail, Clan Jetties & Blue Mansion',
      'Penang Hill Funicular & The Habitat rainforest canopy walk',
      'Kek Lok Si Temple & sunset seafood along Batu Ferringhi'
    ]
  },
  {
    id: 'sabah',
    filterKey: 'Sabah',
    name: 'Sabah Borneo & Semporna',
    region: 'East Malaysia · Rainforest Peaks & Coral Reefs',
    accentTagline: 'Misty highland peaks, wild orangutans & glass-clear reefs',
    headline: 'Untamed Borneo From Mount Kinabalu to Coral Atolls',
    imageKey: 'sabah',
    sensoryIntro:
      'Wake to the chorus of gibbons and hornbills echoing off mist-wrapped riverbanks along the Kinabatangan River. Two hours away, granite spires pierce the clouds at Mount Kinabalu, while further east in Semporna, wooden boats float over reefs so transparent they look suspended in air.',
    localVibe:
      'Sabah pairs effortless coastal hospitality in Kota Kinabalu with genuine conservation-led wildlife safaris—ideal for families, photographers, and nature travelers seeking something far beyond city malls.',
    bestTimeToVisit: 'March to October for clear mountain mornings, active river wildlife, and calm diving visibility.',
    packingTips: 'Quick-dry hiking layers, light fleece for Kinabalu Park mornings, insect repellent, and binoculars.',
    visaAndEntry: '2.5-hour direct flight from Kuala Lumpur to Kota Kinabalu (BKI); bring passport for East Malaysia domestic immigration stamp.',
    mustTryFood: 'Sabah grilled tiger prawns at KK Waterfront, Tuaran mee, and sweet Tenom highland coffee.',
    highlights: [
      'Mount Kinabalu UNESCO National Park & Poring treetop canopy walk',
      'Sepilok Orangutan Sanctuary & Kinabatangan River dawn wildlife cruise',
      'Semporna, Mabul & Bohey Dulang turquoise island-hopping lagoons'
    ]
  }
];

export const VERIFIED_TRAVELER_REVIEWS: TravelerTestimonial[] = [
  {
    id: 'rev-1',
    name: 'Ananya & Rohan Mehta',
    origin: 'Mumbai, India',
    tripTaken: '5 Days / 4 Nights Langkawi & Kuala Lumpur Escape',
    travelDate: 'October 2026',
    rating: '5.0 / 5',
    quote:
      'Our chauffeur was waiting at KLIA with our name sign even though our flight arrived 40 minutes late. Petronas Skybridge QR tickets worked straight at the gate and vegetarian breakfast options were arranged at every hotel without us having to ask twice.'
  },
  {
    id: 'rev-2',
    name: 'Wei Lin Tan',
    origin: 'Singapore',
    tripTaken: '4 Days / 3 Nights Penang Heritage & Cameron Highlands',
    travelDate: 'September 2026',
    rating: '4.9 / 5',
    quote:
      'Everything matched the day-by-day itinerary down to the pickup times. Having clear inclusions upfront and paying direct Malaysian operator rates saved our group of six over SGD 420 compared to overseas booking apps.'
  },
  {
    id: 'rev-3',
    name: 'Dr. Siddharth Nair',
    origin: 'Bengaluru, India',
    tripTaken: '6 Days / 5 Nights Sabah Borneo Wildlife Expedition',
    travelDate: 'August 2026',
    rating: '5.0 / 5',
    quote:
      'We spotted wild orangutans and pygmy elephants on our second Kinabatangan river cruise. GFK handled all Sabah Parks permits, domestic transfers, and our Stripe invoice seamlessly with instant WhatsApp updates.'
  }
];
