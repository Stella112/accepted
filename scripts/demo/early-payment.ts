// Early payment (spec 2.3 "Early repayment needs financier authorization"; Collection C6) on Hedera testnet.
// A clean invoice is funded by the LLM underwriter (normal loop), the buyer escrows, then asks to pay early for a
// discount. Only the financier (underwriter) can authorize it: it grants at most the unearned part of its funding
// discount (pro-rata by time left), signs EIP-712 EarlyPayment, and the buyer calls Collection.payEarly.
// A buyer-signed (self-authorized) attempt is shown reverting first. HONEST LABELS: demo orgs/invoice, builder keys.
// Run: npx tsx scripts/demo/early-payment.ts [--mock-llm]
import type { Hex } from "viem";
import { artifact, publicClient, readConfig, wallet, hashscanTx } from "../deploy/common.js";
import { SellerAgent } from "../../agents/seller/index.js";
import { BuyerAgent } from "../../agents/buyer/index.js";
import { UnderwriterAgent } from "../../agents/underwriter/index.js";
import { closeHcs } from "../../agents/lib/hcs.js";
import { waitForSeq } from "../../agents/lib/mirror.js";
import type { Invoice, PurchaseOrder } from "../../agents/lib/match.js";

const cfg = readConfig();
const p2 = cfg.phase2!;
const U = p2.pools.underwriter;
const collAbi = artifact("Collection.sol", "Collection").abi;
const seller = new SellerAgent();
const buyer = new BuyerAgent();
const uw = new UnderwriterAgent({ pool: U.pool, guard: U.guard, agent: U.agent, agentEnv: U.agentEnv });
const T = 1_000_000n;
const run = Date.now().toString(36).toUpperCase();
const qty = 50, price = 100n * T;

const po: PurchaseOrder = { poNumber: `PO-EP-${run}`, buyerOrg: "acme-buyer", supplierOrg: "sunrise-supplier", currency: "tUSD", lines: [{ line: 1, sku: "STEEL-BOLT-M12", qty, unitPrice: price.toString() }] };
await buyer.registerPo(po);
const receipt = await buyer.signReceipt({ receiptId: `GRN-EP-${run}`, poNumber: po.poNumber, line: 1, qtyReceived: qty, receivedAt: new Date().toISOString() });
const now = Number((await publicClient.getBlock()).timestamp);
const inv: Invoice = {
  invoiceNumber: `INV-EP-${run}`, poNumber: po.poNumber, buyerOrg: "acme-buyer", supplierOrg: "sunrise-supplier", currency: "tUSD",
  lines: [{ line: 1, qty, unitPrice: price.toString() }], amount: (BigInt(qty) * price).toString(),
  issueDate: new Date().toISOString().slice(0, 10), dueDate: new Date((now + 1800) * 1000).toISOString(),
  receiptIds: [receipt.receiptId], version: 1, maxDiscountBps: 300, category: "packaging",
};
const { id } = await seller.issue(inv);
const review = await buyer.review(id, inv, po, [receipt]);
await waitForSeq(review.hcs.topicId, review.hcs.seq);
const r = await uw.decide(id, { seller, invoice: inv, scenario: "early" });
console.log(`[EP] underwriter ${r.memo.chosen.action} ${r.memo.chosen.advance} @ ${r.memo.chosen.discountBps} bps -> ${r.acted} (memo seq ${r.memoPub.seq})`);
if (r.acted !== "FUNDED") throw new Error("not funded; nothing to pay early");
await buyer.depositEscrow("acme-buyer", BigInt(inv.amount));

// 1. buyer tries to authorize its own discount -> reverts (only the financier may)
const bw = wallet("AGENT_PK_BUYER");
const dl = BigInt(Number((await publicClient.getBlock()).timestamp) + 600);
const selfSig = await bw.signTypedData({ domain: { name: "AcceptedCollection", version: "1", chainId: 296, verifyingContract: p2.collection }, types: { EarlyPayment: [{ name: "obligationId", type: "bytes32" }, { name: "discountBps", type: "uint16" }, { name: "deadline", type: "uint64" }] }, primaryType: "EarlyPayment", message: { obligationId: id, discountBps: 100, deadline: dl } });
let selfRejected = false;
try {
  await publicClient.simulateContract({ account: bw.account, address: p2.collection, abi: collAbi, functionName: "payEarly", args: [id, 100, dl, selfSig] });
} catch (e) {
  selfRejected = /BadFinancierSig/.test(String((e as Error).message));
  console.log(`[EP] buyer self-authorized discount: ${selfRejected ? "REJECTED (BadFinancierSig)" : String(e).slice(0, 200)}`);
}

// 2. buyer asks the financier for 100 bps; the underwriter grants what its rule allows
const a = await uw.authorizeEarlyPayment(id, 100);
console.log(`[EP] financier: requested 100 bps, max ${a.maxBps}, granted ${a.grantedBps} bps (HCS collection seq ${a.hcs.seq})`);
let pass = false;
if (a.sig) {
  const tx = await buyer.payEarly(id, a.grantedBps, a.deadline, a.sig);
  const arm = (await publicClient.readContract({ address: p2.collection, abi: collAbi, functionName: "arms", args: [id] })) as readonly [Hex, bigint, number, bigint, Hex, number];
  const early = (await publicClient.readContract({ address: p2.collection, abi: collAbi, functionName: "paidEarly", args: [id] })) as boolean;
  console.log(`[EP] payEarly ${hashscanTx(tx)}; status ${["None", "Armed", "Collected"][arm[2]]}; paidEarly ${early}`);
  pass = arm[2] === 2 && early;
  if (pass) console.log(`[EP] REFLECTION ${(await uw.reflect(id)).mirrorUrl}`);
}
console.log(`\nEARLY PAYMENT RESULT: ${pass && selfRejected ? "PASS" : "FAIL"} (self-authorized discount rejected; financier-authorized early payment settled)`);
closeHcs();
