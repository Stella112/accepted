// HCS evidence publisher. Every message is a signed envelope:
//   { v, type, role, agent, ts, body, sig }   sig = agent EVM key over keccak256(canonical(envelope minus sig))
// so a reader can prove which agent wrote it, independent of which Hedera account paid the HCS fee.
// DEMO NOTE: all HCS fees are paid by the builder's operator account; authorship is the EVM signature.
import { readFileSync, existsSync } from "node:fs";
import { Client, PrivateKey, TopicMessageSubmitTransaction } from "@hashgraph/sdk";
import type { Hex, LocalAccount } from "viem";
import { canonicalize, hashJson } from "./canonical.js";
import { need } from "../../scripts/phase0/env.js";

export const TOPIC_KINDS = ["invoice", "acceptance", "memo", "funding", "collection", "ledger"] as const;
export type TopicKind = (typeof TOPIC_KINDS)[number];
export type Topics = Record<TopicKind, string>;

const TOPICS_PATH = new URL("../../config/hcs.json", import.meta.url);
export function readTopics(): Topics {
  if (!existsSync(TOPICS_PATH)) throw new Error("config/hcs.json missing: run scripts/deploy/phase3-topics.ts");
  return (JSON.parse(readFileSync(TOPICS_PATH, "utf8")) as { topics: Topics }).topics;
}

export type EnvelopeBody = Record<string, unknown>;
export type Unsigned = { v: 1; type: string; role: string; agent: Hex; ts: string; body: EnvelopeBody };
export type Envelope = Unsigned & { sig: Hex };

export const envelopeDigest = (u: Unsigned) => hashJson(u);

export async function signEnvelope(account: LocalAccount, role: string, type: string, body: EnvelopeBody): Promise<Envelope> {
  const u: Unsigned = { v: 1, type, role, agent: account.address, ts: new Date().toISOString(), body };
  const sig = await account.signMessage({ message: { raw: envelopeDigest(u) } });
  return { ...u, sig };
}

let client: Client | undefined;
function hederaClient(): Client {
  client ??= Client.forTestnet().setOperator(need("HEDERA_OPERATOR_ID"), PrivateKey.fromStringECDSA(need("HEDERA_OPERATOR_KEY")));
  return client;
}
export function closeHcs() {
  client?.close();
  client = undefined;
}

export type Published = { topicId: string; seq: number; txId: string; envelope: Envelope; mirrorUrl: string };

/** Submit (auto-chunked if > 1 KB). `seq` is the sequence number of the FIRST chunk. */
export async function publish(topicId: string, env: Envelope): Promise<Published> {
  const c = hederaClient();
  const tx = new TopicMessageSubmitTransaction({ topicId, message: canonicalize(env) }).setMaxChunks(20);
  const responses = await tx.executeAll(c);
  const first = await responses[0].getReceipt(c);
  for (const r of responses.slice(1)) await r.getReceipt(c);
  const seq = Number(first.topicSequenceNumber);
  return {
    topicId,
    seq,
    txId: responses[0].transactionId.toString(),
    envelope: env,
    mirrorUrl: `https://testnet.mirrornode.hedera.com/api/v1/topics/${topicId}/messages/${seq}`,
  };
}

export async function signAndPublish(account: LocalAccount, role: string, kind: TopicKind, type: string, body: EnvelopeBody) {
  return publish(readTopics()[kind], await signEnvelope(account, role, type, body));
}
