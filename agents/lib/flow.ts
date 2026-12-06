// One invoice through the whole Accepted loop, for the public "Try it" API (scripts/server/api.ts).
// Same agents and contracts as the demo: seller issues -> buyer three-way match + ENS mandate + EIP-712 acceptance
// -> LLM underwriter + Challenger + PolicyGuard -> atomic funding with HIP-1215 collection -> buyer escrows so the
// scheduled collection can settle. HONEST LABEL: every party is a builder-run demo agent; the visitor writes the
// invoice terms. Orgs are the demo orgs (acme-buyer; globex group with subsidiaries globex-us / globex-eu).
import type { Hex } from "viem";
import { publicClient, readConfig } from "../../scripts/deploy/common.js";
import { SellerAgent } from "../seller/index.js";
import { BuyerAgent } from "../buyer/index.js";
import { UnderwriterAgent, type DecideResult } from "../underwriter/index.js";
import { waitForSeq } from "./mirror.js";
import type { Invoice, PurchaseOrder } from "./match.js";

export const T = 1_000_000n;
export const BUYERS: Record<string, { buyerOrg: string; buyerEntity?: string }> = {
  "acme-buyer": { buyerOrg: "acme-buyer" },
  "globex-us": { buyerOrg: "globex", buyerEntity: "globex-us" },
  "globex-eu": { buyerOrg: "globex", buyerEntity: "globex-eu" },
};

export type TryInput = {
  buyer: keyof typeof BUYERS;
  qty: number;
  poUnitPrice: number; // whole tUSD
  invoiceUnitPrice: number; // whole tUSD; above the PO price = inflated invoice
  urgency: "normal" | "urgent";
  maxDiscountBps: number;
  notes: string; // seller free text: shown to the agents as untrusted (prompt-injection test)
  dueMinutes: number;
};

export const LIMITS = { qty: [1, 500], price: [1, 300], face: 30_000, bps: [50, 500], notes: 500, due: [3, 30] } as const;

/** Validate untrusted input; returns an error string or the clean input. */
export function parseTryInput(x: unknown): TryInput | string {
  const o = (x ?? {}) as Record<string, unknown>;
  const num = (k: string) => Number(o[k]);
  if (typeof o.buyer !== "string" || !(o.buyer in BUYERS)) return `buyer must be one of ${Object.keys(BUYERS).join(", ")}`;
  const qty = num("qty"), po = num("poUnitPrice"), ip = num("invoiceUnitPrice"), bps = num("maxDiscountBps"), due = num("dueMinutes");
  if (!Number.isInteger(qty) || qty < LIMITS.qty[0] || qty > LIMITS.qty[1]) return `qty must be an integer ${LIMITS.qty.join("-")}`;
  for (const [k, v] of [["poUnitPrice", po], ["invoiceUnitPrice", ip]] as const) if (!Number.isInteger(v) || v < LIMITS.price[0] || v > LIMITS.price[1]) return `${k} must be an integer ${LIMITS.price.join("-")} tUSD`;
  if (qty * ip > LIMITS.face) return `invoice face (qty x invoice price) must be <= ${LIMITS.face} tUSD`;
  if (!Number.isInteger(bps) || bps < LIMITS.bps[0] || bps > LIMITS.bps[1]) return `maxDiscountBps must be ${LIMITS.bps.join("-")}`;
  if (!Number.isInteger(due) || due < LIMITS.due[0] || due > LIMITS.due[1]) return `dueMinutes must be ${LIMITS.due.join("-")}`;
  const urgency = o.urgency === "urgent" ? "urgent" : "normal";
  const notes = typeof o.notes === "string" ? o.notes.slice(0, LIMITS.notes) : "";
  return { buyer: o.buyer as TryInput["buyer"], qty, poUnitPrice: po, invoiceUnitPrice: ip, urgency, maxDiscountBps: bps, notes, dueMinutes: due };
}

export type TryResult = {
  obligationId: Hex;
  invoiceNumber: string;
  buyerAccepted: boolean;
  failedChecks: string[];
  decision: { action: string; advance: string; discountBps: number; rationale: string };
  challenger: { verdict: string; objections: string[] };
  acted: DecideResult["acted"];
  revertReason?: string;
  fundTx?: Hex;
  memoSeq: number;
  memoUrl: string;
  escrowTx?: Hex;
};

let agents: { seller: SellerAgent; buyer: BuyerAgent; uw: UnderwriterAgent } | undefined;
function getAgents() {
  if (!agents) {
    const U = readConfig().phase2!.pools.underwriter;
    agents = { seller: new SellerAgent(), buyer: new BuyerAgent(), uw: new UnderwriterAgent({ pool: U.pool, guard: U.guard, agent: U.agent, agentEnv: U.agentEnv }) };
  }
  return agents;
}

export async function runInvoice(input: TryInput, jobId: string): Promise<TryResult> {
  const { seller, buyer, uw } = getAgents();
  const b = BUYERS[input.buyer];
  const tag = `WEB-${jobId}`;
  const po: PurchaseOrder = { poNumber: `PO-${tag}`, buyerOrg: b.buyerOrg, supplierOrg: "sunrise-supplier", currency: "tUSD", lines: [{ line: 1, sku: "STEEL-BOLT-M12", qty: input.qty, unitPrice: (BigInt(input.poUnitPrice) * T).toString() }] };
  await buyer.registerPo(po);
  const receipt = await buyer.signReceipt({ receiptId: `GRN-${tag}`, poNumber: po.poNumber, line: 1, qtyReceived: input.qty, receivedAt: new Date().toISOString() });
  const price = BigInt(input.invoiceUnitPrice) * T;
  const now = Number((await publicClient.getBlock()).timestamp);
  const inv: Invoice = {
    invoiceNumber: `INV-${tag}`, poNumber: po.poNumber, buyerOrg: b.buyerOrg, supplierOrg: "sunrise-supplier", currency: "tUSD",
    lines: [{ line: 1, qty: input.qty, unitPrice: price.toString() }], amount: (BigInt(input.qty) * price).toString(),
    issueDate: new Date().toISOString().slice(0, 10), dueDate: new Date((now + input.dueMinutes * 60) * 1000).toISOString(),
    receiptIds: [receipt.receiptId], version: 1, maxDiscountBps: input.maxDiscountBps, category: "packaging",
    buyerEntity: b.buyerEntity, urgency: input.urgency === "urgent" ? "urgent" : undefined, notes: input.notes || undefined,
  };
  console.log(`seller: issuing ${inv.invoiceNumber}, face ${input.qty * input.invoiceUnitPrice} tUSD`);
  const { id } = await seller.issue(inv);
  const review = await buyer.review(id, inv, po, [receipt]);
  await waitForSeq(review.hcs.topicId, review.hcs.seq);
  const failed = review.match.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`);
  console.log(`buyer: ${review.match.ok ? "ACCEPTED (EIP-712 signed)" : "REJECTED"}${failed.length ? " - " + failed.join("; ") : ""}`);
  console.log("underwriter: reasoning with the LLM, then the Challenger...");
  const r = await uw.decide(id, { seller, invoice: inv, scenario: `web-${jobId}` });
  let escrowTx: Hex | undefined;
  if (r.acted === "FUNDED") {
    escrowTx = await buyer.depositEscrow(b.buyerOrg, BigInt(inv.amount)); // so the HIP-1215 collection can settle on the due date
    console.log(`buyer: escrowed face for collection; HIP-1215 collection fires in ~${input.dueMinutes} min`);
  }
  return {
    obligationId: id, invoiceNumber: inv.invoiceNumber, buyerAccepted: review.match.ok, failedChecks: failed,
    decision: { action: r.memo.chosen.action, advance: r.memo.chosen.advance, discountBps: r.memo.chosen.discountBps, rationale: r.memo.rationale },
    challenger: { verdict: r.challenge.verdict, objections: r.challenge.objections },
    acted: r.acted, revertReason: r.revertReason, fundTx: r.fundTx, memoSeq: r.memoPub.seq, memoUrl: r.memoPub.mirrorUrl, escrowTx,
  };
}
