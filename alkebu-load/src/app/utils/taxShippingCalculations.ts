/**
 * Unified Tax and Shipping Calculations
 *
 * This is the single source of truth for all tax and shipping calculations.
 * All other files should import from here.
 */

export interface ShippingAddress {
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
}

export interface TaxCalculation {
  rate: number;
  amount: number;
  exempt: boolean;
  breakdown?: {
    stateTax: number;
    localTax: number;
    taxableAmount: number;
  };
}

export interface ShippingCalculation {
  method: string;
  cost: number;
  estimatedDays: number;
}

export interface CartItemForTax {
  product: {
    importSource?: string;
    pricing?: {
      taxCode?: string;
      retailPrice?: number;
      shippingWeight?: number;
    };
    editions?: Array<{
      binding?: string;
      pricing?: {
        shippingWeight?: number;
      };
    }>;
    // Wellness/oils (and fashion) variants — matched against `sku` below.
    variations?: Array<{
      sku?: string;
      weight?: number;
    }>;
  };
  productType: string;
  quantity: number;
  unitPrice: number;
  // The selected variation's sku, when the cart item is a variant product
  // (wellness/oils/fashion). Used to resolve the correct shipped weight from
  // product.variations[] instead of falling back to the per-type default.
  sku?: string;
}

// Tennessee tax rates. These constants are the source of truth: the
// TENNESSEE_STATE_TAX_RATE env var named in older docs is not read.
const TENNESSEE_STATE_TAX_RATE = 0.07; // 7% state tax

// Davidson County (Metro Nashville): 2.25% local option + 0.5% transit surcharge,
// 9.75% combined. Confirmed by the owner 2026-11-17.
const DAVIDSON_COUNTY_LOCAL_TAX_RATE = 0.0275;

const TENNESSEE_LOCAL_TAX_RATES: Record<string, number> = {
  'memphis': 0.0275,       // 2.75%
  'shelby': 0.0275,        // Shelby County
  'knoxville': 0.0225,     // 2.25%
  'knox': 0.0225,          // Knox County
  'chattanooga': 0.0275,   // 2.75%
  'hamilton': 0.0275,      // Hamilton County
};
const DEFAULT_LOCAL_TAX_RATE = 0.0225; // 2.25% default local rate

// The county rate applies to every Davidson County address, not only ones whose city
// line says "Nashville" (Antioch, Madison, Hermitage... are all Metro). The ZIP is the
// primary signal because the city line is free text; the city names are a fallback for
// addresses with a missing or unrecognised ZIP.
//
// ZIPs do not follow county lines exactly. Checked 2026-12-07 against the Census 2020
// ZCTA-to-county relationship file (land-area share per county). Included: ZIPs with
// most of their land in Davidson County; the split ones are 37072 (51%, rest Sumner and
// Robertson), 37080 (59%, rest Cheatham) and 37138 (70%, rest Wilson). Not included:
// ZIPs mainly in a neighbouring county (37027 Brentwood 14% Davidson, 37143 Pegram 19%,
// 37135 Nolensville 8%, 37015 Ashland City 6%, 37086 La Vergne 5%, 37122 Mt. Juliet 1%,
// 37064 Franklin 1%). PO-box ZIPs (37011, 37070, 37116) are not in the Census file and
// follow their post office's county.
const DAVIDSON_COUNTY_ZIPS = new Set([
  '37011', '37013',          // Antioch
  '37070', '37072',          // Goodlettsville
  '37076',                   // Hermitage
  '37080',                   // Joelton
  '37115', '37116',          // Madison
  '37138',                   // Old Hickory
  '37189',                   // Whites Creek
]);
const isDavidsonCountyZip = (zip5: string): boolean => {
  if (DAVIDSON_COUNTY_ZIPS.has(zip5)) return true;
  const n = Number(zip5);
  return n >= 37201 && n <= 37250; // Nashville
};

const DAVIDSON_COUNTY_CITIES = new Set([
  'nashville', 'davidson', 'antioch', 'bellevue', 'donelson', 'goodlettsville',
  'hermitage', 'joelton', 'madison', 'old hickory', 'whites creek',
]);

/** Local option rate for a Tennessee ship-to address. */
export function getTennesseeLocalTaxRate(shippingAddress: ShippingAddress): number {
  const zip5 = (shippingAddress.zip || '').trim().replace(/\D/g, '').slice(0, 5);
  const city = (shippingAddress.city || '').toLowerCase().trim().replace(/\s+/g, ' ');

  if (zip5.length === 5 && isDavidsonCountyZip(zip5)) return DAVIDSON_COUNTY_LOCAL_TAX_RATE;
  if (DAVIDSON_COUNTY_CITIES.has(city)) return DAVIDSON_COUNTY_LOCAL_TAX_RATE;

  return TENNESSEE_LOCAL_TAX_RATES[city] || DEFAULT_LOCAL_TAX_RATE;
}

// Tennessee ZIP code ranges (370xx - 385xx)
const isTennesseeZip = (zip?: string | null): boolean => {
  if (!zip) return false;
  const normalized = zip.trim().replace(/\D/g, '');
  if (normalized.length < 3) return false;
  const prefix = parseInt(normalized.slice(0, 3), 10);
  return Number.isFinite(prefix) && prefix >= 370 && prefix <= 385;
};

/**
 * Check if a product is tax-exempt.
 * Launch checkout taxes all shipped goods to Tennessee unless the customer
 * is a validated tax-exempt account.
 */
export function isProductTaxExempt(item: CartItemForTax): boolean {
  return false;
}

/**
 * Calculate sales tax based on shipping address
 *
 * Rules:
 * - Only US addresses are supported
 * - Tennessee: 7% state + local rate (2.25-2.75%) on all shipped goods
 * - Other US states: No nexus, 0% tax (Alkebu-Lan only has physical presence in TN)
 * - Tax-exempt customers/institutions pay no tax
 */
export function calculateTax(
  items: CartItemForTax[],
  shippingAddress: ShippingAddress | null | undefined,
  taxExempt: boolean = false
): TaxCalculation {
  // Tax-exempt customers pay no tax
  if (taxExempt) {
    return { rate: 0, amount: 0, exempt: true };
  }

  // Require shipping address for checkout
  if (!shippingAddress) {
    return { rate: 0, amount: 0, exempt: false };
  }

  // Only US addresses are supported
  const country = (shippingAddress.country || 'US').toUpperCase();
  if (country !== 'US') {
    throw new Error('Only US shipping addresses are supported');
  }

  // Determine if Tennessee resident (by state or ZIP)
  const state = shippingAddress.state?.toUpperCase();
  const isTennessee = state === 'TN' || isTennesseeZip(shippingAddress.zip);

  // No nexus outside Tennessee - no tax collected
  if (!isTennessee) {
    return { rate: 0, amount: 0, exempt: false };
  }

  // Calculate taxable amount for all shipped goods.
  let taxableAmount = 0;

  for (const item of items) {
    const itemTotal = item.quantity * item.unitPrice;

    if (!isProductTaxExempt(item)) {
      taxableAmount += itemTotal;
    }
  }

  const localTaxRate = getTennesseeLocalTaxRate(shippingAddress);
  const totalTaxRate = TENNESSEE_STATE_TAX_RATE + localTaxRate;

  const taxAmount = Math.round(taxableAmount * totalTaxRate);

  return {
    rate: totalTaxRate,
    amount: taxAmount,
    exempt: taxableAmount === 0,
    breakdown: {
      stateTax: Math.round(taxableAmount * TENNESSEE_STATE_TAX_RATE),
      localTax: Math.round(taxableAmount * localTaxRate),
      taxableAmount,
    },
  };
}

/**
 * Calculate tax from a simple subtotal (legacy support)
 * Used when item-level tax exemption isn't needed
 */
export function calculateTaxFromSubtotal(
  subtotal: number,
  shippingAddress: ShippingAddress | null | undefined,
  taxExempt: boolean = false
): TaxCalculation {
  if (taxExempt) {
    return { rate: 0, amount: 0, exempt: true };
  }

  if (!shippingAddress) {
    return { rate: 0, amount: 0, exempt: false };
  }

  const country = (shippingAddress.country || 'US').toUpperCase();
  if (country !== 'US') {
    throw new Error('Only US shipping addresses are supported');
  }

  const state = shippingAddress.state?.toUpperCase();
  const isTennessee = state === 'TN' || isTennesseeZip(shippingAddress.zip);

  if (!isTennessee) {
    return { rate: 0, amount: 0, exempt: false };
  }

  const localTaxRate = getTennesseeLocalTaxRate(shippingAddress);
  const totalTaxRate = TENNESSEE_STATE_TAX_RATE + localTaxRate;

  return {
    rate: totalTaxRate,
    amount: Math.round(subtotal * totalTaxRate),
    exempt: false,
  };
}

// Shipping rates (all amounts in cents)
const SHIPPING_RATES = {
  standard: {
    local: { base: 599, perLb: 199, days: 3 },      // $5.99 + $1.99/lb
    national: { base: 899, perLb: 299, days: 7 },   // $8.99 + $2.99/lb
  },
  expedited: {
    local: { base: 1299, perLb: 399, days: 1 },     // $12.99 + $3.99/lb
    national: { base: 1899, perLb: 499, days: 3 },  // $18.99 + $4.99/lb
  },
  pickup: {
    local: { base: 0, perLb: 0, days: 0 },          // Free pickup (local only)
    national: { base: 0, perLb: 0, days: 0 },       // Not available
  },
};

// USPS Media Mail single-piece prices in cents, indexed by billable pound
// (index 0 = 1 lb ... index 69 = 70 lb, the Media Mail maximum).
// Source: USPS Notice 123 (Price List), effective October 4, 2026, "Media Mail—Retail".
// Commercial single-piece prices in the same notice are identical.
// Update this table whenever USPS publishes a new Notice 123.
const USPS_MEDIA_MAIL_RATES: readonly number[] = [
  439, 513, 586, 660, 734, 808, 881, 955, 1029, 1102,
  1176, 1250, 1323, 1397, 1471, 1544, 1618, 1692, 1765, 1839,
  1913, 1986, 2060, 2134, 2207, 2281, 2355, 2429, 2502, 2576,
  2650, 2723, 2797, 2871, 2944, 3018, 3092, 3165, 3239, 3313,
  3386, 3460, 3534, 3607, 3681, 3755, 3828, 3902, 3976, 4049,
  4123, 4197, 4271, 4344, 4418, 4492, 4565, 4639, 4713, 4786,
  4860, 4934, 5007, 5081, 5155, 5228, 5302, 5376, 5449, 5523,
];
// Past 70 lb a parcel can't go Media Mail; keep extrapolating so a quote still exists.
const USPS_MEDIA_MAIL_INCREMENTAL_RATE = 74;

// Default weights by product type (in ounces)
const DEFAULT_WEIGHTS: Record<string, number> = {
  'books': 8,              // Average paperback
  'wellness-lifestyle': 4, // Small wellness items
  'fashion-jewelry': 2,    // Light jewelry
  'oils-incense': 3,       // Essential oils/incense
};

/**
 * Get default weight for a product type
 */
export function getDefaultWeight(productType: string): number {
  return DEFAULT_WEIGHTS[productType] || 4; // 4oz default
}

function normalizeBinding(binding?: string | null): string {
  return binding?.toLowerCase().trim() || '';
}

function getDefaultBookWeight(binding?: string | null): number {
  const normalizedBinding = normalizeBinding(binding);

  if (normalizedBinding === 'hardcover') {
    return 16;
  }

  if (
    normalizedBinding === 'ebook' ||
    normalizedBinding === 'audiobook'
  ) {
    return 0;
  }

  return 8;
}

/**
 * Floor for a physical book's shipping weight, so an under-recorded weight
 * can't under-price postage: paperbacks (incl. mass market) ship as at least
 * half a pound, hardcovers as at least a pound. Digital bindings have none.
 */
function getMinimumBookWeight(binding?: string | null): number {
  const normalizedBinding = normalizeBinding(binding);

  if (normalizedBinding === 'hardcover') {
    return 16;
  }

  if (normalizedBinding === 'ebook' || normalizedBinding === 'audiobook') {
    return 0;
  }

  return 8;
}

function getBookBinding(item: CartItemForTax): string | undefined {
  return item.product?.editions?.find(Boolean)?.binding;
}

/**
 * Weight of the selected variation, matched by sku. Wellness/oils docs have no
 * `pricing` group at all, so without this every wellness/oils line silently
 * fell back to the 4oz (wellness) / 3oz (oils) per-type default regardless of
 * the actual product's backfilled weight.
 */
function resolveVariationWeight(item: CartItemForTax): number | undefined {
  if (!item.sku) return undefined;

  const variations = item.product?.variations;
  if (!Array.isArray(variations)) return undefined;

  const matched = variations.find(
    (variation) => typeof variation?.sku === 'string' && variation.sku === item.sku,
  );

  return typeof matched?.weight === 'number' && matched.weight > 0 ? matched.weight : undefined;
}

function resolveItemWeight(item: CartItemForTax): number {
  if (item.productType === 'books') {
    return resolveBookWeight(item);
  }

  const editionWeight = item.product?.editions?.find(
    (edition) =>
      typeof edition?.pricing?.shippingWeight === 'number' &&
      edition.pricing.shippingWeight > 0,
  )?.pricing?.shippingWeight;

  if (typeof editionWeight === 'number' && editionWeight > 0) {
    return editionWeight;
  }

  const variationWeight = resolveVariationWeight(item);
  if (typeof variationWeight === 'number' && variationWeight > 0) {
    return variationWeight;
  }

  const topLevelWeight = item.product?.pricing?.shippingWeight;

  if (typeof topLevelWeight === 'number' && topLevelWeight > 0) {
    return topLevelWeight;
  }

  return getDefaultWeight(item.productType);
}

/**
 * Real recorded weight for a book, never below its binding's minimum.
 * Prefers an edition weight; a top-level weight of exactly 16oz is a blanket
 * import placeholder on most records, so it's ignored in favor of the default.
 */
function resolveBookWeight(item: CartItemForTax): number {
  const binding = getBookBinding(item);
  const minimum = getMinimumBookWeight(binding);

  const editionWeight = item.product?.editions?.find(
    (edition) =>
      typeof edition?.pricing?.shippingWeight === 'number' &&
      edition.pricing.shippingWeight > 0,
  )?.pricing?.shippingWeight;

  if (typeof editionWeight === 'number' && editionWeight > 0) {
    return Math.max(editionWeight, minimum);
  }

  const topLevelWeight = item.product?.pricing?.shippingWeight;

  if (typeof topLevelWeight === 'number' && topLevelWeight > 0 && topLevelWeight !== 16) {
    return Math.max(topLevelWeight, minimum);
  }

  return Math.max(getDefaultBookWeight(binding), minimum);
}

function isBookOnlyOrder(items: CartItemForTax[]): boolean {
  return items.length > 0 && items.every((item) => item.productType === 'books');
}

/**
 * Calculate total weight for cart items
 */
export function calculateTotalWeight(items: CartItemForTax[]): number {
  return items.reduce((total, item) => {
    const weight = resolveItemWeight(item);
    return total + (weight * item.quantity);
  }, 0);
}

/**
 * Calculate shipping cost based on weight, method, and destination
 */
export function calculateShipping(
  totalWeightOz: number,
  method: string = 'standard',
  destinationState: string = 'TN'
): ShippingCalculation {
  const isLocal = destinationState?.toUpperCase() === 'TN';

  // Pickup only available locally
  if (method === 'pickup' && !isLocal) {
    method = 'standard';
  }

  const rates = SHIPPING_RATES[method as keyof typeof SHIPPING_RATES] || SHIPPING_RATES.standard;
  const zone = isLocal ? rates.local : rates.national;

  // Convert ounces to pounds (round up)
  const weightInPounds = Math.ceil(totalWeightOz / 16);

  // Base rate + per-pound rate for additional pounds
  const cost = zone.base + (Math.max(0, weightInPounds - 1) * zone.perLb);

  return {
    method,
    cost,
    estimatedDays: zone.days,
  };
}

export function calculateUspsMediaMailShipping(totalWeightOz: number): ShippingCalculation {
  const billablePounds = Math.max(1, Math.ceil(totalWeightOz / 16));
  const maxPounds = USPS_MEDIA_MAIL_RATES.length;
  const baseCost =
    billablePounds <= maxPounds
      ? USPS_MEDIA_MAIL_RATES[billablePounds - 1]
      : USPS_MEDIA_MAIL_RATES[maxPounds - 1] +
        ((billablePounds - maxPounds) * USPS_MEDIA_MAIL_INCREMENTAL_RATE);

  return {
    method: 'media-mail',
    cost: baseCost,
    estimatedDays: 5,
  };
}

/**
 * Deterministic carrier cost (cents) for an arbitrary set of items, ignoring the
 * free-shipping threshold. Book-only sets use USPS Media Mail; mixed sets fall
 * back to standard weight-based rates. This is the primitive refund math uses to
 * compute the incremental shipping a removed item actually cost.
 */
export function calculateItemsShippingCost(
  items: CartItemForTax[],
  destinationState: string = 'TN',
): number {
  if (items.length === 0) return 0;

  const totalWeight = calculateTotalWeight(items);

  return isBookOnlyOrder(items)
    ? calculateUspsMediaMailShipping(totalWeight).cost
    : calculateShipping(totalWeight, 'standard', destinationState).cost;
}

/**
 * Check if order qualifies for free shipping
 */
export function qualifiesForFreeShipping(subtotal: number): boolean {
  const threshold = parseInt(process.env.FREE_SHIPPING_THRESHOLD || '7500', 10);
  return subtotal >= threshold;
}

/**
 * Calculate complete order totals
 */
export function calculateOrderTotals(
  items: CartItemForTax[],
  shippingAddress: ShippingAddress | null | undefined,
  options: {
    taxExempt?: boolean;
    shippingMethod?: string;
  } = {}
): {
  subtotal: number;
  tax: TaxCalculation;
  shipping: ShippingCalculation;
  total: number;
} {
  const { taxExempt = false, shippingMethod = 'standard' } = options;

  // Calculate subtotal
  const subtotal = items.reduce((sum, item) => {
    return sum + (item.quantity * item.unitPrice);
  }, 0);

  // Calculate tax (all shipped goods are taxable in Tennessee unless customer exempt)
  const tax = calculateTax(items, shippingAddress, taxExempt);

  // Calculate shipping
  const totalWeight = calculateTotalWeight(items);
  const shipping =
    isBookOnlyOrder(items) && shippingMethod === 'standard'
      ? calculateUspsMediaMailShipping(totalWeight)
      : calculateShipping(
        totalWeight,
        shippingMethod,
        shippingAddress?.state || 'TN'
      );

  // Apply free shipping threshold
  if (qualifiesForFreeShipping(subtotal)) {
    shipping.cost = 0;
  }

  return {
    subtotal,
    tax,
    shipping,
    total: subtotal + tax.amount + shipping.cost,
  };
}
