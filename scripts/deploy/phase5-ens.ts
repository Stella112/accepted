// Phase 5: write the buyer mandates (v1 JSON) as ENS text records on Sepolia.
// Writer = DEPLOYER_PK, which registered accepted-demo.eth and holds the resolver's root roles (Phase 0 S3);
// it stands in for the human principal (labelled in README). The payout record is NOT written here:
// it changes only through the Bloxchain account (scripts/demo/phase5-t7.ts).
// Run: npx tsx scripts/deploy/phase5-ens.ts
import { createPublicClient, createWalletClient, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { addEnsContracts } from "@ensdomains/ensjs";
import { setRecords } from "@ensdomains/ensjs/wallet/v2";
import { need, sepoliaTransport } from "../phase0/env.js";
import { ENS_NAME, mandateKey, MandateSchema, readMandate, type Mandate } from "../../agents/lib/ens.js";
import ens from "../../config/ens.sepolia.json" with { type: "json" };

const T = 1_000_000n;
const mandates: Mandate[] = [
  { v: 1, buyerOrg: "acme-buyer", spendCap: (30_000n * T).toString(), vendors: ["sunrise-supplier"], categories: ["packaging", "logistics"], expiry: "2026-12-31" },
  { v: 1, buyerOrg: "globex", spendCap: (30_000n * T).toString(), vendors: ["sunrise-supplier"], categories: ["packaging", "logistics"], expiry: "2026-12-31" },
].map((m) => MandateSchema.parse(m));

const chain = addEnsContracts(sepolia);
const transport = sepoliaTransport();
const wallet = createWalletClient({ chain, transport, account: privateKeyToAccount(need("DEPLOYER_PK") as Hex) });
const pub = createPublicClient({ chain, transport });
const h = await setRecords(wallet, { name: ENS_NAME, resolverAddress: ens.resolver as Hex, texts: mandates.map((m) => ({ key: mandateKey(m.buyerOrg), value: JSON.stringify(m) })) });
const r = await pub.waitForTransactionReceipt({ hash: h });
console.log(`setRecords mandates: ${r.status} https://sepolia.etherscan.io/tx/${h}`);
for (const m of mandates) console.log("read back:", (await readMandate(m.buyerOrg)).source, (await readMandate(m.buyerOrg)).raw);
