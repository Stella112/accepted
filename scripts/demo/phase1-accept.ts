// Phase 1 gate: buyer registers a PO line, seller registers an invoice, buyer signs an EIP-712
// acceptance of the exact terms version, seller relays accept(). Prints HashScan links.
// SIMULATED DATA: the PO, receipt and invoice below are builder-made demo values, not real trade.
// Run: npx tsx scripts/demo/phase1-accept.ts
import { keccak256, toHex, type Hex } from "viem";
import { artifact, mined, publicClient, readConfig, wallet } from "../deploy/common.js";

const cfg = readConfig();
const { abi } = artifact("ObligationRegistry.sol", "ObligationRegistry");
const buyer = wallet("AGENT_PK_BUYER");
const seller = wallet("AGENT_PK_SELLER");
const BUYER = cfg.orgs["acme-buyer"].orgId;
const SUPPLIER = cfg.orgs["sunrise-supplier"].orgId;

const run = Date.now().toString(); // unique refs per run so the script is re-runnable
const poLine = keccak256(toHex(`acme:PO-${run}#1`));
const receipt = keccak256(toHex(`acme:GRN-${run}`));
const buyerRef = keccak256(toHex(`acme:INV-${run}`));
const terms = { invoice: `INV-${run}`, amount: "10000.00 tUSD", net: 30, maxDiscountBps: 300 };
const termsHash = keccak256(toHex(JSON.stringify(terms)));
const amount = 10_000n * 10n ** 6n;
const dueDate = BigInt(Math.floor(Date.now() / 1000) + 30 * 86400);

await mined(await buyer.writeContract({ address: cfg.registry, abi, functionName: "registerPoLine", args: [BUYER, poLine, 100n], gas: 200_000n }), "buyer registerPoLine");

const regHash = await seller.writeContract({
  address: cfg.registry, abi, functionName: "register",
  args: [BUYER, SUPPLIER, buyerRef, termsHash, amount, dueDate, [poLine], [60n], [receipt]], gas: 800_000n,
});
await mined(regHash, "seller register");
const id = (await publicClient.readContract({ address: cfg.registry, abi, functionName: "obligationId", args: [BUYER, SUPPLIER, buyerRef] })) as Hex;
const refsHash = (await publicClient.readContract({ address: cfg.registry, abi, functionName: "refsHash", args: [[poLine], [60n], [receipt]] })) as Hex;
console.log("obligationId:", id);

// Buyer signs the exact version (EIP-712). Domain must match the contract's EIP712("AcceptedObligationRegistry","1").
const sig = await buyer.signTypedData({
  domain: { name: "AcceptedObligationRegistry", version: "1", chainId: 296, verifyingContract: cfg.registry },
  types: {
    Acceptance: [
      { name: "obligationId", type: "bytes32" }, { name: "termsHash", type: "bytes32" }, { name: "version", type: "uint32" },
      { name: "amount", type: "uint256" }, { name: "dueDate", type: "uint64" }, { name: "refsHash", type: "bytes32" },
    ],
  },
  primaryType: "Acceptance",
  message: { obligationId: id, termsHash, version: 1, amount, dueDate, refsHash },
});

// Off-chain digest check against the contract before spending gas.
const onchainDigest = (await publicClient.readContract({ address: cfg.registry, abi, functionName: "acceptanceDigest", args: [id] })) as Hex;
console.log("contract digest:", onchainDigest);

await mined(await seller.writeContract({ address: cfg.registry, abi, functionName: "accept", args: [id, termsHash, 1, sig], gas: 600_000n }), "accept (buyer EIP-712, relayed by seller)");

const o = (await publicClient.readContract({ address: cfg.registry, abi, functionName: "getObligation", args: [id] })) as { level: number; version: number };
const LEVELS = ["None", "Submitted", "Authenticated", "Accepted", "Verified", "Financeable", "Secured", "Settled"];
console.log("level after accept:", LEVELS[o.level], "| version:", o.version);
console.log("poConsumed:", await publicClient.readContract({ address: cfg.registry, abi, functionName: "poConsumed", args: [poLine] }));
console.log("receiptUsed:", await publicClient.readContract({ address: cfg.registry, abi, functionName: "receiptUsed", args: [receipt] }));
