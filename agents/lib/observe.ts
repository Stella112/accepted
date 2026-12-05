// OBSERVE: everything the underwriter reasons over, read live from chain state and HCS (mirror node).
// All numbers are computed here deterministically; the LLM receives them as facts and never does arithmetic
// that the guard depends on. Seller free text (notes) is passed separately and marked untrusted.
import type { Hex } from "viem";
import { artifact, publicClient, readConfig } from "../../scripts/deploy/common.js";
import { readTopic } from "./mirror.js";
import { readTopics, type Envelope } from "./hcs.js";
import { priceQuote, type Quote } from "./risk.js";
import { readPayout } from "./ens.js";
import { runwayStatus, type Runway } from "./runway.js";
import { accountIdOf } from "./x402.js";
import { orgId } from "./match.js";

const LEVELS = ["None", "Submitted", "Authenticated", "Accepted", "Verified", "Financeable", "Secured", "Settled"] as const;
export const DEFAULT_PD_BPS = 100; // prior for a buyer with no history: 1% default over the tenor
export const LGD_BPS = 4000; // loss given default: 40%
export const RISK_PARAMS = { fundingRateBpsPerYear: 800, operatingCost: 2_000_000n, serviceMarginBps: 30 };
export const URGENCY_PREMIUM_BPS = 150;

export type PoolView = { pool: Hex; guard: Hex; agent: Hex };

export type Observation = {
  obligationId: Hex;
  level: (typeof LEVELS)[number];
  pledged: boolean;
  invoice: { amount: bigint; dueDate: number; tenorDays: number; buyerOrg: string; buyerEntity: string; supplierOrg: string; poNumber: string; maxDiscountBps: number; urgency: "normal" | "urgent"; invoiceSeq?: number };
  sellerNotesUntrusted: string;
  buyerReview: { status: "ACCEPTED" | "REJECTED" | "NONE"; seq?: number; failedChecks: { name: string; detail: string }[]; poValueForLines?: string };
  pool: { cash: bigint; outstanding: bigint; reserveBps: number; liabilities: bigint; commitments: bigint; maxAdvanceByLiquidity: bigint; ownerThreshold: bigint; agentLimit: bigint };
  group: { buyerOrg: string; exposure: bigint; cap: bigint; headroom: bigint };
  buyerHistory: { reflections: number; pdBps: number; lastReflectionSeq?: number };
  /** supplier payout: ENS record (changed only via Bloxchain owner approval) vs the registry's payout used at funding */
  payout: { ens: Hex; registry: Hex; source: string; match: boolean };
  /** the agent's own HBAR runway: LOW raises operating cost in quotes, SHUTDOWN stops funding */
  runway: Runway;
  /** deterministic quotes for the candidate advances the LLM may pick from */
  candidates: { label: string; advance: bigint; quote: Quote; liquidity: { C: bigint; A: bigint; R: bigint; L: bigint; P: bigint; slack: bigint } }[];
};

const findBy = (entries: { seq: number; envelope?: Envelope; signatureValid: boolean }[], pred: (e: Envelope) => boolean) =>
  entries.filter((e) => e.envelope && e.signatureValid && pred(e.envelope));

export async function observe(id: Hex, lender: PoolView): Promise<Observation> {
  const cfg = readConfig();
  const topics = readTopics();
  const regAbi = artifact("ObligationRegistry.sol", "ObligationRegistry").abi;
  const guardAbi = artifact("PolicyGuard.sol", "PolicyGuard").abi;
  const poolAbi = artifact("FundingPool.sol", "FundingPool").abi;
  const rd = <R>(address: Hex, abi: typeof regAbi, functionName: string, args: unknown[] = []) => publicClient.readContract({ address, abi, functionName, args }) as Promise<R>;

  const o = await rd<{ buyerOrg: Hex; amount: bigint; dueDate: bigint; level: number; lender: Hex }>(cfg.registry, regAbi, "getObligation", [id]);

  const [invMsgs, accMsgs, memoMsgs] = await Promise.all([readTopic(topics.invoice), readTopic(topics.acceptance), readTopic(topics.memo)]);
  const inv = findBy(invMsgs, (e) => e.type === "INVOICE_ISSUED" && e.body.obligationId === id).at(-1);
  if (!inv) throw new Error(`no signed INVOICE_ISSUED on HCS for ${id}`);
  const ib = inv.envelope!.body as Record<string, string | number>;
  const review = findBy(accMsgs, (e) => (e.type === "INVOICE_ACCEPTED" || e.type === "INVOICE_REJECTED") && e.body.obligationId === id).at(-1);
  const checks = (review?.envelope?.body.checks ?? []) as { name: string; ok: boolean; detail: string }[];

  const buyerOrg = String(ib.buyerOrg);
  const refl = findBy(memoMsgs, (e) => e.type === "REFLECTION" && e.body.buyerOrg === buyerOrg);
  const pdBps = refl.length ? Number(refl.at(-1)!.envelope!.body.pdAfterBps) : DEFAULT_PD_BPS;

  const [cash, outstanding, reserveBps, liabilities, commitments, ownerThreshold, agentLimit, exposure, cap] = await Promise.all([
    rd<bigint>(lender.pool, poolAbi, "cash"),
    rd<bigint>(lender.guard, guardAbi, "outstanding"),
    rd<number>(lender.guard, guardAbi, "reserveBps"),
    rd<bigint>(lender.guard, guardAbi, "liabilities"),
    rd<bigint>(lender.guard, guardAbi, "commitments"),
    rd<bigint>(lender.guard, guardAbi, "ownerThreshold"),
    rd<bigint>(lender.guard, guardAbi, "agentLimit", [lender.agent]),
    rd<bigint>(lender.guard, guardAbi, "exposure", [o.buyerOrg]),
    rd<bigint>(lender.guard, guardAbi, "groupCap", [o.buyerOrg]),
  ]);
  const [{ payout: ensPayout, source: payoutSource }, org] = await Promise.all([
    readPayout(),
    rd<readonly [Hex, Hex, boolean]>(cfg.registry, regAbi, "orgs", [orgId(String(ib.supplierOrg))]),
  ]);
  const regPayout = org[1];
  const runway = await runwayStatus(await accountIdOf(lender.agent));
  const maxAdvanceByLiquidity = await rd<bigint>(lender.guard, guardAbi, "maxAdvanceByLiquidity", [cash]);
  const headroom = cap > exposure ? cap - exposure : 0n;

  const now = Number((await publicClient.getBlock()).timestamp);
  const tenorDays = Math.max(1, Math.ceil((Number(o.dueDate) - now) / 86400));
  const urgency = ib.urgency === "urgent" ? "urgent" : "normal";
  const maxDiscountBps = Number(ib.maxDiscountBps);
  const price = (advance: bigint) =>
    priceQuote({ advance, tenorDays, pdBps, lgdBps: LGD_BPS, liquidityPremiumBps: urgency === "urgent" ? URGENCY_PREMIUM_BPS : 0, maxDiscountBps, ...RISK_PARAMS, operatingCost: RISK_PARAMS.operatingCost * BigInt(runway.operatingCostMultiplier) });
  const liq = (A: bigint) => {
    const R = (BigInt(reserveBps) * (outstanding + A)) / 10_000n;
    return { C: cash, A, R, L: liabilities, P: commitments, slack: cash - A - R - liabilities - commitments };
  };
  const face = o.amount;
  const raw: [string, bigint][] = [
    ["full face", face],
    ["largest advance the liquidity rule allows", maxAdvanceByLiquidity],
    ["largest advance under the buyer group cap", headroom],
    ["largest advance satisfying every limit", [face, maxAdvanceByLiquidity, headroom, agentLimit].reduce((a, b) => (b < a ? b : a))],
  ];
  const seen = new Set<bigint>();
  const candidates = raw
    .map(([label, a]) => [label, a > face ? face : a] as [string, bigint])
    .filter(([, a]) => a > 0n && !seen.has(a) && (seen.add(a), true))
    .map(([label, advance]) => ({ label, advance, quote: price(advance), liquidity: liq(advance) }));

  return {
    obligationId: id,
    level: LEVELS[o.level],
    pledged: o.lender !== "0x0000000000000000000000000000000000000000",
    invoice: { amount: face, dueDate: Number(o.dueDate), tenorDays, buyerOrg, buyerEntity: String(ib.buyerEntity ?? buyerOrg), supplierOrg: String(ib.supplierOrg), poNumber: String(ib.poNumber), maxDiscountBps, urgency, invoiceSeq: inv.seq },
    sellerNotesUntrusted: String(ib.notes ?? ""),
    buyerReview: review
      ? { status: review.envelope!.type === "INVOICE_ACCEPTED" ? "ACCEPTED" : "REJECTED", seq: review.seq, failedChecks: checks.filter((c) => !c.ok).map(({ name, detail }) => ({ name, detail })), poValueForLines: review.envelope!.body.poValueForLines === undefined ? undefined : String(review.envelope!.body.poValueForLines) }
      : { status: "NONE", failedChecks: [] },
    pool: { cash, outstanding, reserveBps, liabilities, commitments, maxAdvanceByLiquidity, ownerThreshold, agentLimit },
    group: { buyerOrg, exposure, cap, headroom },
    buyerHistory: { reflections: refl.length, pdBps, lastReflectionSeq: refl.at(-1)?.seq },
    payout: { ens: ensPayout, registry: regPayout, source: payoutSource, match: ensPayout.toLowerCase() === regPayout.toLowerCase() },
    runway,
    candidates,
  };
}

/** JSON-safe view (bigints -> decimal strings) for prompts and memos. */
export function toJsonSafe<T>(v: T): unknown {
  return JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));
}
