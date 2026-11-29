export interface StorefrontTheme {
  id: string;
  layoutStyle: "CLASSIC" | "MINIMAL" | "GRID";
  headerVariant: string;
  heroVariant: string;
  tokensJson: {
    primaryColor: string;
    secondaryColor: string;
    surfaceColor: string;
    textColor: string;
    mutedColor: string;
    borderColor: string;
    accentColor: string;
    displayFont: string;
    bodyFont: string;
    radiusScale: "SHARP" | "SOFT" | "PILL";
    elevationStyle: "FLAT" | "SUBTLE" | "EDITORIAL";
  };
}

export interface StorefrontCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  displayOrder: number;
}

export interface StorefrontVariant {
  id: string;
  sku: string;
  label: string;
  price: string;
  inventoryCount: number;
  lowStockThreshold: number;
}

export interface StorefrontProduct {
  id: string;
  title: string;
  slug: string;
  description: string;
  materialTags: string[];
  handmadeSpecsJson: Record<string, string | number | boolean>;
  imageKeys: string[];
  minPrice?: string;
  category: { id: string; name: string; slug: string };
  variants: StorefrontVariant[];
}

export interface StorefrontPackagingOption {
  id: string;
  name: string;
  description: string;
  price: string;
}

export interface StorefrontPortfolioItem {
  id: string;
  title: string;
  slug: string;
  description: string;
  imageKey: string;
  linkedProductId: string | null;
  displayOrder: number;
}

export interface StorefrontCmsPage {
  id: string;
  slug: string;
  title: string;
  bodyHtmlSanitized: string;
  updatedAt: string;
}

export interface CartItem {
  variantId: string;
  sku: string;
  label: string;
  unitPrice: string;
  quantity: number;
  availableInventory: number;
  product: {
    id: string;
    title: string;
    slug: string;
    imageKeys: string[];
  };
}

export interface CartState {
  items: CartItem[];
  itemCount: number;
}

export interface CustomerProfile {
  id: string;
  email: string;
  name: string | null;
  isGuest: boolean;
  deletedAt: string | null;
  createdAt: string;
  readOnly: boolean;
  impersonatedBy: string | null;
}

export interface SavedAddress {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

export interface CustomerOrderItem {
  id?: string;
  productTitleSnapshot: string;
  variantLabelSnapshot: string;
  quantity: number;
  unitPriceSnapshot: string;
}

export interface CustomerOrder {
  id: string;
  orderNumber: string;
  status: string;
  subtotalAmount: string;
  taxRateLocked: string;
  taxAmount: string;
  totalAmount: string;
  packagingNameSnapshot: string | null;
  packagingPriceSnapshot: string;
  trackingNumber: string | null;
  carrierName: string | null;
  createdAt: string;
  items: CustomerOrderItem[];
}

export interface GuestOrderLookupResult {
  orderNumber: string;
  status: string;
  totalAmount: string;
  trackingNumber: string | null;
  carrierName: string | null;
  createdAt: string;
  items: CustomerOrderItem[];
}

export interface QuoteRevisionItem {
  id: string;
  revisionNumber: number;
  previousTotalAmount: string;
  newTotalAmount: string;
  reason: string;
  requestedBy: string;
  createdAt: string;
}

export interface CustomerQuote {
  id: string;
  requestId: string;
  quoteNumber: string;
  subtotalAmount: string;
  taxRateLocked: string;
  taxAmount: string;
  totalAmount: string;
  depositPct: number;
  depositAmount: string;
  balanceAmount: string;
  status: string;
  acceptedNonRefundableTerms: boolean;
  acceptedAt: string | null;
  expiresAt: string;
  trackingNumber: string | null;
  carrierName: string | null;
  createdAt: string;
  revisions?: QuoteRevisionItem[];
  request?: {
    id: string;
    referenceUrl: string;
    description: string;
    status: string;
  };
}

export interface CustomerCommissionRequest {
  id: string;
  portfolioItemId: string | null;
  referenceUrl: string;
  description: string;
  status: string;
  adminNote: string | null;
  createdAt: string;
  quotes: CustomerQuote[];
}

export interface CheckoutInitiateResponse {
  orderId: string;
  orderNumber: string;
  paymentId: string;
  gatewaySessionId: string;
  checkoutUrl: string;
  totalAmount: string;
  expiresInSeconds: number;
  guestAccessToken?: string;
}

export interface QuoteCheckoutInitiateResponse {
  quoteId: string;
  quoteNumber: string;
  paymentId: string;
  gatewaySessionId: string;
  checkoutUrl: string;
  amount: string;
  expiresInSeconds: number;
}

export interface ActivePopupCampaign {
  id: string;
  name: string;
  archetype:
    | "SPLIT_EDITORIAL_MODAL"
    | "FULL_BLEED_SPOTLIGHT"
    | "FLOATING_CORNER_CARD"
    | "COUNTDOWN_DROP_REVEAL"
    | "ANNOUNCEMENT_RIBBON"
    | "CUSTOM_COMMISSION_PROMPT";
  motionPreset:
    | "FADE_SCALE"
    | "SLIDE_UP"
    | "CURTAIN_REVEAL"
    | "BLUR_GLASS"
    | "SPRING_CARD";
  headline: string;
  bodyHtmlSanitized: string;
  badgeText: string | null;
  imageKey: string | null;
  primaryCtaLabel: string;
  primaryCtaPath: string;
  secondaryCtaLabel: string | null;
  secondaryCtaPath: string | null;
  styleTokensJson: {
    surfaceColor: string;
    textColor: string;
    accentColor: string;
    backdropBlur: "NONE" | "SUBTLE" | "HEAVY";
    radiusScale: "SHARP" | "SOFT" | "PILL";
  };
  triggerRulesJson: {
    type: "LANDING" | "DELAY_SECONDS" | "SCROLL_DEPTH_PCT" | "EXIT_INTENT";
    delaySeconds?: number;
    scrollDepthPct?: number;
  };
  targetRoutesJson: {
    include: string[];
    exclude: string[];
  };
  audience: "ALL" | "GUEST_ONLY" | "REGISTERED_ONLY";
  frequencyCap: "ONCE_PER_SESSION" | "ONCE_EVERY_N_DAYS" | "ONCE_EVER";
  priority: number;
  startsAt: string | null;
  endsAt: string | null;
}