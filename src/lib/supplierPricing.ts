import { GlobalSettings, SupplierApiConfig, Ticket, TicketCategory } from '../types';

export const DEFAULT_SUPPLIER_API_CONFIG: SupplierApiConfig = {
  mode: 'sandbox_test',
  globaltixEnabled: true,
  b2cMarkupPercent: 20,
  b2bMarkupPercent: 10,
  roundingStepMyr: 1,
  autoIssueOnStripePaid: true,
  selectedCountryCodes: ['MY'],
  walletLowBalanceThresholdMyr: 2000,
  asyncTicketWebhookEnabled: true
};

export function getMergedSupplierConfig(
  settings?: Partial<GlobalSettings> | null
): SupplierApiConfig {
  const raw = settings?.supplierApiConfig;
  const rawCountries = Array.isArray(raw?.selectedCountryCodes)
    ? raw.selectedCountryCodes
        .map((c) => String(c || '').trim().toUpperCase())
        .filter((c) => /^[A-Z]{2}$/.test(c))
    : [];
  const selectedCountryCodes = rawCountries.length > 0 ? Array.from(new Set(rawCountries)) : ['MY'];
  const rawThreshold = Number(raw?.walletLowBalanceThresholdMyr);
  const walletLowBalanceThresholdMyr =
    Number.isFinite(rawThreshold) && rawThreshold >= 0
      ? Math.min(500000, Math.round(rawThreshold))
      : DEFAULT_SUPPLIER_API_CONFIG.walletLowBalanceThresholdMyr!;

  return {
    ...DEFAULT_SUPPLIER_API_CONFIG,
    ...(raw || {}),
    b2cMarkupPercent:
      raw?.b2cMarkupPercent !== undefined && Number.isFinite(Number(raw.b2cMarkupPercent))
        ? Math.max(0, Math.min(200, Number(raw.b2cMarkupPercent)))
        : DEFAULT_SUPPLIER_API_CONFIG.b2cMarkupPercent,
    b2bMarkupPercent:
      raw?.b2bMarkupPercent !== undefined && Number.isFinite(Number(raw.b2bMarkupPercent))
        ? Math.max(0, Math.min(200, Number(raw.b2bMarkupPercent)))
        : DEFAULT_SUPPLIER_API_CONFIG.b2bMarkupPercent,
    roundingStepMyr: raw?.roundingStepMyr === 5 ? 5 : 1,
    mode:
      raw?.mode === 'live_production'
        ? 'live_production'
        : raw?.mode === 'uat_staging'
        ? 'uat_staging'
        : 'sandbox_test',
    globaltixEnabled: raw?.globaltixEnabled !== false,
    autoIssueOnStripePaid: raw?.autoIssueOnStripePaid !== false,
    selectedCountryCodes,
    walletLowBalanceThresholdMyr,
    asyncTicketWebhookEnabled: raw?.asyncTicketWebhookEnabled !== false
  };
}

export function applySupplierMarkup(
  wholesaleNetMyr: number,
  markupPercent: number,
  roundingStep: 1 | 5 = 1
): number {
  const net = Math.max(0, Number(wholesaleNetMyr) || 0);
  if (net <= 0) return 0;
  const pct = Math.max(0, Math.min(200, Number(markupPercent) || 0));
  const raw = net * (1 + pct / 100);
  if (roundingStep === 5) {
    return Math.max(1, Math.ceil(raw / 5) * 5);
  }
  return Math.max(1, Math.round(raw));
}

export interface ComputedSupplierRates {
  isSupplierLinked: boolean;
  wholesaleNetMyr: number;
  b2cMarkupPct: number;
  b2bMarkupPct: number;
  b2cSellMyr: number;
  b2bSellMyr: number;
  b2cMarginMyr: number;
  b2bMarginMyr: number;
}

export function computeTicketSellingRates(
  ticket: Partial<Ticket> | null | undefined,
  config?: SupplierApiConfig | null
): ComputedSupplierRates {
  const cfg = config || DEFAULT_SUPPLIER_API_CONFIG;
  const isSupplierLinked = Boolean(
    ticket?.supplierProvider && (ticket?.wholesaleNetMyr || 0) > 0
  );

  if (!isSupplierLinked || !ticket) {
    const basePrice = Math.max(0, Number(ticket?.price) || 0);
    return {
      isSupplierLinked: false,
      wholesaleNetMyr: basePrice,
      b2cMarkupPct: 0,
      b2bMarkupPct: 0,
      b2cSellMyr: basePrice,
      b2bSellMyr: basePrice,
      b2cMarginMyr: 0,
      b2bMarginMyr: 0
    };
  }

  const net = Math.max(0, Number(ticket.wholesaleNetMyr) || 0);
  const b2cMarkupPct =
    ticket.markupOverrideB2cPct !== undefined && Number.isFinite(Number(ticket.markupOverrideB2cPct))
      ? Math.max(0, Math.min(200, Number(ticket.markupOverrideB2cPct)))
      : cfg.b2cMarkupPercent;
  const b2bMarkupPct =
    ticket.markupOverrideB2bPct !== undefined && Number.isFinite(Number(ticket.markupOverrideB2bPct))
      ? Math.max(0, Math.min(200, Number(ticket.markupOverrideB2bPct)))
      : cfg.b2bMarkupPercent;

  const b2cSellMyr = applySupplierMarkup(net, b2cMarkupPct, cfg.roundingStepMyr);
  const b2bSellMyr = applySupplierMarkup(net, b2bMarkupPct, cfg.roundingStepMyr);

  return {
    isSupplierLinked: true,
    wholesaleNetMyr: net,
    b2cMarkupPct,
    b2bMarkupPct,
    b2cSellMyr,
    b2bSellMyr,
    b2cMarginMyr: Math.max(0, b2cSellMyr - net),
    b2bMarginMyr: Math.max(0, b2bSellMyr - net)
  };
}

export function resolveEffectiveTicketPrice(
  ticket: Partial<Ticket> | null | undefined,
  userRole: 'guest' | 'customer' | 'agent' | 'admin',
  agentCommission: number,
  config?: SupplierApiConfig | null
): number {
  if (!ticket) return 0;
  const rates = computeTicketSellingRates(ticket, config);
  if (rates.isSupplierLinked && rates.b2cSellMyr > 0) {
    return userRole === 'agent' ? rates.b2bSellMyr : rates.b2cSellMyr;
  }
  const directBase = Math.max(0, Number(ticket.price) || 0);
  const catPrices = Array.isArray(ticket.ticketCategories)
    ? ticket.ticketCategories
        .map((c) => resolveEffectiveOptionPrice(c, ticket, 'customer', 0, config))
        .filter((n) => n > 0)
    : [];
  const base =
    directBase > 0 && catPrices.length > 0
      ? Math.min(directBase, ...catPrices)
      : catPrices.length > 0
      ? Math.min(...catPrices)
      : directBase;
  if (userRole === 'agent') {
    return Math.round(base * (1 - (Number(agentCommission) || 0) / 100));
  }
  return base;
}

export function resolveEffectiveOptionPrice(
  option: TicketCategory | null | undefined,
  ticket: Partial<Ticket> | null | undefined,
  userRole: 'guest' | 'customer' | 'agent' | 'admin',
  agentCommission: number,
  config?: SupplierApiConfig | null
): number {
  if (!option) return resolveEffectiveTicketPrice(ticket, userRole, agentCommission, config);
  const cfg = config || DEFAULT_SUPPLIER_API_CONFIG;
  if (ticket?.supplierProvider && (option.wholesaleNetMyr || 0) > 0) {
    const b2cPct =
      ticket.markupOverrideB2cPct !== undefined
        ? Number(ticket.markupOverrideB2cPct)
        : cfg.b2cMarkupPercent;
    const b2bPct =
      ticket.markupOverrideB2bPct !== undefined
        ? Number(ticket.markupOverrideB2bPct)
        : cfg.b2bMarkupPercent;
    return applySupplierMarkup(
      Number(option.wholesaleNetMyr) || 0,
      userRole === 'agent' ? b2bPct : b2cPct,
      cfg.roundingStepMyr
    );
  }
  const base = Math.max(0, Number(option.price) || 0);
  if (userRole === 'agent') {
    return Math.round(base * (1 - (Number(agentCommission) || 0) / 100));
  }
  return base;
}

export function applyMarkupToLiveNetRate(
  liveNetMyr: number,
  ticket: Partial<Ticket> | null | undefined,
  userRole: 'guest' | 'customer' | 'agent' | 'admin',
  config?: SupplierApiConfig | null
): { sellMyr: number; netMyr: number; marginMyr: number; appliedMarkupPct: number } {
  const cfg = config || DEFAULT_SUPPLIER_API_CONFIG;
  const netMyr = Math.max(0, Number(liveNetMyr) || 0);
  const b2cPct =
    ticket?.markupOverrideB2cPct !== undefined && Number.isFinite(Number(ticket.markupOverrideB2cPct))
      ? Number(ticket.markupOverrideB2cPct)
      : cfg.b2cMarkupPercent;
  const b2bPct =
    ticket?.markupOverrideB2bPct !== undefined && Number.isFinite(Number(ticket.markupOverrideB2bPct))
      ? Number(ticket.markupOverrideB2bPct)
      : cfg.b2bMarkupPercent;
  const appliedMarkupPct = userRole === 'agent' ? b2bPct : b2cPct;
  const sellMyr = applySupplierMarkup(netMyr, appliedMarkupPct, cfg.roundingStepMyr);
  return {
    sellMyr,
    netMyr,
    marginMyr: Math.max(0, sellMyr - netMyr),
    appliedMarkupPct
  };
}
