// Price of urgency (CLAUDE.md 2.3):
//   quote = funding cost + expected credit loss + operating cost + liquidity premium + service margin,
//   capped at the maximum approved discount the seller signed.
// All money in token base units (bigint). Rates in basis points. Deterministic and unit-tested;
// the LLM chooses WHICH action, this module computes WHAT it costs.

export type PriceInputs = {
  advance: bigint;
  tenorDays: number;
  fundingRateBpsPerYear: number; // pool's cost of capital
  pdBps: number; // buyer probability of default over the tenor
  lgdBps: number; // loss given default
  operatingCost: bigint; // flat per-deal cost (HCS, gas, inference), base units
  liquidityPremiumBps: number; // extra when the pool is tight or the seller is urgent
  serviceMarginBps: number;
  maxDiscountBps: number; // seller-signed cap
};

export type Quote = {
  fundingCost: bigint;
  expectedLoss: bigint;
  operatingCost: bigint;
  liquidityPremium: bigint;
  serviceMargin: bigint;
  total: bigint;
  discountBps: number; // ceil(total / advance), then capped
  capped: boolean; // true if the cap bound: margin is squeezed, not the seller
};

const BPS = 10_000n;

export function priceQuote(p: PriceInputs): Quote {
  if (p.advance <= 0n) throw new Error("advance must be positive");
  const fundingCost = (p.advance * BigInt(p.fundingRateBpsPerYear) * BigInt(p.tenorDays)) / (BPS * 365n);
  const expectedLoss = (p.advance * BigInt(p.pdBps) * BigInt(p.lgdBps)) / (BPS * BPS);
  const liquidityPremium = (p.advance * BigInt(p.liquidityPremiumBps)) / BPS;
  const serviceMargin = (p.advance * BigInt(p.serviceMarginBps)) / BPS;
  const total = fundingCost + expectedLoss + p.operatingCost + liquidityPremium + serviceMargin;
  const raw = Number((total * BPS + p.advance - 1n) / p.advance); // ceil
  const capped = raw > p.maxDiscountBps;
  return { fundingCost, expectedLoss, operatingCost: p.operatingCost, liquidityPremium, serviceMargin, total, discountBps: capped ? p.maxDiscountBps : raw, capped };
}

/** Expected loss in base units for an advance, used in memo options. */
export const expectedLoss = (advance: bigint, pdBps: number, lgdBps: number) => (advance * BigInt(pdBps) * BigInt(lgdBps)) / (BPS * BPS);
