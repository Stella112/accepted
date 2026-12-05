import { type Hex } from "viem";
import { artifact, publicClient, readConfig, hashscanTx } from "../deploy/common.js";
import { MIRROR } from "../phase0/env.js";
const cfg = readConfig(); const p2 = cfg.phase2!;
const collAbi = artifact("Collection.sol", "Collection").abi;
const poolAbi = artifact("FundingPool.sol", "FundingPool").abi;
// Prints Collection state + recent collection events for one obligation. Run: npx tsx scripts/demo/phase2-status.ts <obligationId>
const A = process.argv[2] as Hex;
const arm = (await publicClient.readContract({ address: p2.collection, abi: collAbi, functionName: "arms", args: [A] })) as readonly unknown[];
console.log("A arm:", arm.map(String).join(" | "), "now", (await publicClient.getBlock()).timestamp);
for (const ev of ["CollectionShort", "RetryScheduled", "RetryScheduleFailed", "Collected"] as const) {
  const logs = await publicClient.getContractEvents({ address: p2.collection, abi: collAbi, eventName: ev, fromBlock: (await publicClient.getBlockNumber()) - 400n });
  for (const l of logs) console.log(ev, JSON.stringify(l.args, (_, v) => (typeof v === "bigint" ? v.toString() : v)), hashscanTx(l.transactionHash!));
}
console.log("late fees", await publicClient.readContract({ address: p2.pools.underwriter.pool, abi: poolAbi, functionName: "totalLateFeesEarned" }));
const sid = `0.0.${BigInt(arm[4] as Hex)}`;
console.log("retry schedule", sid, JSON.stringify(await (await fetch(`${MIRROR}/schedules/${sid}`)).json()).slice(0, 300));
