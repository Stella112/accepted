// Earned authority pass (spec 2.3 G5).
//  1. The underwriter reads its own REFLECTION outcomes from HCS (mirror node) and the invoice evidence,
//     computes the limit it has earned under config/authority.json, and publishes AUTHORITY_PROPOSAL.
//  2. Only with --apply: the OWNER (human key) calls PolicyGuard.setAgentLimit on Hedera and the result is
//     published as AUTHORITY_SET. The agent can never raise its own limit; the contract is onlyOwner.
// Run: npx tsx scripts/demo/earned-authority.ts [--apply]
import { readFileSync } from "node:fs";
import { artifact, mined, publicClient, readConfig, wallet, hashscanTx } from "../deploy/common.js";
import { readTopic } from "../../agents/lib/mirror.js";
import { readTopics, signAndPublish, closeHcs } from "../../agents/lib/hcs.js";
import { earnedLimit, type AuthorityPolicy, type SettledDeal } from "../../agents/lib/authority.js";

const T = 1_000_000n; // tUSD has 6 decimals (same as phase4-scenarios.ts)
const policy = JSON.parse(readFileSync(new URL("../../config/authority.json", import.meta.url), "utf8")) as AuthorityPolicy;
const U = readConfig().phase2!.pools.underwriter;
const guardAbi = artifact("PolicyGuard.sol", "PolicyGuard").abi;
const agent = wallet("AGENT_PK_UNDERWRITER");
const t = readTopics();
const [memos, invoices] = await Promise.all([readTopic(t.memo), readTopic(t.invoice)]);
const supplierOf = new Map(invoices.filter((m) => m.signatureValid && m.envelope?.type === "INVOICE_ISSUED").map((m) => [String(m.envelope!.body.obligationId), String(m.envelope!.body.supplierOrg)]));
const deals: SettledDeal[] = memos
  .filter((m) => m.signatureValid && m.envelope?.type === "REFLECTION" && m.envelope.agent.toLowerCase() === agent.account.address.toLowerCase())
  .map((m) => {
    const b = m.envelope!.body as { obligationId: string; buyerOrg: string; outcome: string };
    return { obligationId: b.obligationId, buyerOrg: b.buyerOrg, supplierOrg: supplierOf.get(b.obligationId) ?? "unknown", outcome: b.outcome };
  });
const r = earnedLimit(policy, deals);
const current = (await publicClient.readContract({ address: U.guard, abi: guardAbi, functionName: "agentLimit", args: [U.agent] })) as bigint;
console.log(`settled deals seen: ${deals.length}; eligible: ${r.eligible.length}; excluded: ${r.excluded.length}`);
console.log(`current limit ${current / T} tUSD -> earned ${r.limitTokens} tUSD`);
const prop = await signAndPublish(agent.account, "underwriter", "memo", "AUTHORITY_PROPOSAL", {
  agent: U.agent, guard: U.guard, currentLimit: current.toString(), proposedLimit: (BigInt(r.limitTokens) * T).toString(),
  eligible: r.eligible, excluded: r.excluded, policy,
});
console.log(`AUTHORITY_PROPOSAL -> memo seq ${prop.seq}`);
if (process.argv.includes("--apply")) {
  const owner = wallet("OWNER_PK");
  const tx = await owner.writeContract({ address: U.guard, abi: guardAbi, functionName: "setAgentLimit", args: [U.agent, BigInt(r.limitTokens) * T], gas: 200_000n });
  await mined(tx, "owner setAgentLimit (earned authority)");
  const set = await signAndPublish(owner.account, "owner", "memo", "AUTHORITY_SET", { agent: U.agent, limit: (BigInt(r.limitTokens) * T).toString(), proposalSeq: prop.seq, tx });
  console.log(`owner applied: ${hashscanTx(tx)}; AUTHORITY_SET memo seq ${set.seq}`);
} else console.log("not applied (owner must run with --apply)");
closeHcs();
