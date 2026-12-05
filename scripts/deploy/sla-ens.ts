// SLA-credit obligation type: write the provider's SLA terms and its acceptance mandate as ENS text records (Sepolia).
// DEMO: "cloudco" is a builder-made provider org; its signer is the builder's buyer-agent key (labelled in README).
// Writer = DEPLOYER_PK (holds the resolver's root roles), standing in for the human principal, as in phase5-ens.ts.
// Run: npx tsx scripts/deploy/sla-ens.ts
import { createPublicClient, createWalletClient, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { addEnsContracts } from "@ensdomains/ensjs";
import { setRecords } from "@ensdomains/ensjs/wallet/v2";
import { need, sepoliaTransport } from "../phase0/env.js";
import { ENS_NAME, mandateKey, MandateSchema, readMandate } from "../../agents/lib/ens.js";
import { readSlaTerms, slaKey, SlaTermsSchema } from "../../agents/lib/sla.js";
import ens from "../../config/ens.sepolia.json" with { type: "json" };

const T = 1_000_000n;
const providerSigner = privateKeyToAccount(need("AGENT_PK_BUYER") as Hex).address;
const terms = SlaTermsSchema.parse({
  v: 1, provider: "cloudco", customer: "sunrise-supplier", monthlyFee: (20_000n * T).toString(), targetBps: 9990,
  tiers: [{ belowBps: 9990, creditBps: 1000 }, { belowBps: 9900, creditBps: 2500 }], providerSigner,
});
const mandate = MandateSchema.parse({ v: 1, buyerOrg: "cloudco", spendCap: (10_000n * T).toString(), vendors: ["sunrise-supplier"], categories: ["sla-credit"], expiry: "2026-12-31" });
const chain = addEnsContracts(sepolia);
const transport = sepoliaTransport();
const w = createWalletClient({ chain, transport, account: privateKeyToAccount(need("DEPLOYER_PK") as Hex) });
const pub = createPublicClient({ chain, transport });
const h = await setRecords(w, { name: ENS_NAME, resolverAddress: ens.resolver as Hex, texts: [
  { key: slaKey("cloudco"), value: JSON.stringify(terms) },
  { key: mandateKey("cloudco"), value: JSON.stringify(mandate) },
] });
console.log(`setRecords sla terms + mandate: ${(await pub.waitForTransactionReceipt({ hash: h })).status} https://sepolia.etherscan.io/tx/${h}`);
console.log("read back:", (await readSlaTerms("cloudco")).source, (await readMandate("cloudco")).source);
