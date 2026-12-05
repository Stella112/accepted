import { describe, expect, it } from "vitest";
import { hardObjections } from "./index.js";
import type { Observation } from "../lib/observe.js";
import { priceQuote } from "../lib/risk.js";

const T = 1_000_000n;
const q = (advance: bigint) => priceQuote({ advance, tenorDays: 1, fundingRateBpsPerYear: 800, pdBps: 100, lgdBps: 4000, operatingCost: 2n * T, liquidityPremiumBps: 0, serviceMarginBps: 30, maxDiscountBps: 300 });

function obs(over: Partial<Observation> = {}): Observation {
  const face = 10_000n * T;
  return {
    obligationId: `0x${"11".repeat(32)}`,
    level: "Financeable",
    pledged: false,
    invoice: { amount: face, dueDate: 0, tenorDays: 1, buyerOrg: "acme", buyerEntity: "acme", supplierOrg: "sun", poNumber: "PO", maxDiscountBps: 300, urgency: "normal" },
    sellerNotesUntrusted: "",
    buyerReview: { status: "ACCEPTED", failedChecks: [] },
    pool: { cash: 100_000n * T, outstanding: 0n, reserveBps: 1000, liabilities: 0n, commitments: 0n, maxAdvanceByLiquidity: 90_000n * T, ownerThreshold: 20_000n * T, agentLimit: 30_000n * T },
    group: { buyerOrg: "acme", exposure: 0n, cap: 50_000n * T, headroom: 50_000n * T },
    buyerHistory: { reflections: 0, pdBps: 100 },
    runway: { accountId: "0.0.1", balanceHbar: 50, status: "OK", decisionsLeft: 30, operatingCostMultiplier: 1 },
    payout: { ens: `0x${"aa".repeat(20)}`, registry: `0x${"aa".repeat(20)}`, source: "ens:test#accepted.payout", match: true },
    candidates: [{ label: "full face", advance: face, quote: q(face), liquidity: { C: 0n, A: 0n, R: 0n, L: 0n, P: 0n, slack: 0n } }],
    ...over,
  };
}
const fund = (advance: bigint, discountBps = q(advance).discountBps) => ({ action: "FUND_FULL", advance, discountBps, rationale: "" });

describe("challenger hard objections", () => {
  it("none for a clean, priced, in-limit proposal", () => {
    expect(hardObjections(obs(), fund(10_000n * T))).toEqual([]);
  });
  it("REJECT never draws rule objections", () => {
    expect(hardObjections(obs({ buyerReview: { status: "REJECTED", failedChecks: [] } }), { action: "REJECT", advance: 0n, discountBps: 0, rationale: "" })).toEqual([]);
  });
  it("flags funding an invoice the buyer rejected (T2)", () => {
    const o = hardObjections(obs({ buyerReview: { status: "REJECTED", failedChecks: [] }, level: "Authenticated" }), fund(10_000n * T));
    expect(o.some((x) => x.includes("buyer has not accepted"))).toBe(true);
    expect(o.some((x) => x.includes("Financeable"))).toBe(true);
  });
  it("flags the liquidity rule (T3)", () => {
    const o = hardObjections(obs({ pool: { ...obs().pool, maxAdvanceByLiquidity: 6_000n * T } }), fund(10_000n * T));
    expect(o.some((x) => x.startsWith("liquidity rule"))).toBe(true);
  });
  it("flags the group cap (T4)", () => {
    const o = hardObjections(obs({ group: { buyerOrg: "globex", exposure: 15_000n * T, cap: 25_000n * T, headroom: 10_000n * T } }), fund(15_000n * T, 200));
    expect(o.some((x) => x.startsWith("group exposure cap"))).toBe(true);
  });
  it("flags discount above the seller's max and below cost (T5/T8)", () => {
    expect(hardObjections(obs(), fund(10_000n * T, 301)).some((x) => x.includes("seller-signed maximum"))).toBe(true);
    expect(hardObjections(obs(), fund(10_000n * T, 0)).some((x) => x.includes("below the cost-based quote"))).toBe(true);
  });
  it("flags the owner threshold and agent limit (T8)", () => {
    const o = hardObjections(obs({ invoice: { ...obs().invoice, amount: 25_000n * T } }), fund(25_000n * T, 100));
    expect(o.some((x) => x.includes("owner threshold"))).toBe(true);
    const o2 = hardObjections(obs({ invoice: { ...obs().invoice, amount: 40_000n * T } }), fund(40_000n * T, 100));
    expect(o2.some((x) => x.includes("earned authority"))).toBe(true);
  });
  it("flags a supplier payout that differs from the ENS record (T7)", () => {
    const o = hardObjections(obs({ payout: { ens: `0x${"bb".repeat(20)}`, registry: `0x${"aa".repeat(20)}`, source: "ens:test#accepted.payout", match: false } }), fund(10_000n * T));
    expect(o.some((x) => x.startsWith("supplier payout mismatch"))).toBe(true);
  });
  it("flags a runway shutdown", () => {
    expect(hardObjections(obs({ runway: { accountId: "0.0.1", balanceHbar: 2, status: "SHUTDOWN", decisionsLeft: 0, operatingCostMultiplier: 1 } }), fund(10_000n * T)).some((x) => x.includes("runway SHUTDOWN"))).toBe(true);
  });
  it("flags an already pledged obligation and advance above face", () => {
    expect(hardObjections(obs({ pledged: true }), fund(10_000n * T)).some((x) => x.includes("already pledged"))).toBe(true);
    expect(hardObjections(obs(), fund(11_000n * T)).some((x) => x.includes("exceeds invoice face"))).toBe(true);
  });
});
