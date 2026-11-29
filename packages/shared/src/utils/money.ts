const DECIMAL_RE = /^\d{1,10}(?:\.\d{1,2})?$/;

/**
 * Parses a positive INR decimal string (e.g. "1499.50") into exact integer paisa (BigInt).
 * Zero IEEE-754 floating-point math.
 */
export function toPaisa(amount: string): bigint {
  const trimmed = amount.trim();
  if (!DECIMAL_RE.test(trimmed)) {
    throw new Error(`Invalid INR decimal string: ${amount}`);
  }
  const [wholePart = "0", fracPart = ""] = trimmed.split(".");
  const paddedFrac = (fracPart + "00").slice(0, 2);
  return BigInt(wholePart) * 100n + BigInt(paddedFrac);
}

/**
 * Formats integer paisa (BigInt) back to canonical Decimal(10, 2) string (e.g. "1499.50").
 */
export function fromPaisa(paisa: bigint): string {
  if (paisa < 0n) {
    throw new Error(`Negative paisa not permitted: ${paisa.toString()}`);
  }
  const whole = paisa / 100n;
  const frac = (paisa % 100n).toString().padStart(2, "0");
  return `${whole.toString()}.${frac}`;
}

/**
 * Parses a percentage string (e.g. "18.00" or "12.5") into basis points (18.00% -> 1800n out of 10000n).
 */
export function toBasisPoints(pct: string): bigint {
  const trimmed = pct.trim();
  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(trimmed)) {
    throw new Error(`Invalid tax percentage: ${pct}`);
  }
  const [wholePart = "0", fracPart = ""] = trimmed.split(".");
  const paddedFrac = (fracPart + "00").slice(0, 2);
  return BigInt(wholePart) * 100n + BigInt(paddedFrac);
}

export interface QuoteFinancials {
  subtotalAmount: string;
  taxRateLocked: string;
  taxAmount: string;
  totalAmount: string;
  depositPct: number;
  depositAmount: string;
  balanceAmount: string;
}

/**
 * Server-authoritative Quote INR math guaranteeing PG CHECK invariants:
 *   subtotalAmount + taxAmount === totalAmount
 *   depositAmount + balanceAmount === totalAmount
 */
export function computeQuoteFinancials(params: {
  subtotalAmount: string;
  taxRateLocked: string;
  depositPct: number;
}): QuoteFinancials {
  if (!Number.isInteger(params.depositPct) || params.depositPct < 10 || params.depositPct > 100) {
    throw new Error(`depositPct must be integer 10..100, got ${params.depositPct}`);
  }
  const subtotalPaisa = toPaisa(params.subtotalAmount);
  const taxBps = toBasisPoints(params.taxRateLocked);
  const taxPaisa = (subtotalPaisa * taxBps + 5000n) / 10000n;
  const totalPaisa = subtotalPaisa + taxPaisa;
  const depositPaisa = (totalPaisa * BigInt(params.depositPct) + 50n) / 100n;
  const balancePaisa = totalPaisa - depositPaisa;

  return {
    subtotalAmount: fromPaisa(subtotalPaisa),
    taxRateLocked: fromPaisa(taxBps),
    taxAmount: fromPaisa(taxPaisa),
    totalAmount: fromPaisa(totalPaisa),
    depositPct: params.depositPct,
    depositAmount: fromPaisa(depositPaisa),
    balanceAmount: fromPaisa(balancePaisa),
  };
}

export interface OrderFinancials {
  subtotalAmount: string;
  packagingPrice: string;
  taxRateLocked: string;
  taxAmount: string;
  totalAmount: string;
}

export function computeOrderFinancials(params: {
  items: Array<{ unitPrice: string; quantity: number }>;
  packagingPrice: string;
  taxRateLocked: string;
}): OrderFinancials {
  let itemsPaisa = 0n;
  for (const item of params.items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error(`Invalid item quantity: ${item.quantity}`);
    }
    itemsPaisa += toPaisa(item.unitPrice) * BigInt(item.quantity);
  }
  const pkgPaisa = toPaisa(params.packagingPrice);
  const taxablePaisa = itemsPaisa + pkgPaisa;
  const taxBps = toBasisPoints(params.taxRateLocked);
  const taxPaisa = (taxablePaisa * taxBps + 5000n) / 10000n;
  const totalPaisa = taxablePaisa + taxPaisa;

  return {
    subtotalAmount: fromPaisa(itemsPaisa),
    packagingPrice: fromPaisa(pkgPaisa),
    taxRateLocked: fromPaisa(taxBps),
    taxAmount: fromPaisa(taxPaisa),
    totalAmount: fromPaisa(totalPaisa),
  };
}