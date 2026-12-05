// S1a: create an HCS topic, submit a message, read it back from the mirror node.
import { Client, PrivateKey, TopicCreateTransaction, TopicMessageSubmitTransaction } from "@hashgraph/sdk";
import { need, MIRROR } from "./env.js";

const client = Client.forTestnet().setOperator(need("HEDERA_OPERATOR_ID"), PrivateKey.fromStringECDSA(need("HEDERA_OPERATOR_KEY")));
const createRx = await (await new TopicCreateTransaction().setTopicMemo("accepted-phase0-s1").execute(client)).getReceipt(client);
const topicId = createRx.topicId!.toString();
console.log("topic:", topicId);
const msg = JSON.stringify({ spike: "S1", at: new Date().toISOString() });
const sub = await new TopicMessageSubmitTransaction({ topicId, message: msg }).execute(client);
const subRx = await sub.getReceipt(client);
console.log("submit tx:", sub.transactionId.toString(), "seq:", subRx.topicSequenceNumber?.toString());
for (let i = 0; i < 20; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  const j = (await (await fetch(`${MIRROR}/topics/${topicId}/messages`)).json()) as { messages?: { sequence_number: number; consensus_timestamp: string; message: string }[] };
  const m = j.messages?.[0];
  if (m) {
    console.log("mirror seq:", m.sequence_number, "consensus:", m.consensus_timestamp, "decoded:", Buffer.from(m.message, "base64").toString());
    console.log("MATCH:", Buffer.from(m.message, "base64").toString() === msg);
    break;
  }
}
client.close();
