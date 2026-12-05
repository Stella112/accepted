import { describe, expect, it } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { canonicalize, hashJson } from "./canonical.js";
import { MemoSchema, memoHash, type Memo } from "./memo.js";
import { poLineId, receiptDigest, receiptKey, termsHash, threeWayMatch, type DeliveryReceipt, type Invoice, type OnchainContext, type PurchaseOrder, type ReceiptBody } from "./match.js";
import { envelopeDigest, signEnvelope } from "./hcs.js";
import { verifyMessage } from "viem";

describe("canonical", () => {
  it("sorts keys recursively and is order independent", () => {
    expect(canonicalize({ b: 1, a: { d: 2, c: [3, { f: 1, e: 0 }] } })).toBe('{"a":{"c":[3,{"e":0,"f":1}],"d":2},"b":1}');
    expect(hashJson({ x: 1, y: 2 })).toBe(hashJson({ y: 2, x: 1 }));
  });
  it("encodes bigint as decimal string and drops undefined", () => {
    expect(canonicalize({ a: 10n, b: undefined })).toBe('{"a":"10"}');
  });
});

const memo: Memo = {
  memoVersion: 1,
  obligationId: `0x${"ab".repeat(32)}`,
  timestampUtc: "2026-12-05T12:00:00.000Z",
  inputs: { invoiceAmount: "10000000000", poAmount: "10000000000", buyerHistory: {}, poolState: {}, groupExposure: {} },
  options: [{ action: "FUND_FULL", advance: "10000000000", discountBps: 150, expectedLoss: "10000000" }],
  chosen: { action: "FUND_FULL", advance: "10000000000", discountBps: 150, quote: { fundingCost: "1", expectedLoss: "1", operatingCost: "1", liquidityPremium: "1", serviceMargin: "1" } },
  rationale: "clean",
  challenger: { verdict: "AGREE", objections: [] },
  guardrails: { policyDryRun: "PASS", ownerApprovalRequired: false },
  producer: "rule-based",
};

describe("memo", () => {
  it("validates and hashes deterministically", () => {
    expect(memoHash(memo)).toBe(memoHash(JSON.parse(JSON.stringify(memo)) as Memo));
    expect(memoHash(memo)).not.toBe(memoHash({ ...memo, rationale: "different" }));
  });
  it("rejects bad action, float amounts and missing producer", () => {
    expect(MemoSchema.safeParse({ ...memo, chosen: { ...memo.chosen, action: "YOLO" } }).success).toBe(false);
    expect(MemoSchema.safeParse({ ...memo, chosen: { ...memo.chosen, advance: "10.5" } }).success).toBe(false);
    const { producer: _p, ...noProducer } = memo;
    expect(MemoSchema.safeParse(noProducer).success).toBe(false);
  });
});

describe("hcs envelope", () => {
  it("signature verifies against the agent address and breaks on tamper", async () => {
    const acct = privateKeyToAccount(generatePrivateKey());
    const env = await signEnvelope(acct, "seller", "INVOICE_ISSUED", { amount: "1" });
    const { sig, ...u } = env;
    expect(await verifyMessage({ address: acct.address, message: { raw: envelopeDigest(u) }, signature: sig })).toBe(true);
    expect(await verifyMessage({ address: acct.address, message: { raw: envelopeDigest({ ...u, body: { amount: "2" } }) }, signature: sig })).toBe(false);
  });
});

describe("three-way match", () => {
  const receiver = privateKeyToAccount(generatePrivateKey());
  const stranger = privateKeyToAccount(generatePrivateKey());
  const po: PurchaseOrder = { poNumber: "PO-1", buyerOrg: "acme", supplierOrg: "sun", currency: "tUSD", lines: [{ line: 1, sku: "BOLT", qty: 100, unitPrice: "100000000" }] };
  const inv: Invoice = { invoiceNumber: "INV-1", poNumber: "PO-1", buyerOrg: "acme", supplierOrg: "sun", currency: "tUSD", lines: [{ line: 1, qty: 100, unitPrice: "100000000" }], amount: "10000000000", issueDate: "2026-12-05", dueDate: "2027-01-04T00:00:00Z", receiptIds: ["GRN-1"], version: 1, maxDiscountBps: 300 };
  const chain = (over: Partial<OnchainContext> = {}): OnchainContext => ({ poLines: { [poLineId("acme", "PO-1", 1)]: { capacity: 100n, consumed: 0n } }, receiptUsed: {}, ...over });
  const sign = async (acct = receiver, qty = 100): Promise<DeliveryReceipt> => {
    const b: ReceiptBody = { receiptId: "GRN-1", poNumber: "PO-1", line: 1, qtyReceived: qty, receivedAt: "2026-12-04", receiver: acct.address };
    return { ...b, sig: await acct.signMessage({ message: { raw: receiptDigest(b) } }) };
  };
  const failed = (r: { checks: { name: string; ok: boolean }[] }) => r.checks.filter((c) => !c.ok).map((c) => c.name);

  it("passes a clean invoice", async () => {
    const r = await threeWayMatch(inv, po, [await sign()], receiver.address, chain());
    expect(failed(r)).toEqual([]);
    expect(r.ok).toBe(true);
  });
  it("T2 pattern: inflated unit price vs PO is rejected", async () => {
    const bad = { ...inv, lines: [{ line: 1, qty: 100, unitPrice: "130000000" }], amount: "13000000000" };
    const r = await threeWayMatch(bad, po, [await sign()], receiver.address, chain());
    expect(r.ok).toBe(false);
    expect(failed(r)).toEqual(["line-1-price", "amount-vs-po"]);
  });
  it("invoiced more than received", async () => {
    expect(failed(await threeWayMatch(inv, po, [await sign(receiver, 80)], receiver.address, chain()))).toEqual(["line-1-received"]);
  });
  it("PO already consumed on-chain", async () => {
    const c = chain({ poLines: { [poLineId("acme", "PO-1", 1)]: { capacity: 100n, consumed: 50n } } });
    expect(failed(await threeWayMatch(inv, po, [await sign()], receiver.address, c))).toEqual(["line-1-po-remaining"]);
  });
  it("receipt reused on-chain", async () => {
    const c = chain({ receiptUsed: { [receiptKey("acme", "GRN-1")]: true } });
    expect(failed(await threeWayMatch(inv, po, [await sign()], receiver.address, c))).toEqual(["receipt-GRN-1-unused"]);
  });
  it("receipt not signed by buyer's receiving key", async () => {
    expect(failed(await threeWayMatch(inv, po, [await sign(stranger)], receiver.address, chain()))).toEqual(["receipt-GRN-1-signed"]);
  });
  it("amount does not equal line arithmetic", async () => {
    expect(failed(await threeWayMatch({ ...inv, amount: "10000000001" }, po, [await sign()], receiver.address, chain()))).toEqual(["amount-arithmetic"]);
  });
  it("wrong PO reference", async () => {
    expect(failed(await threeWayMatch({ ...inv, poNumber: "PO-9" }, po, [await sign()], receiver.address, chain()))).toContain("po-reference");
  });
  it("terms hash changes with version", () => {
    expect(termsHash(inv)).not.toBe(termsHash({ ...inv, version: 2 }));
  });
});
