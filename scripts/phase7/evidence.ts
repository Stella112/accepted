// Dumps evidence for Phase 8 docs: sample memos to docs/samples/, pool totals, ledger sums, counts.
/* eslint-disable @typescript-eslint/no-explicit-any -- untyped HCS bodies, printed only */
import { writeFileSync } from "node:fs";
import { readTopic } from "../../agents/lib/mirror.js";
import { readTopics } from "../../agents/lib/hcs.js";
import { artifact, publicClient, readConfig } from "../deploy/common.js";
const t = readTopics();
const memos = await readTopic(t.memo);
for (const [seq, name] of [[21, "memo-t2-reject"], [27, "memo-t3-counter-offer"], [40, "memo-t8-challenger-disagree"]] as const) {
  const m = memos.find((x) => x.seq === seq)!;
  writeFileSync(`docs/samples/${name}.json`, JSON.stringify({ hcsTopic: t.memo, seq, consensusTimestamp: m.consensusTimestamp, signatureValid: m.signatureValid, envelope: m.envelope }, null, 2) + "\n");
  console.log(name, m.signatureValid, (m.envelope!.body.memo as any).chosen.action);
}
const cfg = readConfig(); const p = cfg.phase2!.pools;
const abi = artifact("FundingPool.sol", "FundingPool").abi;
for (const [k, v] of Object.entries(p)) {
  const r = (fn: string) => publicClient.readContract({ address: v.pool, abi, functionName: fn }) as Promise<bigint>;
  console.log(k, "cash", await r("cash"), "discount", await r("totalDiscountEarned"), "late", await r("totalLateFeesEarned"));
}
const led = await readTopic(t.ledger);
const sum: Record<string, bigint> = {};
for (const e of led) { const b = e.envelope?.body as any; if (!b?.kind) continue; const k = `${b.kind}:${b.source}:${b.asset}`; sum[k] = (sum[k] ?? 0n) + BigInt(b.amount); }
console.log(sum);
const fund = await readTopic(t.funding);
console.log("FUNDED", fund.filter(f=>f.envelope?.type==="FUNDED").length, "REVERTED", fund.filter(f=>f.envelope?.type==="FUNDING_REVERTED").length, "memos", memos.filter(m=>m.envelope?.type==="DECISION_MEMO").length, "llm memos", memos.filter(m=>(m.envelope?.body.memo as any)?.producer==="llm").length);
