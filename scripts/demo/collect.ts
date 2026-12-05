// Permissionless collect() (keeper path, Collection invariant C5). Anyone may call after the due date.
// Run: npx tsx scripts/demo/collect.ts <obligationId>
import { parseEventLogs, type Hex } from "viem";
import { artifact, mined, publicClient, readConfig, wallet } from "../deploy/common.js";

const cfg = readConfig();
const p2 = cfg.phase2!;
const collAbi = artifact("Collection.sol", "Collection").abi;
const id = process.argv[2] as Hex;
const [face, fee] = (await publicClient.readContract({ address: p2.collection, abi: collAbi, functionName: "owedNow", args: [id] })) as readonly [bigint, bigint];
console.log(`owedNow: face ${face}, late fee ${fee}`);
const r = await mined(await wallet("HEDERA_OPERATOR_KEY").writeContract({ address: p2.collection, abi: collAbi, functionName: "collect", args: [id], gas: 3_000_000n }), "collect (keeper path)");
for (const l of parseEventLogs({ abi: collAbi, logs: r.logs })) console.log(l.eventName, JSON.stringify(l.args, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
