// Retire the current Phase 2 set. History: v1 Collection scheduled collect() at the exact due second, which reverts on Hedera
// (block.timestamp lag, see TRUTH.md). Recover the two test obligations via the permissionless
// collect() (keeper path, C5), then de-list v1 pools/collector in the registry. Saves v1 addresses.
// Run: RETIRE_REASON="..." npx tsx scripts/deploy/phase2-retire.ts [stuckObligationId ...]
import { writeFileSync } from "node:fs";
import type { Hex } from "viem";
import { artifact, mined, readConfig, wallet } from "./common.js";

const cfg = readConfig();
const v1 = cfg.phase2!;
const admin = wallet("HEDERA_OPERATOR_KEY");
const collAbi = artifact("Collection.sol", "Collection").abi;
const regAbi = artifact("ObligationRegistry.sol", "ObligationRegistry").abi;

for (const id of process.argv.slice(2) as Hex[]) {
  await mined(await admin.writeContract({ address: v1.collection, abi: collAbi, functionName: "collect", args: [id], gas: 800_000n }), `v1 manual collect ${id.slice(0, 10)} (keeper path)`);
}
await mined(await admin.writeContract({ address: cfg.registry, abi: regAbi, functionName: "setCollector", args: [v1.collection, false], gas: 200_000n }), "registry de-list v1 Collection");
for (const [n, p] of Object.entries(v1.pools)) {
  await mined(await admin.writeContract({ address: cfg.registry, abi: regAbi, functionName: "setPool", args: [p.pool, false], gas: 200_000n }), `registry de-list v1 pool ${n}`);
}
writeFileSync(new URL(`../../config/hedera.phase2-retired-${v1.collection.slice(0, 10)}.json`, import.meta.url), JSON.stringify({ reason: process.env.RETIRE_REASON ?? "superseded", ...v1 }, null, 2) + "\n");
console.log("v1 retired; addresses saved to config/hedera.phase2-retired-<collection>.json");
