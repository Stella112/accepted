import { describe, expect, it } from "vitest";
import { priceQuote } from "./risk.js";

const base = { advance: 10_000_000_000n, tenorDays: 30, fundingRateBpsPerYear: 800, pdBps: 100, lgdBps: 4000, operatingCost: 2_000_000n, liquidityPremiumBps: 0, serviceMarginBps: 30, maxDiscountBps: 300 };

describe("priceQuote", () => {
  it("sums the five components and rounds discount up", () => {
    const q = priceQuote(base);
    expect(q.fundingCost).toBe(65_753_424n); // 10k * 8% * 30/365
    expect(q.expectedLoss).toBe(40_000_000n); // 1% * 40%
    expect(q.serviceMargin).toBe(30_000_000n);
    expect(q.total).toBe(137_753_424n);
    expect(q.discountBps).toBe(138);
    expect(q.capped).toBe(false);
  });
  it("urgency raises the quote but never above the seller's cap", () => {
    expect(priceQuote({ ...base, liquidityPremiumBps: 100 }).discountBps).toBe(238);
    const q = priceQuote({ ...base, liquidityPremiumBps: 400 });
    expect(q.discountBps).toBe(300);
    expect(q.capped).toBe(true);
  });
  it("rejects non-positive advance", () => {
    expect(() => priceQuote({ ...base, advance: 0n })).toThrow();
  });
});
