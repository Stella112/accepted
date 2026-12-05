// Decision memo schema (CLAUDE.md 5.4). memoHash = keccak256(canonical JSON).
// Amounts are decimal strings in token base units (tUSD, 6 decimals) to avoid float error.
import { z } from "zod";
import { hashJson } from "./canonical.js";

export const ACTIONS = ["FUND_FULL", "FUND_PARTIAL", "COUNTER_OFFER", "REQUEST_CAPITAL", "REJECT"] as const;
export const Action = z.enum(ACTIONS);
const Amount = z.string().regex(/^\d+$/, "base-unit integer string");
const Bps = z.number().int().min(0).max(10_000);

export const MemoSchema = z.object({
  memoVersion: z.literal(1),
  obligationId: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  timestampUtc: z.string().datetime(),
  inputs: z.object({
    invoiceAmount: Amount,
    poAmount: Amount,
    buyerHistory: z.record(z.string(), z.unknown()),
    poolState: z.record(z.string(), z.unknown()),
    groupExposure: z.record(z.string(), z.unknown()),
  }),
  options: z
    .array(z.object({ action: Action, advance: Amount, discountBps: Bps, expectedLoss: Amount }))
    .min(1),
  chosen: z.object({
    action: Action,
    advance: Amount,
    discountBps: Bps,
    quote: z.object({
      fundingCost: Amount,
      expectedLoss: Amount,
      operatingCost: Amount,
      liquidityPremium: Amount,
      serviceMargin: Amount,
    }),
  }),
  rationale: z.string().min(1),
  challenger: z.object({ verdict: z.enum(["AGREE", "DISAGREE"]), objections: z.array(z.string()) }),
  guardrails: z.object({ policyDryRun: z.enum(["PASS", "FAIL"]), ownerApprovalRequired: z.boolean() }),
  /** Who produced the reasoning. Honest labelling: "rule-based" (Phase 3 placeholder), "llm", "mock-llm-replay". */
  producer: z.enum(["rule-based", "llm", "mock-llm-replay"]),
});
export type Memo = z.infer<typeof MemoSchema>;

export function memoHash(m: Memo) {
  return hashJson(MemoSchema.parse(m));
}
