// Create the six HCS evidence topics and write config/hcs.json.
// Submit key = operator key: only this deployment's operator can post (agents sign the envelope
// inside the message; the operator pays the fee). Run once: npx tsx scripts/deploy/phase3-topics.ts
import { writeFileSync, existsSync } from "node:fs";
import { Client, PrivateKey, TopicCreateTransaction } from "@hashgraph/sdk";
import { need } from "../phase0/env.js";
import { TOPIC_KINDS, type Topics } from "../../agents/lib/hcs.js";

const path = new URL("../../config/hcs.json", import.meta.url);
if (existsSync(path)) throw new Error("config/hcs.json exists; delete it deliberately to create new topics");
const key = PrivateKey.fromStringECDSA(need("HEDERA_OPERATOR_KEY"));
const client = Client.forTestnet().setOperator(need("HEDERA_OPERATOR_ID"), key);
const topics = {} as Topics;
const txs: Record<string, string> = {};
for (const kind of TOPIC_KINDS) {
  const tx = await new TopicCreateTransaction().setTopicMemo(`accepted:${kind}`).setSubmitKey(key.publicKey).execute(client);
  const rx = await tx.getReceipt(client);
  topics[kind] = rx.topicId!.toString();
  txs[kind] = tx.transactionId.toString();
  console.log(`${kind}: ${topics[kind]} (${txs[kind]})`);
}
client.close();
writeFileSync(path, JSON.stringify({ topics, createTxs: txs, submitKey: "operator ECDSA key", createdAt: new Date().toISOString() }, null, 2) + "\n");
console.log("wrote config/hcs.json");
