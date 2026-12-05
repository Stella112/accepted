// Evidence batching (SHOULD 6): for every obligation, collect the hashes of all its signed HCS evidence messages
// (invoice, acceptance, memo, funding, collection topics), build one Merkle root per obligation, then one batch
// root over those, and publish EVIDENCE_BATCH to the ledger topic. Anyone can recompute it from the mirror node.
// Run: npx tsx scripts/demo/evidence-batch.ts
import { keccak256, toHex, type Hex } from "viem";
import { wallet } from "../deploy/common.js";
import { readTopic } from "../../agents/lib/mirror.js";
import { readTopics, signAndPublish, closeHcs } from "../../agents/lib/hcs.js";
import { merkleRoot } from "../../agents/lib/merkle.js";
import { canonicalize } from "../../agents/lib/canonical.js";

const t = readTopics();
const kinds = ["invoice", "acceptance", "memo", "funding", "collection"] as const;
const byOb = new Map<string, Hex[]>();
for (const k of kinds) {
  for (const m of await readTopic(t[k])) {
    const id = m.envelope?.body?.obligationId;
    if (!m.signatureValid || typeof id !== "string") continue;
    const h = keccak256(toHex(canonicalize(m.envelope)));
    byOb.set(id, [...(byOb.get(id) ?? []), h]);
  }
}
const obligations = [...byOb.keys()].sort();
const roots = obligations.map((id) => merkleRoot(byOb.get(id)!));
const batchRoot = merkleRoot(roots);
console.log(`obligations: ${obligations.length}, evidence messages: ${[...byOb.values()].reduce((a, v) => a + v.length, 0)}`);
console.log(`batch root: ${batchRoot}`);
const p = await signAndPublish(wallet("AGENT_PK_UNDERWRITER").account, "underwriter", "ledger", "EVIDENCE_BATCH", {
  batchRoot,
  leafRule: "leaf = keccak256(canonical JSON of the signed envelope); pairs sorted; per-obligation roots ordered by obligationId",
  obligations: obligations.map((id, i) => ({ obligationId: id, root: roots[i], messages: byOb.get(id)!.length })),
});
console.log(`EVIDENCE_BATCH -> ledger seq ${p.seq} ${p.mirrorUrl}`);
closeHcs();
