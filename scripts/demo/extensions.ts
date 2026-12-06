// ObligationExtensions live run on Hedera testnet (standalone module; NOT wired into FundingPool.fund()).
// Deploys the module once, then exercises each mechanism on a REAL obligation created by the same seller and
// buyer agents as the demo (registered + EIP-712 accepted in ObligationRegistry, logged to HCS):
//   X1 cross-chain authorization certificate: a verifier key reads Sepolia ENS (mandate, payout, finalized block)
//      and signs an EIP-712 certificate; replay is rejected; revocation by mandate version.
//   X2 mandate capacity reserved on-chain by the certified buyer agent; an over-capacity reservation is rejected.
//   X3/X4 binding quotes (advance escrowed, face held) and partial assignment across two lenders; a third lender's
//      over-assignment is rejected; an expired quote is returned to its lender.
//   X5 dispute freeze, two-party resolution, then settlement paying each assignee its face.
// HONEST LABEL: every key here is builder-owned (verifier = deployer key; lenders = underwriter, competing lender,
// challenger accounts). Evidence is written to config/extensions.hedera.json.
// Run: npx tsx scripts/demo/extensions.ts   (after `forge build` in contracts/)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, keccak256, namehash, toHex, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { sepoliaTransport } from "../phase0/env.js";
import { artifact, hashscanContract, hashscanTx, mined, pk, publicClient, readConfig, wallet } from "../deploy/common.js";
import { SellerAgent } from "../../agents/seller/index.js";
import { BuyerAgent } from "../../agents/buyer/index.js";
import { ENS_NAME, readMandate, readPayout } from "../../agents/lib/ens.js";
import type { Invoice, PurchaseOrder } from "../../agents/lib/match.js";

const OUT = new URL("../../config/extensions.hedera.json", import.meta.url);
const T = 1_000_000n;
const cfg = readConfig();
const { abi, bytecode } = artifact("ObligationExtensions.sol", "ObligationExtensions");
const tokAbi = artifact("TestToken.sol", "TestToken").abi;
const regAbi = artifact("ObligationRegistry.sol", "ObligationRegistry").abi;

const admin = wallet("HEDERA_OPERATOR_KEY");
const verifier = privateKeyToAccount(pk("DEPLOYER_PK"));
const buyerW = wallet("AGENT_PK_BUYER");
const sellerW = wallet("AGENT_PK_SELLER");
const lenders = { A: wallet("AGENT_PK_UNDERWRITER"), B: wallet("AGENT_PK_COMPETING_LENDER"), C: wallet("AGENT_PK_CHALLENGER") };

type Step = { step: string; result: "OK" | "REVERTED (expected)"; tx?: Hex; detail?: string };
type Out = { address: Hex; deployTx: Hex; verifier: Hex; runs: { at: string; obligationId: Hex; invoiceNumber: string; steps: Step[] }[] };
const out: Partial<Out> = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
const steps: Step[] = [];
const ok = (step: string, tx: Hex, detail?: string) => { steps.push({ step, result: "OK", tx, detail }); };

// ---- deploy once
if (!out.address) {
  const hash = await admin.deployContract({ abi, bytecode, args: [cfg.registry, cfg.token, admin.account.address], gas: 6_000_000n });
  const r = await mined(hash, "deploy ObligationExtensions");
  out.address = r.contractAddress! as Hex;
  out.deployTx = hash;
  out.verifier = verifier.address;
  console.log(`  @ ${out.address} ${hashscanContract(out.address)}`);
  await mined(await admin.writeContract({ address: out.address, abi, functionName: "setVerifier", args: [verifier.address, true, 1], gas: 200_000n }), "setVerifier(deployer key, threshold 1)");
  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
}
const X = out.address as Hex;
const read = <R,>(functionName: string, args: unknown[] = []) => publicClient.readContract({ address: X, abi, functionName, args } as never) as Promise<R>;
type W = ReturnType<typeof wallet>;
async function send(w: W, functionName: string, args: unknown[], label: string, gas = 1_200_000n) {
  const h = await w.writeContract({ address: X, abi, functionName, args, gas } as never);
  await mined(h, label);
  return h;
}
/** Simulate to capture the revert reason, then send it anyway so the rejection is a real on-chain tx. */
async function expectRevert(w: W, functionName: string, args: unknown[], label: string) {
  let reason = "reverted";
  try { await publicClient.simulateContract({ address: X, abi, functionName, args, account: w.account } as never); throw new Error(`${label}: expected a revert but simulation passed`); }
  catch (e) { const m = String((e as Error).message); if (m.includes("expected a revert")) throw e; reason = (m.match(/reverted with the following reason:\s*\n?\s*([^\n]+)/)?.[1] ?? m.match(/Error: ([A-Za-z]+\([^)]*\))/)?.[1] ?? m.split("\n")[0]).trim(); }
  const h = await w.writeContract({ address: X, abi, functionName, args, gas: 400_000n } as never);
  const r = await publicClient.waitForTransactionReceipt({ hash: h, timeout: 90_000 });
  if (r.status !== "reverted") throw new Error(`${label}: expected revert, got success ${h}`);
  console.log(`${label}: REVERTED as expected (${reason}) ${hashscanTx(h)}`);
  steps.push({ step: label, result: "REVERTED (expected)", tx: h, detail: reason });
}

// ---- a real obligation: PO + delivery receipt + invoice, buyer three-way match + ENS mandate + EIP-712 acceptance
const tag = `EXT-${Date.now().toString(36).toUpperCase()}`;
const seller = new SellerAgent(), buyer = new BuyerAgent();
const po: PurchaseOrder = { poNumber: `PO-${tag}`, buyerOrg: "acme-buyer", supplierOrg: "sunrise-supplier", currency: "tUSD", lines: [{ line: 1, sku: "PALLET-WRAP", qty: 10, unitPrice: (100n * T).toString() }] };
await buyer.registerPo(po);
const receipt = await buyer.signReceipt({ receiptId: `GRN-${tag}`, poNumber: po.poNumber, line: 1, qtyReceived: 10, receivedAt: new Date().toISOString() });
const now = Number((await publicClient.getBlock()).timestamp);
const inv: Invoice = {
  invoiceNumber: `INV-${tag}`, poNumber: po.poNumber, buyerOrg: "acme-buyer", supplierOrg: "sunrise-supplier", currency: "tUSD",
  lines: [{ line: 1, qty: 10, unitPrice: (100n * T).toString() }], amount: (1000n * T).toString(),
  issueDate: new Date().toISOString().slice(0, 10), dueDate: new Date((now + 7 * 86400) * 1000).toISOString(),
  receiptIds: [receipt.receiptId], version: 1, maxDiscountBps: 300, category: "packaging",
};
const { id } = await seller.issue(inv);
const review = await buyer.review(id, inv, po, [receipt]);
if (!review.match.ok) throw new Error("buyer did not accept the obligation; stopping");
console.log(`obligation ${inv.invoiceNumber} ${id} accepted (1,000 tUSD, due in 7 days)`);

// ---- X1: certificate built from live Sepolia ENS state, signed by the verifier key
const sep = createPublicClient({ chain: sepolia, transport: sepoliaTransport() });
const blk = await sep.getBlock({ blockTag: "finalized" });
const { mandate, raw, source } = await readMandate("acme-buyer");
const payout = await readPayout();
const orgBuyer = keccak256(toHex("org:acme-buyer"));
const orgSupplier = keccak256(toHex("org:sunrise-supplier"));
const [buyerSigner, buyerPayout] = (await publicClient.readContract({ address: cfg.registry, abi: regAbi, functionName: "orgs", args: [orgBuyer] })) as [Hex, Hex, boolean];
if (buyerSigner.toLowerCase() !== buyerW.account.address.toLowerCase()) throw new Error("buyer agent is not acme-buyer's registry signer");
const domain = { name: "AcceptedExtensions", version: "1", chainId: 296, verifyingContract: X } as const;
const types = { AuthorizationCertificate: [
  { name: "organizationId", type: "bytes32" }, { name: "ensNode", type: "bytes32" }, { name: "approvedPayoutAccount", type: "address" },
  { name: "authorizedAgent", type: "address" }, { name: "mandateHash", type: "bytes32" }, { name: "mandateVersion", type: "uint32" },
  { name: "maxTotalCommitments", type: "uint256" }, { name: "sourceChainId", type: "uint256" }, { name: "sourceBlockHash", type: "bytes32" },
  { name: "destinationChainId", type: "uint256" }, { name: "destinationContract", type: "address" }, { name: "validUntil", type: "uint64" }, { name: "nonce", type: "uint256" },
] } as const;
const baseNonce = BigInt(Date.now());
const certFor = (o: { org: Hex; payout: Hex; agent: Hex; mandateHash: Hex; version: number; cap: bigint; nonce: bigint }) => ({
  organizationId: o.org, ensNode: namehash(ENS_NAME), approvedPayoutAccount: o.payout, authorizedAgent: o.agent, mandateHash: o.mandateHash,
  mandateVersion: o.version, maxTotalCommitments: o.cap, sourceChainId: 11155111n, sourceBlockHash: blk.hash!, destinationChainId: 296n,
  destinationContract: X, validUntil: BigInt(now + 2 * 86400), nonce: o.nonce,
});
// Capacity: the ENS mandate's spendCap is used as the org's total-commitment capacity in this module.
const cap = BigInt(mandate.spendCap);
const cBuyer = certFor({ org: orgBuyer, payout: buyerPayout, agent: buyerW.account.address, mandateHash: keccak256(toHex(raw)), version: mandate.v, cap, nonce: baseNonce });
const sigB = await verifier.signTypedData({ domain, types, primaryType: "AuthorizationCertificate", message: cBuyer });
ok("X1 certificate for acme-buyer (Sepolia ENS mandate + finalized block, signed by verifier)", await send(buyerW, "submitCertificate", [cBuyer, [sigB]], "X1 submitCertificate acme-buyer"), `${source}; Sepolia block ${blk.number} ${blk.hash}; capacity ${Number(cap / T).toLocaleString()} tUSD`);
const [supSigner] = (await publicClient.readContract({ address: cfg.registry, abi: regAbi, functionName: "orgs", args: [orgSupplier] })) as [Hex, Hex, boolean];
const cSup = certFor({ org: orgSupplier, payout: payout.payout as Hex, agent: supSigner, mandateHash: keccak256(toHex(payout.payout.toLowerCase())), version: 1, cap: 0n, nonce: baseNonce + 1n });
const sigS = await verifier.signTypedData({ domain, types, primaryType: "AuthorizationCertificate", message: cSup });
ok("X1 certificate for sunrise-supplier (payout from ENS accepted.payout)", await send(sellerW, "submitCertificate", [cSup, [sigS]], "X1 submitCertificate sunrise-supplier"), `${payout.source} = ${payout.payout}`);
await expectRevert(buyerW, "submitCertificate", [cBuyer, [sigB]], "X1 replayed certificate");

// ---- X2: mandate capacity
const committedBefore = await read<bigint>("committed", [orgBuyer]);
ok("X2 buyer agent reserves mandate capacity for the 1,000 tUSD obligation", await send(buyerW, "reserveCapacity", [id], "X2 reserveCapacity"), `committed ${committedBefore / T} -> ${(await read<bigint>("committed", [orgBuyer])) / T} of ${cap / T} tUSD`);
await expectRevert(buyerW, "reserveCapacity", [id], "X2 second reservation of the same obligation");

// ---- X3/X4: binding quotes + partial assignment
const mint = async (to: Hex, amt: bigint, who: string) => mined(await admin.writeContract({ address: cfg.token, abi: tokAbi, functionName: "mint", args: [to, amt], gas: 200_000n }), `mint ${amt / T} tUSD -> ${who} (builder-owned)`);
for (const [k, w] of Object.entries(lenders)) {
  const bal = (await publicClient.readContract({ address: cfg.token, abi: tokAbi, functionName: "balanceOf", args: [w.account.address] })) as bigint;
  if (bal < 1000n * T) await mint(w.account.address, 2000n * T, `lender ${k}`);
  await mined(await w.writeContract({ address: cfg.token, abi: tokAbi, functionName: "approve", args: [X, 10_000n * T], gas: 100_000n }), `lender ${k} approve`);
}
await mined(await buyerW.writeContract({ address: cfg.token, abi: tokAbi, functionName: "approve", args: [X, 10_000n * T], gas: 100_000n }), "buyer approve (for settlement)");
const exp = BigInt(now + 3600);
const qid = async () => (await read<bigint>("quoteCount")) - 1n;
ok("X4 lender A (underwriter) binding quote: 600 face for 582 advance, escrowed", await send(lenders.A, "openQuote", [id, 600n * T, 582n * T, exp], "X4 openQuote A"));
const qa = await qid();
ok("X4 lender B (competing lender) binding quote: 300 face for 291 advance, escrowed", await send(lenders.B, "openQuote", [id, 300n * T, 291n * T, exp], "X4 openQuote B"));
const qb = await qid();
ok("X3 supplier accepts A: 582 tUSD paid to supplier payout", await send(sellerW, "acceptQuote", [qa], "X3 acceptQuote A"));
ok("X3 supplier accepts B: 291 tUSD paid to supplier payout", await send(sellerW, "acceptQuote", [qb], "X3 acceptQuote B"), `assigned ${(await read<bigint>("assignedFace", [id])) / T} of 1,000; remaining ${(await read<bigint>("remainingFace", [id])) / T}`);
await expectRevert(lenders.C, "openQuote", [id, 500n * T, 485n * T, exp], "X3 lender C tries to buy 500 face (only 100 left)");
// short quote that expires, then is returned
const shortExp = BigInt(Number((await publicClient.getBlock()).timestamp) + 20);
ok("X4 lender C binding quote for the last 100 face, expiring in ~20 s", await send(lenders.C, "openQuote", [id, 100n * T, 97n * T, shortExp], "X4 openQuote C (short)"));
const qc = await qid();
while (Number((await publicClient.getBlock()).timestamp) <= Number(shortExp)) await new Promise((r) => setTimeout(r, 4000));
await expectRevert(sellerW, "acceptQuote", [qc], "X4 supplier tries to accept C's quote after expiry");
ok("X4 expired quote: 97 tUSD escrow returned to lender C, face released", await send(lenders.C, "expireQuote", [qc], "X4 expireQuote C"));

// ---- X5: dispute, two-party resolution, settlement
ok("X5 buyer opens a dispute (obligation frozen)", await send(buyerW, "openDispute", [id, keccak256(toHex("2 pallets damaged on arrival"))], "X5 openDispute"));
await expectRevert(buyerW, "settle", [id], "X5 settlement attempted while frozen");
await expectRevert(buyerW, "voteResolution", [id, 2, keccak256(toHex("cancel"))], "X5 buyer votes CANCEL although lenders hold assignments");
const note = keccak256(toHex("resolved: replacement pallets shipped"));
ok("X5 buyer votes RESUME", await send(buyerW, "voteResolution", [id, 1, note], "X5 buyer vote"));
ok("X5 supplier votes RESUME (both agree: unfrozen)", await send(sellerW, "voteResolution", [id, 1, note], "X5 supplier vote"), `frozen=${await read<boolean>("frozen", [id])}`);
ok("Settlement: buyer pays A 600 and B 300 face; capacity released", await send(buyerW, "settle", [id], "settle"), `committed now ${(await read<bigint>("committed", [orgBuyer])) / T} tUSD`);

// ---- X1 revocation (last: leaves acme-buyer revoked below version mandate.v+1 until a new mandate version is certified)
ok(`X1 admin revokes acme-buyer mandate versions below ${mandate.v + 1}`, await send(admin, "revokeBelow", [orgBuyer, mandate.v + 1], "X1 revokeBelow"), `isAuthorized(buyer agent) = ${await read<boolean>("isAuthorized", [orgBuyer, buyerW.account.address])}`);

(out.runs ??= []).push({ at: new Date().toISOString(), obligationId: id, invoiceNumber: inv.invoiceNumber, steps });
writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log(`\n${steps.length} steps recorded in config/extensions.hedera.json`);
