import { ServiceOption, TicketCategory, RoomCategory } from '../types';

export type AdminServiceKind = 'tickets' | 'packages' | 'hotels' | 'transport';

export const WIZARD_PRODUCT_LANGUAGES = [
  'English',
  'Bahasa Melayu',
  'Hindi',
  'Tamil',
  'Mandarin Chinese',
  'Arabic',
  'Japanese',
  'Korean'
];

export interface WizardCategoryDefinition {
  id: string;
  label: string;
  description: string;
  recommendedKind: AdminServiceKind;
}

export const WIZARD_PRODUCT_CATEGORIES: WizardCategoryDefinition[] = [
  {
    id: 'Entry ticket',
    label: 'Entry ticket',
    description: 'Entry to an attraction, landmark, theme park, observation deck, show, or event',
    recommendedKind: 'tickets'
  },
  {
    id: 'Tour',
    label: 'Tour',
    description: 'Guided walking tours, day trips, multi-day holiday packages, city cruises, etc.',
    recommendedKind: 'packages'
  },
  {
    id: 'City card',
    label: 'City card',
    description: 'A pass bundling multiple attractions and/or city transport within Malaysia',
    recommendedKind: 'tickets'
  },
  {
    id: 'Hop-on hop-off ticket',
    label: 'Hop-on hop-off ticket',
    description: 'Open-top hop-on hop-off sightseeing bus, ferry, or cable car pass',
    recommendedKind: 'tickets'
  },
  {
    id: 'Hotel & Resort Stay',
    label: 'Hotel & Resort Stay',
    description: 'Contracted 3-star to 5-star hotel rooms, family suites, and island resorts',
    recommendedKind: 'hotels'
  },
  {
    id: 'Private Transfer & Vehicle',
    label: 'Private Transfer & Vehicle',
    description: 'KLIA airport pickups, intercity private cars, MPVs, and group charter vans',
    recommendedKind: 'transport'
  },
  {
    id: 'Transport experience',
    label: 'Transport experience',
    description: 'Scenic train rides, island ferry crossings, skyways, or guided overland routes',
    recommendedKind: 'transport'
  },
  {
    id: 'Other',
    label: 'Other / Combo Activity',
    description: 'Nature safaris, boat cruises, dining experiences, or two attractions sold together',
    recommendedKind: 'tickets'
  }
];

export function isCatalogItemLive(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  if (item.publishStatus === 'draft') return false;
  if (item.supplierPublished === false) return false;
  return true;
}

export function getServiceOptionsList(item: any, kind: AdminServiceKind): ServiceOption[] {
  if (!item || typeof item !== 'object') return [];
  if (kind === 'tickets' && Array.isArray(item.ticketCategories)) {
    return item.ticketCategories;
  }
  if (kind === 'hotels' && Array.isArray(item.roomCategories)) {
    return item.roomCategories;
  }
  if (kind === 'packages' && Array.isArray(item.packageOptions)) {
    return item.packageOptions;
  }
  if (kind === 'transport') {
    if (Array.isArray(item.transferOptions) && item.transferOptions.length > 0) {
      return item.transferOptions;
    }
    // Hydrate from legacy car/mpv/van7/van13 fields so every transfer route shows editable options immediately
    const derived: ServiceOption[] = [];
    if (Number(item.car) > 0) {
      derived.push({
        id: 'veh-car',
        vehicleKey: 'car',
        name: 'Private Sedan (1–3 Pax)',
        price: Number(item.car),
        childPrice: 0,
        pax: 3,
        durationLabel: item.durationLabel || 'Private Point-to-Point',
        location: item.meetingPoint || item.location || 'Hotel / Airport Pickup',
        operatingHours: item.timings || '00:00 - 23:59',
        reservePolicy: 'Instant confirmation upon payment',
        cancellationPolicy: item.cancellationPolicy || 'Strict no-cancellation once dispatched',
        description: 'Air-conditioned private sedan with professional chauffeur & luggage space.'
      });
    }
    if (Number(item.mpv) > 0) {
      derived.push({
        id: 'veh-mpv',
        vehicleKey: 'mpv',
        name: 'Private MPV (4–5 Pax)',
        price: Number(item.mpv),
        childPrice: 0,
        pax: 5,
        durationLabel: item.durationLabel || 'Private Point-to-Point',
        location: item.meetingPoint || item.location || 'Hotel / Airport Pickup',
        operatingHours: item.timings || '00:00 - 23:59',
        reservePolicy: 'Instant confirmation upon payment',
        cancellationPolicy: item.cancellationPolicy || 'Strict no-cancellation once dispatched',
        description: 'Spacious family MPV with generous luggage capacity & door-to-door pickup.'
      });
    }
    if (Number(item.van7) > 0) {
      derived.push({
        id: 'veh-van7',
        vehicleKey: 'van7',
        name: 'Executive Van (6–7 Pax)',
        price: Number(item.van7),
        childPrice: 0,
        pax: 7,
        durationLabel: item.durationLabel || 'Private Point-to-Point',
        location: item.meetingPoint || item.location || 'Hotel / Airport Pickup',
        operatingHours: item.timings || '00:00 - 23:59',
        reservePolicy: 'Instant confirmation upon payment',
        cancellationPolicy: item.cancellationPolicy || 'Strict no-cancellation once dispatched',
        description: 'Comfortable executive van ideal for families and small tour groups.'
      });
    }
    if (Number(item.van13) > 0) {
      derived.push({
        id: 'veh-van13',
        vehicleKey: 'van13',
        name: 'Large Group Van (8–13 Pax)',
        price: Number(item.van13),
        childPrice: 0,
        pax: 13,
        durationLabel: item.durationLabel || 'Private Point-to-Point',
        location: item.meetingPoint || item.location || 'Hotel / Airport Pickup',
        operatingHours: item.timings || '00:00 - 23:59',
        reservePolicy: 'Instant confirmation upon payment',
        cancellationPolicy: item.cancellationPolicy || 'Strict no-cancellation once dispatched',
        description: 'High-roof commuter van with dedicated driver and large luggage bay.'
      });
    }
    return derived;
  }
  return [];
}

export function getStartingCatalogPriceMyr(item: any, kind: AdminServiceKind): number {
  if (!item || typeof item !== 'object') return 0;
  const directBase =
    kind === 'packages'
      ? Number(item.base_price ?? item.price ?? 0)
      : kind === 'transport'
      ? Number(item.car || item.mpv || item.van7 || item.van13 || 0)
      : Number(item.price ?? item.base_price ?? 0);

  const opts = getServiceOptionsList(item, kind);
  const optPrices = opts
    .map((o) => Number(o?.price) || 0)
    .filter((n) => n > 0);

  if (directBase > 0 && optPrices.length > 0) {
    return Math.min(directBase, ...optPrices);
  }
  if (optPrices.length > 0) {
    return Math.min(...optPrices);
  }
  return Math.max(0, directBase);
}

export function computeDiscountPercent(adultPrice: number, originalPrice?: number): number {
  const sell = Number(adultPrice) || 0;
  const orig = Number(originalPrice) || 0;
  if (orig <= 0 || sell <= 0 || orig <= sell) return 0;
  return Math.round(((orig - sell) / orig) * 100);
}

export function buildOptionPresetsForKind(
  kind: AdminServiceKind,
  basePrice = 0,
  baseChildPrice?: number,
  defaultLocation = '',
  defaultHours = '09:00 - 18:00'
): ServiceOption[] {
  const safeAdult = Math.max(0, Number(basePrice) || 0);
  const safeChild =
    baseChildPrice !== undefined && Number(baseChildPrice) >= 0
      ? Number(baseChildPrice)
      : Math.round(safeAdult * 0.75);

  if (kind === 'tickets') {
    return [
      {
        id: `opt-${Date.now()}-my`,
        name: 'Admission Ticket (Malaysian MyKad)',
        price: safeAdult || 85,
        childPrice: safeChild || 60,
        originalPrice: safeAdult ? Math.round(safeAdult * 1.1) : 95,
        durationLabel: '2 hours',
        location: defaultLocation || 'Main Entrance',
        operatingHours: defaultHours,
        spotsLeft: 8,
        reservePolicy: 'Reserve now and pay later',
        cancellationPolicy: 'Free cancellation up to 24 hours before',
        description: 'Official discounted entry pass for Malaysian citizens with instant QR confirmation.'
      },
      {
        id: `opt-${Date.now()}-intl`,
        name: 'Admission Ticket (Non-Malaysian)',
        price: safeAdult ? Math.round(safeAdult * 1.6) : 145,
        childPrice: safeAdult ? Math.round(safeAdult * 1.2) : 110,
        originalPrice: safeAdult ? Math.round(safeAdult * 1.8) : 165,
        durationLabel: '2 hours',
        location: defaultLocation || 'Main Entrance',
        operatingHours: defaultHours,
        spotsLeft: 8,
        reservePolicy: 'Reserve now and pay later',
        cancellationPolicy: 'Free cancellation up to 24 hours before',
        description: 'International visitor admission pass with mobile e-voucher entry.'
      }
    ];
  }

  if (kind === 'packages') {
    return [
      {
        id: `opt-${Date.now()}-3s`,
        name: '3-Star Hotel Package (Standard Comfort)',
        price: safeAdult || 890,
        childPrice: safeChild || 670,
        originalPrice: safeAdult ? Math.round(safeAdult * 1.15) : 1020,
        durationLabel: '4 Days / 3 Nights',
        location: defaultLocation || 'Kuala Lumpur & Surroundings',
        operatingHours: 'Flexible Daily Departures',
        spotsLeft: 10,
        reservePolicy: 'Reserve with 30% deposit or pay in full',
        cancellationPolicy: 'Availability verified before confirmation',
        description: 'Hand-picked 3-star central city hotel, daily breakfast & private transfers.'
      },
      {
        id: `opt-${Date.now()}-4s`,
        name: '4-Star Boutique Package (Most Popular)',
        price: safeAdult ? safeAdult + 280 : 1170,
        childPrice: safeChild ? safeChild + 210 : 880,
        originalPrice: safeAdult ? Math.round((safeAdult + 280) * 1.15) : 1345,
        durationLabel: '4 Days / 3 Nights',
        location: defaultLocation || 'City Center',
        operatingHours: 'Flexible Daily Departures',
        spotsLeft: 6,
        reservePolicy: 'Reserve with 30% deposit or pay in full',
        cancellationPolicy: 'Availability verified before confirmation',
        description: 'Prime 4-star downtown hotel near landmarks, buffet breakfast & priority tours.'
      }
    ];
  }

  if (kind === 'hotels') {
    return [
      {
        id: `opt-${Date.now()}-dlx`,
        name: 'Deluxe King / Twin Room (Breakfast Included)',
        price: safeAdult || 320,
        childPrice: safeChild || 0,
        originalPrice: safeAdult ? Math.round(safeAdult * 1.18) : 380,
        pax: 2,
        durationLabel: 'Check-in 15:00 · Check-out 12:00',
        location: defaultLocation || 'City Center',
        operatingHours: '24-Hour Front Desk',
        spotsLeft: 5,
        reservePolicy: 'Verify room allotment first',
        cancellationPolicy: 'Strict No-Cancellation once settled',
        description: 'Spacious Deluxe King or Twin room with daily buffet breakfast for 2 guests.'
      },
      {
        id: `opt-${Date.now()}-fam`,
        name: 'Family Connecting Suite (Up to 4 Guests)',
        price: safeAdult ? Math.round(safeAdult * 1.55) : 495,
        childPrice: safeChild || 0,
        originalPrice: safeAdult ? Math.round(safeAdult * 1.8) : 575,
        pax: 4,
        durationLabel: 'Check-in 15:00 · Check-out 12:00',
        location: defaultLocation || 'City Center',
        operatingHours: '24-Hour Front Desk',
        spotsLeft: 3,
        reservePolicy: 'Verify room allotment first',
        cancellationPolicy: 'Strict No-Cancellation once settled',
        description: 'Large two-bed family suite ideal for parents & children with pool access.'
      }
    ];
  }

  // transfers
  return [
    {
      id: `opt-${Date.now()}-car`,
      vehicleKey: 'car',
      name: 'Private Sedan (1–3 Pax)',
      price: safeAdult || 150,
      childPrice: 0,
      originalPrice: safeAdult ? Math.round(safeAdult * 1.12) : 170,
      pax: 3,
      durationLabel: '60 - 75 minutes',
      location: defaultLocation || 'KLIA Arrival Hall / Hotel Lobby',
      operatingHours: '00:00 - 23:59 (24/7)',
      spotsLeft: 8,
      reservePolicy: 'Instant confirmation upon payment',
      cancellationPolicy: 'Free cancellation up to 24 hours before pickup',
      description: 'Private air-conditioned sedan with dedicated chauffeur and flight tracking.'
    },
    {
      id: `opt-${Date.now()}-mpv`,
      vehicleKey: 'mpv',
      name: 'Private MPV (4–5 Pax)',
      price: safeAdult ? Math.round(safeAdult * 1.35) : 210,
      childPrice: 0,
      originalPrice: safeAdult ? Math.round(safeAdult * 1.5) : 240,
      pax: 5,
      durationLabel: '60 - 75 minutes',
      location: defaultLocation || 'KLIA Arrival Hall / Hotel Lobby',
      operatingHours: '00:00 - 23:59 (24/7)',
      spotsLeft: 6,
      reservePolicy: 'Instant confirmation upon payment',
      cancellationPolicy: 'Free cancellation up to 24 hours before pickup',
      description: 'Comfortable family MPV with extra luggage capacity & door-to-door drop-off.'
    }
  ];
}

export function sanitizeServiceOptionsForSave(
  options: ServiceOption[],
  kind: AdminServiceKind
): TicketCategory[] | RoomCategory[] | ServiceOption[] {
  const cleaned = (Array.isArray(options) ? options : [])
    .filter((o) => o && String(o.name || '').trim().length > 0)
    .map((o, idx) => {
      const adultPrice = Math.max(0, Number(o.price) || 0);
      const childPrice =
        o.childPrice !== undefined && o.childPrice !== null && String(o.childPrice) !== ''
          ? Math.max(0, Number(o.childPrice) || 0)
          : undefined;
      const originalPrice =
        o.originalPrice !== undefined && Number(o.originalPrice) > adultPrice
          ? Math.round(Number(o.originalPrice))
          : undefined;
      const spotsLeft =
        o.spotsLeft !== undefined && o.spotsLeft !== null && Number(o.spotsLeft) > 0
          ? Math.round(Number(o.spotsLeft))
          : null;

      const base: any = {
        ...o,
        id: o.id || `opt-${idx + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: String(o.name || '').trim(),
        price: adultPrice,
        ...(childPrice !== undefined ? { childPrice } : {}),
        ...(originalPrice !== undefined ? { originalPrice } : {}),
        ...(o.durationLabel?.trim() ? { durationLabel: o.durationLabel.trim() } : {}),
        ...(o.location?.trim() ? { location: o.location.trim() } : {}),
        ...(o.operatingHours?.trim() ? { operatingHours: o.operatingHours.trim() } : {}),
        ...(spotsLeft !== null ? { spotsLeft } : {}),
        ...(o.reservePolicy?.trim() ? { reservePolicy: o.reservePolicy.trim() } : {}),
        ...(o.cancellationPolicy?.trim() ? { cancellationPolicy: o.cancellationPolicy.trim() } : {}),
        description: String(o.description || '').trim()
      };

      if (kind === 'hotels') {
        base.pax = Math.max(1, Math.round(Number(o.pax) || 2));
      }
      return base;
    });

  return cleaned;
}
