// One-off: make the ENS payout record equal the supplier payout the Hedera registry actually pays
// (orgs[sunrise-supplier].payout), through the Bloxchain owner-signed path (the only way to write it).
// Run: npx tsx scripts/deploy/phase5-align-payout.ts
import type { Hex } from "viem";
import { artifact, publicClient, readConfig } from "./common.js";
import { orgId } from "../../agents/lib/match.js";
import { readPayout } from "../../agents/lib/ens.js";
import { submitPayoutChange } from "../../agents/lib/bloxchain.js";

const cfg = readConfig();
const org = (await publicClient.readContract({ address: cfg.registry, abi: artifact("ObligationRegistry.sol", "ObligationRegistry").abi, functionName: "orgs", args: [orgId("sunrise-supplier")] })) as readonly [Hex, Hex, boolean];
const ens = (await readPayout()).payout;
console.log(`registry payout ${org[1]} | ENS payout ${ens}`);
if (ens.toLowerCase() !== org[1].toLowerCase()) {
  const r = await submitPayoutChange("OWNER_PK", org[1]);
  console.log(`owner-signed change applied ${r.applied} ${r.etherscan}; ENS now ${(await readPayout()).payout}`);
} else console.log("already aligned");
