import { GlobalSettings } from '../types';

export interface SeoUpdateInput {
  path: string;
  countryCode?: string;
  currency?: string;
  globalSettings: GlobalSettings;
  product?: any;
  imageMap?: Record<string, string>;
}

const PRIVATE_NOINDEX_PATHS = new Set([
  '/admin',
  '/checkout',
  '/booking-success',
  '/agent'
]);

const DEFAULT_HOME_TITLE = 'GFK Holidays | Malaysia Tours – India, MY, SG & SEA';
const DEFAULT_HOME_DESC =
  'Book Malaysia tours, tickets, hotels & transfers direct with GFK Holidays. Instant INR, MYR & SGD rates for India, Malaysia, Singapore & SEA travelers.';

function upsertMetaTag(attrName: 'name' | 'property', attrValue: string, content: string) {
  if (typeof document === 'undefined' || !content) return;
  let el = document.head.querySelector(`meta[${attrName}="${attrValue}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLinkTag(rel: string, href: string, hreflang?: string) {
  if (typeof document === 'undefined' || !href) return;
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.head.querySelector(selector) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    if (hreflang) el.setAttribute('hreflang', hreflang);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function upsertDynamicJsonLd(payload: Record<string, any> | null) {
  if (typeof document === 'undefined') return;
  const scriptId = 'gfk-dynamic-jsonld';
  const existing = document.getElementById(scriptId);
  if (!payload) {
    if (existing) existing.remove();
    return;
  }
  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(payload);
}

function clampLength(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function resolveRegionLabel(countryCode?: string): {
  ogLocale: string;
  marketLabel: string;
  currencyCode: string;
} {
  const code = String(countryCode || '').toUpperCase();
  if (code === 'MY') {
    return { ogLocale: 'en_MY', marketLabel: 'Malaysia', currencyCode: 'MYR' };
  }
  if (code === 'SG') {
    return { ogLocale: 'en_SG', marketLabel: 'Singapore & SEA', currencyCode: 'SGD' };
  }
  return { ogLocale: 'en_IN', marketLabel: 'India, Malaysia & SEA', currencyCode: 'INR' };
}

function resolveRouteSeo(input: SeoUpdateInput): {
  title: string;
  description: string;
  keywords: string;
  robots: string;
  ogType: string;
  image: string;
  canonicalPath: string;
} {
  const { path, globalSettings, product, imageMap, countryCode } = input;
  const defaultKeywords = globalSettings.seoKeywords || '';
  const defaultImage =
    typeof window !== 'undefined'
      ? `${window.location.origin}/android-chrome-512x512.png`
      : '/android-chrome-512x512.png';

  const isNoIndex = PRIVATE_NOINDEX_PATHS.has(path);
  const robots = isNoIndex ? 'noindex, nofollow' : 'index, follow';

  if (path === '/package' && product) {
    const rawName = String(product.title || product.name || 'Malaysia Travel Experience').trim();
    const regionText = resolveRegionLabel(countryCode).marketLabel;
    const rawDest = String(product.destination || product.location || 'Malaysia').trim();
    const rawDesc = String(product.description || product.overview || '').trim();
    const productImage =
      product.imageUrl ||
      (product.imageKey && imageMap?.[product.imageKey]) ||
      defaultImage;

    const title = clampLength(`${rawName} | GFK Holidays`, 58);
    const fallbackDesc = `Book ${rawName} in ${rawDest} direct with GFK Holidays. Live INR, MYR & SGD rates for ${regionText} travelers with instant confirmation.`;
    const description = clampLength(
      rawDesc && rawDesc.length >= 90 ? `${rawDesc} Instant booking in INR, MYR & SGD.` : fallbackDesc,
      158
    );

    return {
      title,
      description,
      keywords: `${rawName}, ${rawDest} travel package, ${defaultKeywords}`,
      robots,
      ogType: 'product',
      image: productImage,
      canonicalPath: `/package?id=${encodeURIComponent(String(product.id || ''))}`
    };
  }

  switch (path) {
    case '/search':
      return {
        title: 'Malaysia Holiday Packages – India, MY & SG Deals',
        description:
          'Browse curated Malaysia holiday packages from India, Malaysia & Singapore. Langkawi, KL, Genting & Sabah itineraries priced live in INR, MYR & SGD.',
        keywords: `Malaysia tour packages from India, Singapore to Malaysia tour packages, Kuala Lumpur holiday deals, ${defaultKeywords}`,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/search'
      };
    case '/tickets':
      return {
        title: 'Malaysia Attraction Tickets | KL, Genting & Sunway',
        description:
          'Book Petronas Twin Towers, Genting SkyWorlds, Sunway Lagoon & Langkawi SkyCab e-tickets direct. Instant QR entry for India, Malaysia & SG visitors.',
        keywords: `Malaysia attraction tickets, Petronas Twin Towers tickets INR MYR SGD, Genting SkyWorlds pass, Sunway Lagoon tickets, ${defaultKeywords}`,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/tickets'
      };
    case '/hotels':
      return {
        title: 'Malaysia Contracted Hotels | KL, Langkawi & Genting',
        description:
          'Reserve direct 3-to-5 star hotel allotments across Kuala Lumpur, Langkawi, Penang & Genting Highlands. Best INR, MYR & SGD rates for Asia travelers.',
        keywords: `Malaysia hotel booking India, Kuala Lumpur contracted hotels, Langkawi resorts MYR INR SGD, Genting hotels from Singapore, ${defaultKeywords}`,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/hotels'
      };
    case '/transport':
      return {
        title: 'KLIA & Singapore-Johor Private Transfers | GFK',
        description:
          'Book KLIA airport chauffeurs, Genting day cars & Singapore-Changi to Johor or Kuala Lumpur private MPV transfers with GFK Holidays Malaysia.',
        keywords: `KLIA airport transfer, Singapore to Kuala Lumpur private car, Changi to Johor Bahru transfer, Malaysia MPV charter, ${defaultKeywords}`,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/transport'
      };
    case '/flights':
      return {
        title: 'India, Singapore & Malaysia Flights | GFK Holidays',
        description:
          'Request instant Malaysia domestic & regional flight fares from Delhi, Mumbai, Bengaluru & Singapore to Kuala Lumpur, Langkawi, Penang & Sabah.',
        keywords: `India to Kuala Lumpur flights, Singapore to Langkawi flights, Malaysia Airlines AirAsia group fares, ${defaultKeywords}`,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/flights'
      };
    case '/cruises':
      return {
        title: 'Malaysia Cruises & Langkawi Sunset Yacht Charters',
        description:
          'Sail Langkawi Andaman sunset cruises, Sabah island hopping & Putrajaya dinner boats. Direct operator rates in INR, MYR & SGD for regional guests.',
        keywords: `Langkawi sunset cruise, Malaysia yacht charter, Sabah island boat tour, Singapore cruise connection, ${defaultKeywords}`,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/cruises'
      };
    case '/restaurants':
      return {
        title: 'Malaysia Dining Experiences & Revolving Restaurants',
        description:
          'Reserve KL Tower Atmosphere 360 dining, Indian vegetarian/Jain & Halal curated meal experiences across Kuala Lumpur, Penang & Langkawi.',
        keywords: `Malaysia dining tours, Indian vegetarian dining Kuala Lumpur, Atmosphere 360 KL Tower dinner, Penang food tour, ${defaultKeywords}`,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/restaurants'
      };
    case '/visa':
      return {
        title: 'Malaysia MDAC, eVisa & Outbound Visa Desk | GFK Holidays',
        description:
          'File Malaysia MDAC digital arrival cards, 30-day tourist eVisas, Singapore twin-country filing & outbound tourist visas with GFK Holidays.',
        keywords: `Malaysia MDAC arrival card, Malaysia 30 day eVisa India, Singapore visa from Malaysia, GFK Holidays visa desk, ${defaultKeywords}`,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/visa'
      };
    case '/marketplaces':
      return {
        title: 'Verified OTA Partner Tours | Viator, Klook & GYG',
        description:
          'Book GFK Holidays tours listed on GetYourGuide, Viator, Trip.com & Klook directly at DMC net savings across India, Malaysia, Singapore & SEA.',
        keywords: `GetYourGuide Malaysia supplier, Viator Malaysia DMC, Klook Trip.com Malaysia partner, ${defaultKeywords}`,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/marketplaces'
      };
    case '/terms':
      return {
        title: 'Terms, No-Cancellation & Payout Policy | GFK Holidays',
        description:
          'Official booking terms for GFK Holidays Malaysia covering 30% package deposits, instant & verification tickets, 15/30-day open validity, ticket transfer rules, and 30-day Stripe payout settlement.',
        keywords: `GFK Holidays terms, Malaysia tour booking policy, attraction ticket validity, Stripe settlement refund policy, ${defaultKeywords}`,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/terms'
      };
    case '/my-bookings':
      return {
        title: 'My Trips & Official E-Vouchers | GFK Holidays',
        description:
          'Look up your GFK Holidays Malaysia booking status, payment receipt, customisations, day-by-day itinerary, and downloadable E-Voucher.',
        keywords: defaultKeywords,
        robots: 'noindex, nofollow',
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/my-bookings'
      };
    case '/admin':
      return {
        title: 'GFK Holidays — Operations & CMS Console',
        description: 'Internal operations management console for GFK Holidays Malaysia.',
        keywords: '',
        robots: 'noindex, nofollow',
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/admin'
      };
    default: {
      const cmsTitle = globalSettings.seoTitle?.trim() || DEFAULT_HOME_TITLE;
      const cmsDesc = globalSettings.seoDescription?.trim() || DEFAULT_HOME_DESC;
      return {
        title: clampLength(cmsTitle, 60),
        description: clampLength(cmsDesc, 160),
        keywords: defaultKeywords,
        robots,
        ogType: 'website',
        image: defaultImage,
        canonicalPath: '/'
      };
    }
  }
}

export function applyDynamicSeo(input: SeoUpdateInput) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const { title, description, keywords, robots, ogType, image, canonicalPath } =
    resolveRouteSeo(input);
  const { ogLocale, currencyCode } = resolveRegionLabel(input.countryCode);
  const origin = window.location.origin;
  const canonicalUrl = `${origin}${canonicalPath}`;

  document.title = title;

  upsertMetaTag('name', 'description', description);
  if (keywords) upsertMetaTag('name', 'keywords', keywords);
  upsertMetaTag('name', 'robots', robots);

  // OpenGraph tags
  upsertMetaTag('property', 'og:type', ogType);
  upsertMetaTag('property', 'og:site_name', 'GFK Holidays Malaysia');
  upsertMetaTag('property', 'og:title', title);
  upsertMetaTag('property', 'og:description', description);
  upsertMetaTag('property', 'og:url', canonicalUrl);
  upsertMetaTag('property', 'og:image', image);
  upsertMetaTag('property', 'og:locale', ogLocale);

  // Twitter / X cards
  upsertMetaTag('name', 'twitter:card', 'summary_large_image');
  upsertMetaTag('name', 'twitter:title', title);
  upsertMetaTag('name', 'twitter:description', description);
  upsertMetaTag('name', 'twitter:image', image);

  // Canonical + Regional hreflang links
  const baseNoQuery = `${origin}${input.path === '/package' ? canonicalPath : input.path === '/' ? '/' : input.path}`;
  const sep = baseNoQuery.includes('?') ? '&' : '?';
  upsertLinkTag('canonical', canonicalUrl);
  upsertLinkTag('alternate', `${baseNoQuery}${sep}region=IN`, 'en-in');
  upsertLinkTag('alternate', `${baseNoQuery}${sep}region=MY`, 'en-my');
  upsertLinkTag('alternate', `${baseNoQuery}${sep}region=SG`, 'en-sg');
  upsertLinkTag('alternate', baseNoQuery, 'en');
  upsertLinkTag('alternate', baseNoQuery, 'x-default');

  // Product / TouristTrip dynamic JSON-LD when viewing a package/hotel/ticket/transfer detail
  if (input.path === '/package' && input.product) {
    const product = input.product;
    const productName = String(product.title || product.name || 'Malaysia Package');
    const baseMyr = Number(product.basePrice || product.retailPrice || product.price || 0);

    upsertDynamicJsonLd({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'TouristTrip',
          name: productName,
          description,
          image,
          touristType: ['India Travelers', 'Malaysia Travelers', 'Singapore & SEA Travelers'],
          provider: {
            '@type': 'TravelAgency',
            name: 'GFK Holidays Sdn Bhd',
            url: origin
          },
          offers: baseMyr > 0
            ? {
                '@type': 'Offer',
                url: canonicalUrl,
                priceCurrency: 'MYR',
                price: String(baseMyr),
                availability: 'https://schema.org/InStock',
                eligibleRegion: ['IN', 'MY', 'SG']
              }
            : undefined
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}/` },
            { '@type': 'ListItem', position: 2, name: productName, item: canonicalUrl }
          ]
        }
      ]
    });
  } else if (input.path !== '/' && !PRIVATE_NOINDEX_PATHS.has(input.path)) {
    const sectionName =
      input.path.replace('/', '').charAt(0).toUpperCase() + input.path.replace('/', '').slice(1);
    upsertDynamicJsonLd({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description,
      url: canonicalUrl,
      inLanguage: ogLocale.replace('_', '-'),
      about: {
        '@type': 'Thing',
        name: `Malaysia ${sectionName} (${currencyCode})`
      },
      isPartOf: {
        '@type': 'WebSite',
        name: 'GFK Holidays Malaysia',
        url: `${origin}/`
      }
    });
  } else {
    upsertDynamicJsonLd(null);
  }
}
