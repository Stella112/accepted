// Phase 3 gate: T1 evidence chain on HCS.
//   PO registered -> receipt signed -> INVOICE_ISSUED -> three-way match -> INVOICE_ACCEPTED (EIP-712 on-chain)
//   -> decision MEMO on HCS (BEFORE funding) -> fund(memoSeq) -> FUNDED -> HIP-1215 collect -> COLLECTED
// then reads every message back from the mirror node and verifies each agent signature.
// HONEST LABELS: all documents and tUSD are builder-made demo data. The underwriter decision here is a
// RULE-BASED PLACEHOLDER (producer "rule-based"); the LLM underwriter and Challenger arrive in Phase 4.
// The due date is compressed to minutes so the scheduled collection runs during the demo.
// Run: npx tsx scripts/demo/phase3-t1.ts
import type { Hex } from "viem";
import { artifact, hashscanTx, mined, publicClient, readConfig, wallet } from "../deploy/common.js";
import { MIRROR } from "../phase0/env.js";
import { SellerAgent } from "../../agents/seller/index.js";
import { BuyerAgent } from "../../agents/buyer/index.js";
import { closeHcs, readTopics, signAndPublish, type TopicKind } from "../../agents/lib/hcs.js";
import { readTopic } from "../../agents/lib/mirror.js";
import { MemoSchema, memoHash, type Memo } from "../../agents/lib/memo.js";
import { expectedLoss, priceQuote } from "../../agents/lib/risk.js";
import { orgId, type Invoice, type PurchaseOrder } from "../../agents/lib/match.js";

const cfg = readConfig();
const p2 = cfg.phase2!;
const U = p2.pools.underwriter;
const poolAbi = artifact("FundingPool.sol", "FundingPool").abi;
const guardAbi = artifact("PolicyGuard.sol", "PolicyGuard").abi;
const collAbi = artifact("Collection.sol", "Collection").abi;
const uw = wallet("AGENT_PK_UNDERWRITER");
const seller = new SellerAgent();
const buyer = new BuyerAgent();
const topics = readTopics();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const chainNow = async () => Number((await publicClient.getBlock()).timestamp);
const read = <R>(address: Hex, abi: typeof poolAbi, functionName: string, args: unknown[] = []) => publicClient.readContract({ address, abi, functionName, args }) as Promise<R>;
const REASONS = ["OK", "AGENT_LIMIT", "EXPOSURE_CAP", "LIQUIDITY", "DISCOUNT_ABOVE_SELLER_MAX", "BAD_SELLER_SIG", "OWNER_APPROVAL_REQUIRED"];

const run = Date.now().toString(36).toUpperCase();
const BUYER = "acme-buyer", SUPPLIER = "sunrise-supplier";

// 1) PO + receipt (buyer side)
const po: PurchaseOrder = { poNumber: `PO-${run}`, buyerOrg: BUYER, supplierOrg: SUPPLIER, currency: "tUSD", lines: [{ line: 1, sku: "STEEL-BOLT-M12", qty: 100, unitPrice: "100000000" }] };
console.log("PO_REGISTERED:", (await buyer.registerPo(po)).mirrorUrl);
const receipt = await buyer.signReceipt({ receiptId: `GRN-${run}`, poNumber: po.poNumber, line: 1, qtyReceived: 100, receivedAt: new Date().toISOString() });

// 2) invoice (seller side)
const due = new Date(((await chainNow()) + 150) * 1000).toISOString();
const inv: Invoice = { invoiceNumber: `INV-${run}`, poNumber: po.poNumber, buyerOrg: BUYER, supplierOrg: SUPPLIER, currency: "tUSD", category: "packaging", lines: [{ line: 1, qty: 100, unitPrice: "100000000" }], amount: "10000000000", issueDate: new Date().toISOString().slice(0, 10), dueDate: due, receiptIds: [receipt.receiptId], version: 1, maxDiscountBps: 300 };
const issued = await seller.issue(inv);
const id = issued.id;
console.log("INVOICE_ISSUED:", issued.hcs.mirrorUrl, "obligation", id);

// 3) buyer three-way match + EIP-712 acceptance
const review = await buyer.review(id, inv, po, [receipt]);
console.log(`three-way match: ${review.match.ok ? "PASS" : "FAIL"} (${review.match.checks.length} checks)`);
for (const c of review.match.checks) console.log(`  [${c.ok ? "ok" : "XX"}] ${c.name}: ${c.detail}`);
if (!review.acceptTx) throw new Error("buyer rejected the clean invoice");
console.log("INVOICE_ACCEPTED:", review.hcs.mirrorUrl);

// 4) underwriter (RULE-BASED PLACEHOLDER) builds the decision memo
const advance = BigInt(inv.amount);
const cash = await read<bigint>(U.pool, poolAbi, "cash");
const exposure = await read<bigint>(U.guard, guardAbi, "exposure", [orgId(BUYER)]);
const cap = await read<bigint>(U.guard, guardAbi, "groupCap", [orgId(BUYER)]);
const maxByLiq = await read<bigint>(U.guard, guardAbi, "maxAdvanceByLiquidity", [cash]);
const tenorDays = Math.max(1, Math.ceil((Date.parse(due) / 1000 - (await chainNow())) / 86400));
const risk = { fundingRateBpsPerYear: 800, pdBps: 100, lgdBps: 4000, operatingCost: 2_000_000n, liquidityPremiumBps: 0, serviceMarginBps: 30 };
const q = priceQuote({ advance, tenorDays, maxDiscountBps: inv.maxDiscountBps, ...risk });
const sellerCap = await seller.signDiscountCap(U.guard, id, inv.maxDiscountBps);
const dry = await read<number>(U.pool, poolAbi, "dryRun", [id, advance, q.discountBps, 0n, inv.maxDiscountBps, sellerCap, "0x"]);
const memo: Memo = MemoSchema.parse({
  memoVersion: 1,
  obligationId: id,
  timestampUtc: new Date().toISOString(),
  inputs: {
    invoiceAmount: inv.amount,
    poAmount: review.match.poValueForLines,
    buyerHistory: { source: "none yet (Phase 4 reads settled obligations from HCS)" },
    poolState: { cash: cash.toString(), maxAdvanceByLiquidity: maxByLiq.toString() },
    groupExposure: { buyerOrg: BUYER, exposure: exposure.toString(), cap: cap.toString() },
  },
  options: [
    { action: "FUND_FULL", advance: advance.toString(), discountBps: q.discountBps, expectedLoss: expectedLoss(advance, risk.pdBps, risk.lgdBps).toString() },
    { action: "REJECT", advance: "0", discountBps: 0, expectedLoss: "0" },
  ],
  chosen: { action: "FUND_FULL", advance: advance.toString(), discountBps: q.discountBps, quote: { fundingCost: q.fundingCost.toString(), expectedLoss: q.expectedLoss.toString(), operatingCost: q.operatingCost.toString(), liquidityPremium: q.liquidityPremium.toString(), serviceMargin: q.serviceMargin.toString() } },
  rationale: `RULE-BASED PLACEHOLDER: three-way match passed (${review.match.checks.length} checks), advance ${advance} <= liquidity max ${maxByLiq}, group exposure ${exposure}+${advance} <= cap ${cap}; quote ${q.discountBps} bps <= seller max ${inv.maxDiscountBps}.`,
  challenger: { verdict: "AGREE", objections: ["placeholder: Challenger agent not implemented until Phase 4"] },
  guardrails: { policyDryRun: dry === 0 ? "PASS" : "FAIL", ownerApprovalRequired: false },
  producer: "rule-based",
});
const mHash = memoHash(memo);
const memoPub = await signAndPublish(uw.account, "underwriter", "memo", "DECISION_MEMO", { memo, memoHash: mHash });
console.log(`DECISION_MEMO seq ${memoPub.seq} hash ${mHash} (policy dry-run ${REASONS[dry]}):`, memoPub.mirrorUrl);
if (dry !== 0) throw new Error(`guard dry-run ${REASONS[dry]}`);

// 5) atomic funding referencing the memo's HCS sequence number
const fundTx = await uw.writeContract({ address: U.pool, abi: poolAbi, functionName: "fund", args: [id, advance, q.discountBps, BigInt(memoPub.seq), inv.maxDiscountBps, sellerCap, "0x"], gas: 3_000_000n });
await mined(fundTx, "underwriter fund()");
const arm = await read<readonly [Hex, bigint, number, bigint, Hex, number]>(p2.collection, collAbi, "arms", [id]);
const fundedPub = await signAndPublish(uw.account, "underwriter", "funding", "FUNDED", { obligationId: id, fundTx, memoSeq: memoPub.seq, memoHash: mHash, advance: advance.toString(), discountBps: q.discountBps, pool: U.pool, scheduledFor: arm[3].toString(), scheduleAddress: arm[4] });
console.log("FUNDED:", fundedPub.mirrorUrl);

// 6) buyer funds escrow; the network collects at due+5s (HIP-1215, no keeper)
await buyer.depositEscrow(BUYER, BigInt(inv.amount));
const sid = `0.0.${BigInt(arm[4])}`;
console.log(`waiting for schedule ${sid} (fires at ${arm[3]})...`);
while ((await chainNow()) < Number(arm[3]) + 8) await sleep(5000);
let exec: { executed_timestamp?: string | null; payer_account_id?: string } = {};
for (let i = 0; i < 30 && !exec.executed_timestamp; i++) {
  exec = (await (await fetch(`${MIRROR}/schedules/${sid}`)).json()) as typeof exec;
  if (!exec.executed_timestamp) await sleep(5000);
}
let schedHash: string | undefined;
for (let i = 0; i < 10 && exec.executed_timestamp && !schedHash; i++) {
  const r = await fetch(`${MIRROR}/contracts/${p2.collection}/results/${exec.executed_timestamp}`);
  if (r.ok) schedHash = ((await r.json()) as { hash: string }).hash;
  else await sleep(3000);
}
const status = ["None", "Armed", "Collected"][(await read<readonly [Hex, bigint, number]>(p2.collection, collAbi, "arms", [id]))[2]];
const collectedPub = await signAndPublish(uw.account, "underwriter", "collection", status === "Collected" ? "COLLECTED" : "COLLECTION_PENDING", { obligationId: id, schedule: sid, executedAt: exec.executed_timestamp ?? null, scheduledTx: schedHash ?? null, collectionStatus: status });
console.log(`${status === "Collected" ? "COLLECTED" : "COLLECTION_PENDING"}:`, collectedPub.mirrorUrl, schedHash ? hashscanTx(schedHash) : "");
closeHcs();

// 7) read the chain back from the mirror node and verify signatures
console.log("\n=== evidence chain from mirror node ===");
await sleep(8000);
const kinds: TopicKind[] = ["acceptance", "invoice", "memo", "funding", "collection"];
let allValid = true;
for (const k of kinds) {
  const entries = (await readTopic(topics[k])).filter((e) => e.envelope && (e.envelope.body.obligationId === id || e.envelope.body.poNumber === po.poNumber || (e.envelope.body.memo as { obligationId?: string } | undefined)?.obligationId === id));
  for (const e of entries) {
    allValid &&= e.signatureValid;
    console.log(`${k.padEnd(10)} seq ${String(e.seq).padStart(3)} ${e.envelope!.type.padEnd(18)} by ${e.envelope!.role} sig ${e.signatureValid ? "VALID" : "INVALID"} @ ${e.consensusTimestamp}`);
  }
}
const funded = (await readTopic(topics.funding)).find((e) => e.envelope?.body.obligationId === id);
const memoEntry = (await readTopic(topics.memo)).find((e) => e.envelope?.body.obligationId === undefined && (e.envelope?.body.memo as { obligationId?: string } | undefined)?.obligationId === id);
console.log(`memo seq on HCS ${memoEntry?.seq} == memoSeq in FUNDED ${funded?.envelope?.body.memoSeq}: ${memoEntry?.seq === funded?.envelope?.body.memoSeq}`);
console.log(`memo consensus ${memoEntry?.consensusTimestamp} < funded consensus ${funded?.consensusTimestamp}: ${Number(memoEntry?.consensusTimestamp) < Number(funded?.consensusTimestamp)}`);
console.log(`recomputed memo hash matches: ${memoEntry ? memoHash(MemoSchema.parse(memoEntry.envelope!.body.memo)) === mHash : false}`);
console.log(`all signatures valid: ${allValid}`);
for (const k of kinds) console.log(`topic ${k}: https://hashscan.io/testnet/topic/${topics[k]}`);
