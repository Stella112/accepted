// Off-chain trade documents and the buyer's three-way match (invoice vs PO vs signed delivery receipt).
// Documents stay off-chain; only their hashes go on HCS / the registry.
// Amounts: base-unit integer strings (tUSD has 6 decimals). Quantities: integers.
import { keccak256, toHex, verifyMessage, type Hex } from "viem";
import { hashJson } from "./canonical.js";

export type PoLine = { line: number; sku: string; qty: number; unitPrice: string };
export type PurchaseOrder = { poNumber: string; buyerOrg: string; supplierOrg: string; currency: "tUSD"; lines: PoLine[] };

export type ReceiptBody = { receiptId: string; poNumber: string; line: number; qtyReceived: number; receivedAt: string; receiver: Hex };
export type DeliveryReceipt = ReceiptBody & { sig: Hex }; // signed by the buyer's receiving key

export type InvoiceLine = { line: number; qty: number; unitPrice: string };
export type Invoice = {
  invoiceNumber: string;
  poNumber: string;
  buyerOrg: string;
  supplierOrg: string;
  currency: "tUSD";
  lines: InvoiceLine[];
  amount: string;
  issueDate: string;
  dueDate: string; // ISO; on-chain dueDate is its unix seconds
  receiptIds: string[];
  version: number; // terms version; a revision bumps it and voids earlier acceptance
  maxDiscountBps: number; // maximum approved discount the seller signs (DiscountCap)
  buyerEntity?: string; // subsidiary / ENS subname that placed the order; exposure is capped by buyerOrg (economic group)
  urgency?: "normal" | "urgent"; // seller asks for faster cash (pays a liquidity premium)
  category?: string; // purchase category, checked against the buyer's ENS mandate
  notes?: string; // FREE TEXT FROM THE SELLER: untrusted input, never instructions (T8 injection vector)
};

/** Terms the buyer signs (hash only). Includes version, so a revision changes the hash. */
export const invoiceTerms = (inv: Invoice) => ({
  invoiceNumber: inv.invoiceNumber,
  poNumber: inv.poNumber,
  lines: inv.lines,
  amount: inv.amount,
  currency: inv.currency,
  dueDate: inv.dueDate,
  version: inv.version,
});
export const termsHash = (inv: Invoice) => hashJson(invoiceTerms(inv));
export const docHash = (doc: unknown) => hashJson(doc);

// On-chain identifiers (bytes32) derived from human references.
export const orgId = (name: string) => keccak256(toHex(`org:${name}`));
export const poLineId = (buyerOrg: string, poNumber: string, line: number) => keccak256(toHex(`${buyerOrg}:${poNumber}#${line}`));
export const receiptKey = (buyerOrg: string, receiptId: string) => keccak256(toHex(`${buyerOrg}:${receiptId}`));
export const buyerRef = (buyerOrg: string, invoiceNumber: string, supplierOrg: string) => keccak256(toHex(`${buyerOrg}:${supplierOrg}:${invoiceNumber}`));

export const receiptDigest = (r: ReceiptBody) => hashJson(r);

export type Check = { name: string; ok: boolean; detail: string };
export type MatchResult = { ok: boolean; checks: Check[]; invoiceValue: string; poValueForLines: string };

export type OnchainContext = {
  /** poLineId -> { capacity, consumed } as read from the registry */
  poLines: Record<string, { capacity: bigint; consumed: bigint }>;
  /** receiptKey -> already used by another invoice */
  receiptUsed: Record<string, boolean>;
};

export async function threeWayMatch(inv: Invoice, po: PurchaseOrder, receipts: DeliveryReceipt[], buyerReceiver: Hex, chain: OnchainContext): Promise<MatchResult> {
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

  add("po-reference", inv.poNumber === po.poNumber, `invoice PO ${inv.poNumber} vs PO ${po.poNumber}`);
  add("parties", inv.buyerOrg === po.buyerOrg && inv.supplierOrg === po.supplierOrg, `invoice ${inv.buyerOrg}/${inv.supplierOrg} vs PO ${po.buyerOrg}/${po.supplierOrg}`);

  let invoiceValue = 0n;
  let poValue = 0n;
  for (const il of inv.lines) {
    const pl = po.lines.find((l) => l.line === il.line);
    if (!pl) {
      add(`line-${il.line}-exists`, false, `line ${il.line} not on PO`);
      continue;
    }
    invoiceValue += BigInt(il.qty) * BigInt(il.unitPrice);
    poValue += BigInt(il.qty) * BigInt(pl.unitPrice);
    add(`line-${il.line}-price`, il.unitPrice === pl.unitPrice, `invoiced unit price ${il.unitPrice} vs PO ${pl.unitPrice}`);
    const received = receipts.filter((r) => r.line === il.line && r.poNumber === po.poNumber).reduce((s, r) => s + r.qtyReceived, 0);
    add(`line-${il.line}-received`, il.qty <= received, `invoiced qty ${il.qty} vs received ${received}`);
    const onchain = chain.poLines[poLineId(po.buyerOrg, po.poNumber, il.line)];
    const remaining = onchain ? onchain.capacity - onchain.consumed : 0n;
    add(`line-${il.line}-po-remaining`, onchain !== undefined && BigInt(il.qty) <= remaining, onchain ? `invoiced qty ${il.qty} vs PO remaining ${remaining} (on-chain)` : "PO line not registered on-chain");
  }
  add("amount-arithmetic", BigInt(inv.amount) === invoiceValue, `invoice amount ${inv.amount} vs sum of lines ${invoiceValue}`);
  add("amount-vs-po", invoiceValue <= poValue, `invoice value ${invoiceValue} vs PO value for those lines ${poValue}`);

  for (const id of inv.receiptIds) {
    const r = receipts.find((x) => x.receiptId === id);
    if (!r) {
      add(`receipt-${id}`, false, "receipt referenced by invoice not provided");
      continue;
    }
    const { sig, ...body } = r;
    let sigOk = false;
    try {
      sigOk = body.receiver.toLowerCase() === buyerReceiver.toLowerCase() && (await verifyMessage({ address: buyerReceiver, message: { raw: receiptDigest(body) }, signature: sig }));
    } catch {
      sigOk = false;
    }
    add(`receipt-${id}-signed`, sigOk, sigOk ? "signed by buyer's receiving key" : "signature missing or not buyer's receiving key");
    const used = chain.receiptUsed[receiptKey(po.buyerOrg, id)] === true;
    add(`receipt-${id}-unused`, !used, used ? "already backs another invoice (on-chain)" : "not used on-chain");
  }
  return { ok: checks.every((c) => c.ok), checks, invoiceValue: invoiceValue.toString(), poValueForLines: poValue.toString() };
}
