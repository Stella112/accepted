// Second obligation type on the same contracts: an SLA credit (cloud provider owes a customer a credit).
//   terms      -> ENS text record accepted.sla.cloudco (Sepolia), read live
//   proof      -> uptime record signed by the provider (EIP-712), logged to HCS
//   claim      -> the customer agent checks the signed record against the ENS terms, computes the credit and files it
//                 as an obligation in the SAME ObligationRegistry (category "sla-credit")
//   acceptance -> the provider's agent runs the same review (mandate from ENS) and signs EIP-712 acceptance
//   funding    -> the same LLM underwriter + Challenger + PolicyGuard decide whether to advance the credit early
//   collection -> the same HIP-1215 Collection collects from the provider's escrow on the due date
// HONEST LABELS: cloudco and the uptime figure are builder-made demo data; cloudco's signer is the builder's
// buyer-agent key. Run: npx tsx scripts/demo/sla-credit.ts [--mock-llm]
import type { Hex } from "viem";
import { artifact, mined, publicClient, readConfig, wallet, hashscanTx } from "../deploy/common.js";
import { SellerAgent } from "../../agents/seller/index.js";
import { BuyerAgent } from "../../agents/buyer/index.js";
import { UnderwriterAgent } from "../../agents/underwriter/index.js";
import { closeHcs, signAndPublish } from "../../agents/lib/hcs.js";
import { waitForSeq } from "../../agents/lib/mirror.js";
import { orgId, type Invoice, type PurchaseOrder } from "../../agents/lib/match.js";
import { readSlaTerms, slaCredit, uptimeDomain, uptimeTypes, verifyUptime, type UptimeRecord } from "../../agents/lib/sla.js";
import accounts from "../../config/accounts.sepolia.json" with { type: "json" };

const cfg = readConfig();
const p2 = cfg.phase2!;
const U = p2.pools.underwriter;
const regAbi = artifact("ObligationRegistry.sol", "ObligationRegistry").abi;
const collAbi = artifact("Collection.sol", "Collection").abi;
const admin = wallet("HEDERA_OPERATOR_KEY");
const customer = new SellerAgent(); // the customer is owed the credit: it plays the "supplier" side of the obligation
const provider = new BuyerAgent(); // the provider owes it: it plays the "buyer" side (DEMO key)
const uw = new UnderwriterAgent({ pool: U.pool, guard: U.guard, agent: U.agent, agentEnv: U.agentEnv });
const run = Date.now().toString(36).toUpperCase();
const PROVIDER = "cloudco";
const CUSTOMER = "sunrise-supplier";

// 0. provider org exists in the registry (trusted admin issues org IDs, as for every demo org)
const [, , exists] = (await publicClient.readContract({ address: cfg.registry, abi: regAbi, functionName: "orgs", args: [orgId(PROVIDER)] })) as readonly [Hex, Hex, boolean];
if (!exists) await mined(await admin.writeContract({ address: cfg.registry, abi: regAbi, functionName: "registerOrg", args: [orgId(PROVIDER), provider.address, accounts.deployer as Hex], gas: 300_000n }), "admin registerOrg cloudco (signer = buyer agent, DEMO)");

// 1. terms from ENS
const { terms, source } = await readSlaTerms(PROVIDER);
console.log(`[SLA] terms from ${source}: target ${terms.targetBps} bps, fee ${terms.monthlyFee}`);

// 2. provider signs the month's uptime record; it goes to HCS
const rec: UptimeRecord = { provider: PROVIDER, customer: CUSTOMER, period: `2026-11-${run}`, uptimeBps: 9950 };
const pw = wallet("AGENT_PK_BUYER");
const sig = await pw.signTypedData({ domain: uptimeDomain, types: uptimeTypes, primaryType: "UptimeRecord", message: rec });
const up = await signAndPublish(pw.account, "provider", "acceptance", "SLA_UPTIME_RECORD", { ...rec, sig });
console.log(`[SLA] provider-signed uptime ${rec.uptimeBps} bps -> HCS seq ${up.seq}`);

// 3. customer agent checks the signature against the ENS signer and computes the credit (no human files it)
const sigOk = await verifyUptime(rec, sig, terms.providerSigner as Hex);
const c = slaCredit(terms, rec.uptimeBps);
console.log(`[SLA] signature ${sigOk ? "VALID" : "INVALID"}; credit ${c.credit} (${c.reason})`);
if (!sigOk || c.credit === 0n) throw new Error("no valid claim");

// 4. the claim becomes an obligation on the same registry: the "PO" is the service contract line for the credit,
//    the "receipt" is the provider-signed uptime record
const po: PurchaseOrder = { poNumber: `SLA-${run}`, buyerOrg: PROVIDER, supplierOrg: CUSTOMER, currency: "tUSD", lines: [{ line: 1, sku: `SLA-CREDIT-${rec.period}`, qty: 1, unitPrice: c.credit.toString() }] };
await provider.registerPo(po);
const receipt = await provider.signReceipt({ receiptId: `UPTIME-${rec.period}`, poNumber: po.poNumber, line: 1, qtyReceived: 1, receivedAt: new Date().toISOString() });
const now = Number((await publicClient.getBlock()).timestamp);
const inv: Invoice = {
  invoiceNumber: `CLAIM-${run}`, poNumber: po.poNumber, buyerOrg: PROVIDER, supplierOrg: CUSTOMER, currency: "tUSD",
  lines: [{ line: 1, qty: 1, unitPrice: c.credit.toString() }], amount: c.credit.toString(),
  issueDate: new Date().toISOString().slice(0, 10), dueDate: new Date((now + 180) * 1000).toISOString(),
  receiptIds: [receipt.receiptId], version: 1, maxDiscountBps: 300, category: "sla-credit",
  notes: `SLA credit claim: uptime record HCS seq ${up.seq}, ${c.reason}, terms ${source}`,
};
const { id } = await customer.issue(inv);
const review = await provider.review(id, inv, po, [receipt]);
await waitForSeq(review.hcs.topicId, review.hcs.seq);
console.log(`[SLA] provider review: ${review.match.ok ? "ACCEPTED" : "REJECTED"} ${review.match.checks.filter((x) => !x.ok).map((x) => x.name).join(",")}`);
if (!review.match.ok) throw new Error("provider rejected the claim");

// 5. same underwriter loop
const r = await uw.decide(id, { seller: customer, invoice: inv, scenario: "sla" });
console.log(`[SLA] underwriter: ${r.memo.chosen.action} ${r.memo.chosen.advance} @ ${r.memo.chosen.discountBps}bps; challenger ${r.challenge.verdict}; ${r.acted} memo seq ${r.memoPub.seq}`);
if (r.fundTx) console.log(`[SLA] fund tx ${hashscanTx(r.fundTx)}`);

// 6. same HIP-1215 collection from the provider's escrow
let status = 0;
if (r.acted === "FUNDED") {
  await provider.depositEscrow(PROVIDER, c.credit);
  status = 1;
  for (let i = 0; i < 40 && status === 1; i++) {
    const a = (await publicClient.readContract({ address: p2.collection, abi: collAbi, functionName: "arms", args: [id] })) as readonly [Hex, bigint, number, bigint, Hex, number];
    status = Number(a[2]);
    if (status === 1) await new Promise((res) => setTimeout(res, 15_000));
  }
  console.log(`[SLA] collection ${["None", "Armed", "Collected"][status]}`);
  if (status === 2) { const rf = await uw.reflect(id); console.log(`[SLA] REFLECTION ${rf.mirrorUrl}`); }
}
console.log(`\nSLA RESULT: ${r.acted === "FUNDED" && status === 2 ? "PASS" : "FAIL"} (claim filed from signed proof, accepted, funded, collected on schedule)`);
closeHcs();
